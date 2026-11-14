"""AI allowances are tied to verified Supabase identity, never an email claim."""

from concurrent.futures import ThreadPoolExecutor

from nigeria.accounts import ensure_account_from_verified_identity


def test_quota_check_rejects_signed_out_callers(api):
    client, _module, _sign_in = api
    response = client.post(
        "/quota/check",
        json={"email": "paid@example.com", "event_type": "coach_call"},
    )
    assert response.status_code == 401
    assert response.json()["detail"]["error"] == "login_required"


def test_quota_check_rejects_a_different_claimed_email(api):
    client, _module, sign_in = api
    sign_in("owner@example.com")
    response = client.post(
        "/quota/check",
        headers={"Authorization": "Bearer test-token"},
        json={"email": "someone-else@example.com", "event_type": "coach_call"},
    )
    assert response.status_code == 403


def test_quota_check_uses_verified_account(api):
    client, module, sign_in = api
    email = "member@example.com"
    ensure_account_from_verified_identity(name="Member", email=email)
    module.update_user_tier(email=email, tier="silver")
    sign_in(email)

    response = client.post(
        "/quota/check",
        headers={"Authorization": "Bearer test-token"},
        json={"email": email, "event_type": "coach_call"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["ok"] is True
    assert payload["tier"] == "silver"
    assert payload["limit"] == 10
    # The response reports the count before this accepted call; the event is
    # then recorded for the next lookup.
    assert payload["used"] == 0


def test_concurrent_final_slot_is_reserved_once(api):
    from nigeria.db import claim_event_quota, count_events_today

    email = "race@example.com"
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(
            lambda _n: claim_event_quota(
                identity=email,
                event_type="audit_call",
                daily_limit=1,
            ),
            range(8),
        ))

    assert sum(1 for result in results if result["ok"]) == 1
    assert count_events_today(email=email, event_type="audit_call") == 1
