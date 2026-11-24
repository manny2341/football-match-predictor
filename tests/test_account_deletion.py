"""Account deletion preserves privacy, identity, and retry guarantees."""
import json
import urllib.request

import pytest

from nigeria.db import get_conn


def _signed_in(client, m, sign_in, email, ip):
    sign_in(email)
    h = {"Authorization": "Bearer t", "X-Forwarded-For": ip}
    client.post("/auth/ensure_user", json={}, headers=h)
    return h


def _enable_auth_deletion(monkeypatch, email: str):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-test-key")
    monkeypatch.setenv("SUPABASE_URL", "https://supabase.test")

    class Response:
        def __init__(self, payload: dict):
            self._payload = json.dumps(payload).encode()

        def read(self):
            return self._payload

    def urlopen(request, timeout=15):
        if request.get_method() == "DELETE":
            return Response({})
        return Response({"users": [{"id": "user-1", "email": email}]})

    monkeypatch.setattr(urllib.request, "urlopen", urlopen)


def test_free_account_is_deleted_outright(api, monkeypatch):
    client, m, sign_in = api
    email = "gone@example.com"
    h = _signed_in(client, m, sign_in, email, "197.210.20.1")
    _enable_auth_deletion(monkeypatch, email)
    r = client.request("DELETE", "/account", headers=h)
    assert r.status_code == 200
    assert r.json()["users"] == "deleted"
    assert r.json()["auth_identity"] == "deleted"
    with get_conn() as c:
        assert c.execute("SELECT count(*) FROM users WHERE email=?",
                         ("gone@example.com",)).fetchone()[0] == 0


def test_tier_update_cannot_bootstrap_an_unverified_account(api):
    from nigeria.db import get_user_by_email, update_user_tier

    with pytest.raises(LookupError, match="no account exists"):
        update_user_tier(email="missing@example.com", tier="diamond")
    assert get_user_by_email("missing@example.com") is None


def test_paying_account_is_anonymised_not_erased(api, monkeypatch):
    """The accounting record survives; the person does not."""
    client, m, sign_in = api
    from nigeria.db import update_user_tier
    h = _signed_in(client, m, sign_in, "payer@example.com", "197.210.20.2")
    _enable_auth_deletion(monkeypatch, "payer@example.com")
    import nigeria.subscriptions as subscriptions
    monkeypatch.setattr(
        subscriptions,
        "cancel_all_subscriptions_for_customer",
        lambda code, expected_email: [],
    )
    update_user_tier(email="payer@example.com", tier="gold",
                     paystack_customer_code="CUS_9")
    r = client.request("DELETE", "/account", headers=h).json()
    assert "accounting retention" in r["users"]
    with get_conn() as c:
        row = c.execute("SELECT email, name, active, paystack_customer_code "
                        "FROM users WHERE paystack_customer_code='CUS_9'").fetchone()
        row = dict(row)
    assert row["email"].startswith("deleted:")
    assert row["name"] == "" and row["active"] == 0
    assert row["paystack_customer_code"] == "CUS_9"


def test_nothing_left_behind_still_names_the_user(api, monkeypatch):
    client, m, sign_in = api
    h = _signed_in(client, m, sign_in, "trace@example.com", "197.210.20.3")
    _enable_auth_deletion(monkeypatch, "trace@example.com")
    client.post("/predict", json={"league": "E0", "home": "Arsenal",
                                  "away": "Chelsea"}, headers=h)
    with get_conn() as c:
        c.execute(
            "INSERT INTO notification_deliveries "
            "(user_email, kind, dedupe_key, status, attempted_at, sent_at) "
            "VALUES (?, 'weekly', '2030-W01', 'sent', ?, ?)",
            ("trace@example.com", "2030-01-01T00:00:00+00:00", "2030-01-01T00:00:00+00:00"),
        )
    client.request("DELETE", "/account", headers=h)
    with get_conn() as c:
        for table, col in (("users", "email"), ("analytics_events", "user_email"),
                           ("feedback", "user_email"), ("saved_picks", "email"),
                           ("accumulator_slips", "email"),
                           ("tracked_bets", "email"), ("tracked_bet_events", "email"),
                           ("tracker_profiles", "email"), ("coach_conversations", "email"),
                           ("notification_deliveries", "user_email")):
            n = c.execute(f"SELECT count(*) FROM {table} WHERE {col}=?",
                          ("trace@example.com",)).fetchone()[0]
            assert n == 0, f"{table}.{col} still names the deleted user"


def test_analytics_rows_survive_de_identified(api, monkeypatch):
    """Deleting them would rewrite the conversion funnel. They stay as rows,
    counted, with the identity removed."""
    client, m, sign_in = api
    h = _signed_in(client, m, sign_in, "funnel@example.com", "197.210.20.4")
    _enable_auth_deletion(monkeypatch, "funnel@example.com")
    client.post("/predict", json={"league": "E0", "home": "Arsenal",
                                  "away": "Chelsea"}, headers=h)
    with get_conn() as c:
        before = c.execute("SELECT count(*) FROM analytics_events").fetchone()[0]
    client.request("DELETE", "/account", headers=h)
    with get_conn() as c:
        after = c.execute("SELECT count(*) FROM analytics_events").fetchone()[0]
        tombs = c.execute("SELECT count(*) FROM analytics_events "
                          "WHERE user_email LIKE 'deleted:%'").fetchone()[0]
    assert after >= before and tombs > 0


def test_deletion_requires_a_verified_token(api):
    """Identity comes from the token, never a supplied email, so this cannot
    be pointed at somebody else's account."""
    client, m, sign_in = api
    sign_in(None)
    assert client.request("DELETE", "/account").status_code == 401


def test_response_confirms_the_login_was_removed(api, monkeypatch):
    client, m, sign_in = api
    h = _signed_in(client, m, sign_in, "auth@example.com", "197.210.20.5")
    _enable_auth_deletion(monkeypatch, "auth@example.com")
    r = client.request("DELETE", "/account", headers=h).json()
    assert r["auth_identity"] == "deleted"


def test_missing_service_role_fails_before_mutating_data(api, monkeypatch):
    client, m, sign_in = api
    email = "safe@example.com"
    h = _signed_in(client, m, sign_in, email, "197.210.20.6")
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)

    response = client.request("DELETE", "/account", headers=h)

    assert response.status_code == 503
    with get_conn() as c:
        assert c.execute(
            "SELECT count(*) FROM users WHERE email=?", (email,)
        ).fetchone()[0] == 1


def test_provider_failure_is_retryable_after_app_data_is_removed(api, monkeypatch):
    client, m, sign_in = api
    email = "retry@example.com"
    h = _signed_in(client, m, sign_in, email, "197.210.20.7")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-test-key")
    monkeypatch.setenv("SUPABASE_URL", "https://supabase.test")
    monkeypatch.setattr(
        urllib.request,
        "urlopen",
        lambda request, timeout=15: (_ for _ in ()).throw(OSError("offline")),
    )

    first = client.request("DELETE", "/account", headers=h)
    assert first.status_code == 502

    _enable_auth_deletion(monkeypatch, email)
    second = client.request("DELETE", "/account", headers=h)
    assert second.status_code == 200
    assert second.json()["users"] == "already removed"
    assert second.json()["auth_identity"] == "deleted"


def test_account_deletion_cancels_recurring_charge_first(api, monkeypatch):
    client, m, sign_in = api
    email = "subscriber@example.com"
    h = _signed_in(client, m, sign_in, email, "197.210.20.8")
    _enable_auth_deletion(monkeypatch, email)
    from nigeria.db import update_user_tier
    update_user_tier(
        email=email,
        tier="gold",
        paystack_customer_code="CUS_DELETE",
        paystack_subscription_code="SUB_DELETE",
    )
    calls = []
    import nigeria.subscriptions as subscriptions
    monkeypatch.setattr(
        subscriptions, "cancel_all_customer_subscriptions",
        lambda code, expected_email: calls.append((code, expected_email)) or [code],
    )

    response = client.request("DELETE", "/account", headers=h)

    assert response.status_code == 200
    assert calls == [("SUB_DELETE", email)]


def test_successful_deletion_invalidates_cached_bearer_before_account_bootstrap(
    tmp_path, monkeypatch,
):
    """A bearer revoked by identity deletion must not recreate the app row."""
    from fastapi.testclient import TestClient
    import api.main as m
    import nigeria.db as db
    import requests

    email = "cache-revoked@example.com"
    token = "cached-before-deletion"
    revoked = {"value": False}

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "cache-revocation.db")
    db.ensure_schema()
    db.create_user(name="", email=email, whatsapp="", country="NG")
    monkeypatch.setattr(m.limiter, "enabled", False)
    monkeypatch.setattr(m, "SUPABASE_URL", "https://supabase.test")
    monkeypatch.setattr(m, "SUPABASE_ANON_KEY", "anon-test-key")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-test-key")
    monkeypatch.setenv("SUPABASE_URL", "https://supabase.test")
    m._AUTH_CACHE.clear()

    class AuthResponse:
        @property
        def status_code(self):
            return 401 if revoked["value"] else 200

        def json(self):
            return {} if revoked["value"] else {"email": email}

    class AdminResponse:
        def __init__(self, payload):
            self.payload = payload

        def read(self):
            return json.dumps(self.payload).encode()

    def provider_user(*args, **kwargs):
        return AuthResponse()

    def provider_admin(request, timeout=15):
        if request.get_method() == "DELETE":
            revoked["value"] = True
            return AdminResponse({})
        return AdminResponse({"users": [{"id": "user-1", "email": email}]})

    monkeypatch.setattr(requests, "get", provider_user)
    monkeypatch.setattr(urllib.request, "urlopen", provider_admin)
    headers = {"Authorization": f"Bearer {token}", "X-Forwarded-For": "197.210.20.10"}
    client = TestClient(m.app)

    deleted = client.request("DELETE", "/account", headers=headers)
    recreated = client.post("/auth/ensure_user", json={}, headers=headers)

    assert deleted.status_code == 200
    assert revoked["value"] is True
    assert recreated.status_code == 401
    with get_conn() as connection:
        assert connection.execute(
            "SELECT count(*) FROM users WHERE email=?", (email,),
        ).fetchone()[0] == 0


def test_failed_subscription_cancellation_leaves_account_untouched(api, monkeypatch):
    client, m, sign_in = api
    email = "keep-until-cancelled@example.com"
    h = _signed_in(client, m, sign_in, email, "197.210.20.9")
    _enable_auth_deletion(monkeypatch, email)
    from nigeria.db import update_user_tier
    update_user_tier(
        email=email,
        tier="silver",
        paystack_subscription_code="SUB_STILL_ACTIVE",
    )
    import nigeria.subscriptions as subscriptions
    monkeypatch.setattr(
        subscriptions, "cancel_all_customer_subscriptions",
        lambda code, expected_email: (_ for _ in ()).throw(OSError("provider offline")),
    )

    response = client.request("DELETE", "/account", headers=h)

    assert response.status_code == 502
    assert response.json()["detail"]["error"] == "subscription_cancellation_failed"
    with get_conn() as c:
        row = c.execute("SELECT tier, paystack_subscription_code FROM users WHERE email=?",
                        (email,)).fetchone()
    assert row["tier"] == "silver"
    assert row["paystack_subscription_code"] == "SUB_STILL_ACTIVE"


def test_tombstone_cannot_be_recomputed_from_the_email(api, monkeypatch):
    """The stand-in was an unsalted SHA-256 of the address, so anyone who knew
    an email could find that person's leftover rows (24 Nov 2026). It is now
    keyed with a server secret, and one deletion's rows still share it."""
    import hashlib
    import hmac
    client, m, sign_in = api
    monkeypatch.setenv("ACCOUNT_TOMBSTONE_SECRET", "test-only-tombstone-key")
    addr = "keyed@example.com"
    h = _signed_in(client, m, sign_in, addr, "197.210.20.9")
    _enable_auth_deletion(monkeypatch, addr)
    client.post("/predict", json={"league": "E0", "home": "Arsenal", "away": "Chelsea"}, headers=h)
    with get_conn() as c:
        c.execute("INSERT INTO feedback (user_email, page, rating, comment, created_at) "
                  "VALUES (?, '/picks', 5, 'ok', '2030-01-01T00:00:00+00:00')", (addr,))
    client.request("DELETE", "/account", headers=h)

    unsalted = "deleted:" + hashlib.sha256(addr.encode()).hexdigest()[:16]
    keyed = "deleted:" + hmac.new(b"test-only-tombstone-key", addr.encode(), hashlib.sha256).hexdigest()[:32]
    with get_conn() as c:
        for table, col in (("analytics_events", "user_email"), ("feedback", "user_email")):
            assert c.execute(f"SELECT count(*) FROM {table} WHERE {col}=?", (unsalted,)).fetchone()[0] == 0
        tombs = {r[0] for r in c.execute(
            "SELECT user_email FROM analytics_events WHERE user_email LIKE 'deleted:%' "
            "UNION SELECT user_email FROM feedback WHERE user_email LIKE 'deleted:%'").fetchall()}
    assert tombs == {keyed}


def test_tombstone_without_a_secret_is_random():
    from nigeria.db import _deletion_tombstone
    import os
    saved = {k: os.environ.pop(k, None) for k in ("ACCOUNT_TOMBSTONE_SECRET", "ADMIN_TOKEN")}
    try:
        a, b = _deletion_tombstone("same@example.com"), _deletion_tombstone("same@example.com")
    finally:
        for k, v in saved.items():
            if v is not None:
                os.environ[k] = v
    assert a.startswith("deleted:") and b.startswith("deleted:") and a != b
