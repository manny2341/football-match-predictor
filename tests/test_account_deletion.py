"""Account deletion.

Google Play requires an in-app deletion path for any app with accounts, and
the NDPR requires it regardless of platform. Two published promises have to
hold at once: the privacy policy grants deletion, and it also states that paid
subscriber records are kept seven years for tax. Hard-deleting a paying
customer breaks the second; keeping their row breaks the first.
"""
import pytest

from nigeria.db import get_conn


def _signed_in(client, m, sign_in, email, ip):
    sign_in(email)
    h = {"Authorization": "Bearer t", "X-Forwarded-For": ip}
    client.post("/auth/ensure_user", json={}, headers=h)
    return h


def test_free_account_is_deleted_outright(api):
    client, m, sign_in = api
    h = _signed_in(client, m, sign_in, "gone@example.com", "197.210.20.1")
    r = client.request("DELETE", "/account", headers=h)
    assert r.status_code == 200 and r.json()["users"] == "deleted"
    with get_conn() as c:
        assert c.execute("SELECT count(*) FROM users WHERE email=?",
                         ("gone@example.com",)).fetchone()[0] == 0


def test_paying_account_is_anonymised_not_erased(api):
    """The receipt survives for tax; the person does not."""
    client, m, sign_in = api
    from nigeria.db import update_user_tier
    h = _signed_in(client, m, sign_in, "payer@example.com", "197.210.20.2")
    update_user_tier(email="payer@example.com", tier="gold",
                     paystack_customer_code="CUS_9")
    r = client.request("DELETE", "/account", headers=h).json()
    assert "7-year" in r["users"]
    with get_conn() as c:
        row = c.execute("SELECT email, name, active, paystack_customer_code "
                        "FROM users WHERE paystack_customer_code='CUS_9'").fetchone()
        row = dict(row)
    assert row["email"].startswith("deleted:")
    assert row["name"] == "" and row["active"] == 0
    assert row["paystack_customer_code"] == "CUS_9"


def test_nothing_left_behind_still_names_the_user(api):
    client, m, sign_in = api
    h = _signed_in(client, m, sign_in, "trace@example.com", "197.210.20.3")
    client.post("/predict", json={"league": "E0", "home": "Arsenal",
                                  "away": "Chelsea"}, headers=h)
    client.request("DELETE", "/account", headers=h)
    with get_conn() as c:
        for table, col in (("users", "email"), ("analytics_events", "user_email"),
                           ("feedback", "user_email"), ("accumulator_slips", "email")):
            n = c.execute(f"SELECT count(*) FROM {table} WHERE {col}=?",
                          ("trace@example.com",)).fetchone()[0]
            assert n == 0, f"{table}.{col} still names the deleted user"


def test_analytics_rows_survive_de_identified(api):
    """Deleting them would rewrite the conversion funnel. They stay as rows,
    counted, with the identity removed."""
    client, m, sign_in = api
    h = _signed_in(client, m, sign_in, "funnel@example.com", "197.210.20.4")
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


def test_response_states_whether_the_login_was_removed(api):
    """Without SUPABASE_SERVICE_ROLE_KEY the app data goes but the auth
    identity survives. Saying so beats reporting a deletion we did not do."""
    client, m, sign_in = api
    h = _signed_in(client, m, sign_in, "auth@example.com", "197.210.20.5")
    r = client.request("DELETE", "/account", headers=h).json()
    assert "auth_identity" in r
