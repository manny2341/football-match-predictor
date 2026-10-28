"""Private billing history exposes receipt facts only to the account owner."""


def _insert_payment(reference: str, email: str, *, tier: str = "gold") -> None:
    from nigeria.db import get_conn

    with get_conn() as c:
        c.execute(
            "INSERT INTO payment_transactions "
            "(provider_reference,intent_reference,email,tier,amount_minor,currency,status,"
            "paid_at,entitlement_expires_at,subscription_code,fulfilled_at,created_at) "
            "VALUES (?,?,?,?,?,?, 'success',?,?,?,?,?)",
            (
                reference, f"intent-{reference}", email, tier, 350_000, "NGN",
                "2026-10-28T09:00:00+00:00", "2026-11-29T09:00:00+00:00",
                "SUB_PRIVATE" if reference.endswith("recurring") else None,
                "2026-10-28T09:00:01+00:00", "2026-10-28T09:00:00+00:00",
            ),
        )


def test_billing_history_requires_verified_identity(api):
    client, _, _ = api

    response = client.get("/billing/history")

    assert response.status_code == 401


def test_billing_history_returns_only_the_verified_accounts_rows(api):
    client, _, sign_in = api
    _insert_payment("owner-recurring", "owner@example.com")
    _insert_payment("other-payment", "other@example.com", tier="silver")
    sign_in("owner@example.com")

    response = client.get(
        "/billing/history",
        headers={"Authorization": "Bearer verified"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "payments": [{
            "reference": "owner-recurring",
            "tier": "gold",
            "amount_minor": 350_000,
            "currency": "NGN",
            "status": "success",
            "paid_at": "2026-10-28T09:00:00+00:00",
            "access_until": "2026-11-29T09:00:00+00:00",
            "recurring": True,
        }],
    }


def test_billing_history_never_returns_provider_management_credentials(api):
    client, _, sign_in = api
    _insert_payment("owner-payment", "owner@example.com")
    sign_in("owner@example.com")

    body = client.get(
        "/billing/history",
        headers={"Authorization": "Bearer verified"},
    ).json()

    serialized = str(body)
    assert "SUB_PRIVATE" not in serialized
    assert "customer_code" not in serialized
    assert "subscription_code" not in serialized
