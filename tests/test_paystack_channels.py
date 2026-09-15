"""Naira checkout offers bank transfer as well as card.

Paystack will only charge a subscription to a stored card, so sending a `plan`
reduces the hosted checkout to card alone. Nothing in our code set `channels`;
the plan did it. Offering bank transfer therefore means offering a one-off
charge, and the trap is what happens afterwards: a one-off transaction carries
no plan object, and the webhook used to derive the tier from the plan code
alone. A customer could pay by transfer and be granted nothing, with the
webhook returning 200.
"""
import hashlib
import hmac
import json

import pytest

from nigeria.paystack import TIER_AMOUNT_KOBO, TIER_PLAN_CODE


# --------------------------------------------------------------------------
# What we ask Paystack for
# --------------------------------------------------------------------------
def _captured_body(monkeypatch, **kwargs) -> dict:
    """Run initialize_transaction against a stubbed Paystack and return the
    request body we would have sent."""
    import nigeria.paystack as ps

    seen = {}

    class _Resp:
        status_code = 200

        def raise_for_status(self):
            pass

        def json(self):
            return {"status": True, "data": {"authorization_url": "https://x",
                                             "reference": "ref_1"}}

    def _post(url, json=None, headers=None, timeout=None):
        seen["url"] = url
        seen["body"] = json
        return _Resp()

    monkeypatch.setattr(ps.requests, "post", _post)
    monkeypatch.setattr(ps, "PAYSTACK_SECRET_KEY", "sk_test_x")
    ps.initialize_transaction(
        email="Buyer@Example.com", tier="gold",
        callback_url="https://bankerai.ng/cb", **kwargs,
    )
    return seen["body"]


def test_recurring_sends_a_plan(monkeypatch):
    """The subscription route is unchanged: it still sends the plan code."""
    body = _captured_body(monkeypatch, recurring=True)
    assert body["plan"] == TIER_PLAN_CODE["gold"]
    assert body["metadata"]["recurring"] is True


def test_recurring_is_the_default(monkeypatch):
    """Callers that predate the flag keep the old behaviour."""
    assert "plan" in _captured_body(monkeypatch)


def test_one_off_sends_no_plan_and_the_right_amount(monkeypatch):
    """No plan is what frees the other channels; the amount then has to carry
    the price, because Paystack ignores `amount` whenever a plan is present."""
    body = _captured_body(monkeypatch, recurring=False)
    assert "plan" not in body
    assert body["amount"] == TIER_AMOUNT_KOBO["gold"]
    assert body["currency"] == "NGN"
    assert body["metadata"]["tier"] == "gold"
    assert body["metadata"]["recurring"] is False


def test_channels_are_never_pinned(monkeypatch):
    """Naming channels cannot enable one the dashboard has switched off, and
    would silently exclude any channel added there later. Leaving the field
    unset offers everything the integration has enabled."""
    for recurring in (True, False):
        assert "channels" not in _captured_body(monkeypatch, recurring=recurring)


# --------------------------------------------------------------------------
# What we do with Paystack's answer
# --------------------------------------------------------------------------
def _webhook(api, payload: dict, secret: str = "sk_test_hook"):
    client, m, _ = api
    body = json.dumps(payload).encode()
    sig = hmac.new(secret.encode(), body, hashlib.sha512).hexdigest()
    return client.post("/subscribe/webhook", content=body,
                       headers={"x-paystack-signature": sig,
                                "content-type": "application/json"})


@pytest.fixture
def hook(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setattr(m, "verify_webhook_signature", lambda body, sig: True)
    monkeypatch.setattr(m, "email_payment_confirmed",
                        lambda **kw: True)
    return api


def _charge(reference: str, *, plan: dict | None, metadata: dict,
            tier: str = "gold") -> dict:
    """`tier` drives the AMOUNT, which the webhook now re-validates against the
    plan's list and founding prices. A silver grant carrying a gold amount is
    correctly refused, so the two have to agree here."""
    from nigeria.pricing import plan_def, to_kobo
    data = {
        "reference": reference,
        "amount": to_kobo(plan_def(tier)["founding_price"]),
        "status": "success",
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "metadata": metadata,
    }
    if plan is not None:
        data["plan"] = plan
    return {"event": "charge.success", "data": data}


def test_one_off_charge_grants_the_tier(hook):
    """The regression that would have cost real money: paid by transfer, no
    plan on the event, tier taken from the metadata we set at init."""
    client, m, _ = hook
    r = _webhook(hook, _charge("ref_transfer", plan=None,
                               metadata={"tier": "gold", "recurring": False}))
    assert r.status_code == 200
    u = m.get_user_by_email("buyer@example.com")
    assert u["tier"] == "gold"
    assert u["tier_expires_at"] is not None


def test_metadata_as_a_json_string_is_accepted(hook):
    """Paystack echoes metadata back as a dict or as a JSON string."""
    client, m, _ = hook
    r = _webhook(hook, _charge("ref_str", plan=None, tier="silver",
                               metadata=json.dumps({"tier": "silver"})))
    assert r.status_code == 200
    assert m.get_user_by_email("buyer@example.com")["tier"] == "silver"


def test_metadata_tier_is_validated_not_trusted(hook):
    """Metadata originates in a request body. An unknown value must not become
    a tier, and must not crash the webhook."""
    client, m, _ = hook
    r = _webhook(hook, _charge("ref_evil", plan=None,
                               metadata={"tier": "platinum"}))
    assert r.status_code == 200
    u = m.get_user_by_email("buyer@example.com")
    assert u is None or u["tier"] not in ("platinum", "gold", "diamond", "silver")


def test_subscription_charge_still_resolves_from_the_plan(hook):
    """The card path must keep working off the plan code."""
    client, m, _ = hook
    r = _webhook(hook, _charge("ref_card",
                               plan={"plan_code": TIER_PLAN_CODE["gold"]},
                               metadata={}))
    assert r.status_code == 200
    assert m.get_user_by_email("buyer@example.com")["tier"] == "gold"


def test_verify_requires_the_signed_in_account(api, monkeypatch):
    client, m, sign_in = api
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    r = client.get("/subscribe/verify?reference=ref_1&email=buyer@example.com")
    assert r.status_code == 401


def test_verify_rejects_a_different_claimed_email(api, monkeypatch):
    client, m, sign_in = api
    sign_in("owner@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    r = client.get(
        "/subscribe/verify?reference=ref_1&email=buyer@example.com",
        headers={"Authorization": "Bearer token"},
    )
    assert r.status_code == 403


def test_verify_grants_only_the_verified_paystack_customer(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    monkeypatch.setattr(m, "verify_transaction", lambda reference: {
        "status": "success",
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "metadata": {"tier": "gold"},
        "amount": 350000,
    })
    r = client.get(
        "/subscribe/verify?reference=ref_1&email=buyer@example.com",
        headers={"Authorization": "Bearer token"},
    )
    assert r.status_code == 200
    assert r.json()["tier"] == "gold"
    assert m.get_user_by_email("buyer@example.com")["tier"] == "gold"
