"""Every /admin/ request leaves a record, refused ones included (checklist A-7).

One shared ADMIN_TOKEN runs plan changes, trials and campaign sends. Until
24 Nov 2026 nothing recorded which happened when, or that somebody was
guessing the token.
"""
from nigeria.db import admin_actions, create_user, get_user_by_email

TOKEN = "audit-test-token"


def test_a_wrong_token_is_refused_and_still_recorded(api, monkeypatch):
    client, _m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", TOKEN)
    r = client.post("/admin/set_tier?email=victim@example.com&tier=diamond",
                    headers={"X-Admin-Token": "guess"})
    assert r.status_code == 401
    row = admin_actions(5)[0]
    assert row["path"] == "/admin/set_tier"
    assert row["method"] == "POST"
    assert row["status"] == 401
    assert row["target_email"] == "victim@example.com"
    assert row["client_hash"] and len(row["client_hash"]) == 16


def test_a_plan_change_is_recorded_with_whose_plan_and_what(api, monkeypatch):
    client, _m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", TOKEN)
    create_user(name="", email="reader@example.com", whatsapp="")
    r = client.post("/admin/set_tier?email=reader@example.com&tier=gold&days=7",
                    headers={"X-Admin-Token": TOKEN})
    assert r.status_code == 200
    assert get_user_by_email("reader@example.com")["tier"] == "gold"
    row = admin_actions(5)[0]
    assert row["status"] == 200
    assert row["target_email"] == "reader@example.com"
    assert '"tier": "gold"' in row["detail"] and '"days": "7"' in row["detail"]


def test_secrets_in_a_body_are_never_written_to_the_log(api, monkeypatch):
    client, _m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", TOKEN)
    client.post("/admin/announcements", headers={"X-Admin-Token": "nope"},
                json={"title": "t", "api_key": "sk_live_should_not_appear", "password": "hunter2"})
    row = admin_actions(5)[0]
    assert "sk_live_should_not_appear" not in (row["detail"] or "")
    assert "hunter2" not in (row["detail"] or "")
    assert "<redacted>" in row["detail"]


def test_reading_the_log_needs_the_token_and_non_admin_routes_are_not_logged(api, monkeypatch):
    client, _m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", TOKEN)
    client.get("/pricing")
    assert client.get("/admin/audit_log").status_code == 401
    listing = client.get("/admin/audit_log", headers={"X-Admin-Token": TOKEN})
    assert listing.status_code == 200
    paths = [a["path"] for a in listing.json()["actions"]]
    assert "/pricing" not in paths
    assert paths.count("/admin/audit_log") >= 1
