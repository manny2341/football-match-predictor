"""Provider-side subscription enumeration and cancellation safety."""

import nigeria.subscriptions as subscriptions
import nigeria.paystack as paystack


def test_cancel_all_disables_every_chargeable_subscription(monkeypatch):
    primary = {
        "subscription_code": "SUB_NEW",
        "status": "active",
        "email_token": "token-new",
        "customer": {"id": 42, "email": "buyer@example.com"},
    }
    listed = [
        primary,
        {
            "subscription_code": "SUB_OLD",
            "status": "attention",
            "email_token": "token-old",
            "customer": {"id": 42, "email": "buyer@example.com"},
        },
        {
            "subscription_code": "SUB_STOPPED",
            "status": "non-renewing",
            "email_token": "token-stopped",
            "customer": {"id": 42, "email": "buyer@example.com"},
        },
        {
            "subscription_code": "SUB_OTHER_CUSTOMER",
            "status": "active",
            "email_token": "token-other",
            "customer": {"id": 99, "email": "other@example.com"},
        },
    ]
    disabled = []
    monkeypatch.setattr(subscriptions, "fetch_subscription", lambda code: primary)
    monkeypatch.setattr(subscriptions, "list_subscriptions", lambda customer_id: listed)
    monkeypatch.setattr(
        subscriptions,
        "disable_subscription",
        lambda code, token: disabled.append((code, token)) or {"status": True},
    )

    cancelled = subscriptions.cancel_all_customer_subscriptions(
        "SUB_NEW", expected_email="buyer@example.com",
    )

    assert set(cancelled) == {"SUB_NEW", "SUB_OLD"}
    assert set(disabled) == {
        ("SUB_NEW", "token-new"),
        ("SUB_OLD", "token-old"),
    }


def test_unknown_provider_status_fails_closed(monkeypatch):
    monkeypatch.setattr(
        subscriptions,
        "disable_subscription",
        lambda code, token: {"status": True},
    )
    assert subscriptions.cancel_subscription({
        "subscription_code": "SUB_UNKNOWN",
        "status": "mystery",
        "email_token": "token",
    }) is True


def test_manage_link_rejects_non_paystack_redirect(monkeypatch):
    class Response:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "status": True,
                "data": {"link": "https://attacker.example/steal-subscription"},
            }

    monkeypatch.setattr(paystack.requests, "get", lambda *args, **kwargs: Response())
    monkeypatch.setattr(paystack, "PAYSTACK_SECRET_KEY", "sk_test_safe")

    try:
        paystack.subscription_manage_link("SUB_SAFE")
    except RuntimeError as exc:
        assert "invalid subscription management link" in str(exc)
    else:
        raise AssertionError("untrusted provider redirect was accepted")
