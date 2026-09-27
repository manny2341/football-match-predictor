"""Authentication boundaries for the read-only owner dashboard."""


def test_verified_allowlisted_account_can_read_admin_stats(api, monkeypatch):
    client, _, sign_in = api
    monkeypatch.setenv("ADMIN_EMAILS", "other@example.com, Owner@Example.com ")
    sign_in("owner@example.com")

    response = client.get(
        "/admin/stats",
        headers={"authorization": "Bearer verified-by-test-fixture"},
    )

    assert response.status_code == 200
    assert "by_tier" in response.json()


def test_verified_non_admin_account_cannot_read_admin_stats(api, monkeypatch):
    client, _, sign_in = api
    monkeypatch.setenv("ADMIN_EMAILS", "owner@example.com")
    sign_in("customer@example.com")

    response = client.get(
        "/admin/stats",
        headers={"authorization": "Bearer verified-by-test-fixture"},
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "account is not an administrator"


def test_claimed_or_missing_identity_cannot_read_admin_stats(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setenv("ADMIN_EMAILS", "owner@example.com")

    response = client.get("/admin/stats?email=owner@example.com")

    assert response.status_code == 401
    assert response.json()["detail"] == "sign in required"


def test_legacy_admin_token_remains_valid_for_operational_clients(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)

    response = client.get(
        "/admin/stats",
        headers={"x-admin-token": "test-admin-token"},
    )

    assert response.status_code == 200
