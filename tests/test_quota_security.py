"""AI allowances are tied to verified Supabase identity, never an email claim."""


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
    module.upsert_waitlist_user(name="Member", email=email, whatsapp="")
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
