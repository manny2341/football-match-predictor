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

from nigeria.accounts import ensure_account_from_verified_identity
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


def test_checkout_persists_server_decided_intent(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)

    def initialize(**kwargs):
        return {
            "authorization_url": "https://checkout.test/pay",
            "reference": kwargs["reference"],
            "access_code": "access-1",
        }

    monkeypatch.setattr(m, "initialize_transaction", initialize)
    response = client.post(
        "/subscribe/checkout",
        headers={"Authorization": "Bearer token"},
        json={
            "email": "buyer@example.com",
            "tier": "gold",
            "callback_url": "https://bankerai.ng/subscribe/callback",
            "recurring": False,
        },
    )

    assert response.status_code == 200
    from nigeria.db import get_payment_intent
    intent = get_payment_intent(response.json()["reference"])
    assert intent["email"] == "buyer@example.com"
    assert intent["tier"] == "gold"
    assert intent["amount_minor"] == 350000
    assert intent["currency"] == "NGN"


def test_rapid_duplicate_checkout_reuses_one_paystack_transaction(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    calls = []

    def initialize(**kwargs):
        calls.append(kwargs["reference"])
        return {
            "authorization_url": "https://checkout.test/one",
            "reference": kwargs["reference"],
            "access_code": "access-one",
        }

    monkeypatch.setattr(m, "initialize_transaction", initialize)
    payload = {
        "email": "buyer@example.com",
        "tier": "gold",
        "callback_url": "https://bankerai.ng/subscribe/callback",
        "recurring": True,
    }
    headers = {"Authorization": "Bearer token"}

    first = client.post("/subscribe/checkout", headers=headers, json=payload)
    second = client.post("/subscribe/checkout", headers=headers, json=payload)

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["resumed"] is True
    assert second.json()["reference"] == first.json()["reference"]
    assert calls == [first.json()["reference"]]


def test_same_active_plan_cannot_create_second_subscription(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    from nigeria.db import update_user_tier
    from nigeria.paystack import TIER_PLAN_CODE
    import nigeria.subscriptions as subscriptions

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_GOLD",
    )
    monkeypatch.setattr(
        subscriptions,
        "customer_subscriptions",
        lambda code, expected_email: [{
            "subscription_code": code,
            "status": "active",
            "plan": {"plan_code": TIER_PLAN_CODE["gold"]},
        }],
    )
    monkeypatch.setattr(
        m, "initialize_transaction",
        lambda **kwargs: pytest.fail("Paystack checkout must not be initialized"),
    )

    response = client.post(
        "/subscribe/checkout",
        headers={"Authorization": "Bearer token"},
        json={
            "email": "buyer@example.com",
            "tier": "gold",
            "callback_url": "https://bankerai.ng/subscribe/callback",
            "recurring": True,
        },
    )

    assert response.status_code == 409
    assert "already renews" in response.json()["detail"]


def test_attention_subscription_can_be_replaced_after_customer_starts_checkout(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    from nigeria.db import get_payment_intent, update_user_tier
    import nigeria.subscriptions as subscriptions

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_FAILED",
        paystack_subscription_status="attention",
        paystack_subscription_tier="gold",
    )
    monkeypatch.setattr(
        subscriptions,
        "customer_subscriptions",
        lambda code, expected_email: [{
            "subscription_code": code,
            "status": "attention",
            "plan": {"plan_code": TIER_PLAN_CODE["gold"]},
        }],
    )
    monkeypatch.setattr(m, "initialize_transaction", lambda **kwargs: {
        "authorization_url": "https://checkout.test/recover",
        "reference": kwargs["reference"],
        "access_code": "recover-one",
    })

    response = client.post(
        "/subscribe/checkout",
        headers={"Authorization": "Bearer token"},
        json={
            "email": "buyer@example.com",
            "tier": "gold",
            "callback_url": "https://bankerai.ng/subscribe/callback",
            "recurring": True,
        },
    )

    assert response.status_code == 200
    intent = get_payment_intent(response.json()["reference"])
    assert intent["replaces_subscription_code"] == "SUB_FAILED"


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
            tier: str = "gold", subscription_code: str | None = None) -> dict:
    """`tier` drives the AMOUNT, which the webhook now re-validates against the
    plan's list and founding prices. A silver grant carrying a gold amount is
    correctly refused, so the two have to agree here."""
    from nigeria.pricing import plan_def, to_kobo
    data = {
        "reference": reference,
        "amount": to_kobo(plan_def(tier)["founding_price"]),
        "currency": "NGN",
        "status": "success",
        "paid_at": "2026-09-27T12:00:00Z",
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "metadata": metadata,
    }
    if subscription_code:
        data["subscription_code"] = subscription_code
    if plan is not None:
        data["plan"] = plan
    return {"event": "charge.success", "data": data}


def _prepare_intent(reference: str, tier: str = "gold") -> None:
    from nigeria.db import create_payment_intent
    from nigeria.pricing import plan_def, to_kobo

    ensure_account_from_verified_identity(email="buyer@example.com")
    create_payment_intent(
        reference=reference,
        email="buyer@example.com",
        tier=tier,
        amount_minor=to_kobo(plan_def(tier)["founding_price"]),
        currency="NGN",
        recurring=False,
    )


def test_one_off_charge_grants_the_tier(hook):
    """The regression that would have cost real money: paid by transfer, no
    plan on the event, tier taken from the metadata we set at init."""
    client, m, _ = hook
    _prepare_intent("ref_transfer")
    r = _webhook(hook, _charge("ref_transfer", plan=None,
                               metadata={"tier": "gold", "recurring": False}))
    assert r.status_code == 200
    u = m.get_user_by_email("buyer@example.com")
    assert u["tier"] == "gold"
    assert u["tier_expires_at"] is not None


def test_metadata_cannot_override_the_server_side_intent(hook):
    """Provider metadata is descriptive only; the stored order decides."""
    client, m, _ = hook
    _prepare_intent("ref_str", "silver")
    r = _webhook(hook, _charge("ref_str", plan=None, tier="silver",
                               metadata=json.dumps({"tier": "diamond"})))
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
    """An automatic renewal is bound to the stored subscription and plan."""
    client, m, _ = hook
    from nigeria.db import update_user_tier
    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_1",
    )
    r = _webhook(hook, _charge("ref_card",
                               plan={"plan_code": TIER_PLAN_CODE["gold"]},
                               metadata={}, subscription_code="SUB_1"))
    assert r.status_code == 200
    assert m.get_user_by_email("buyer@example.com")["tier"] == "gold"


def test_plan_change_cancels_previous_subscription_after_new_payment(hook, monkeypatch):
    client, m, sign_in = hook
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    from nigeria.db import get_payment_intent, update_user_tier
    import nigeria.subscriptions as subscriptions

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="silver",
        paystack_subscription_code="SUB_OLD",
    )
    monkeypatch.setattr(
        subscriptions,
        "customer_subscriptions",
        lambda code, expected_email: [{
            "subscription_code": code,
            "status": "active",
            "plan": {"plan_code": TIER_PLAN_CODE["silver"]},
        }],
    )
    cancelled = []
    monkeypatch.setattr(
        subscriptions,
        "cancel_subscription",
        lambda code: cancelled.append(code) or True,
    )
    monkeypatch.setattr(m, "initialize_transaction", lambda **kwargs: {
        "authorization_url": "https://checkout.test/change",
        "reference": kwargs["reference"],
        "access_code": "change-one",
    })

    checkout = client.post(
        "/subscribe/checkout",
        headers={"Authorization": "Bearer token"},
        json={
            "email": "buyer@example.com",
            "tier": "gold",
            "callback_url": "https://bankerai.ng/subscribe/callback",
            "recurring": True,
        },
    )
    assert checkout.status_code == 200
    reference = checkout.json()["reference"]
    intent = get_payment_intent(reference)
    assert intent["replaces_subscription_code"] == "SUB_OLD"

    payment = _webhook(hook, _charge(
        reference,
        tier="gold",
        plan={"plan_code": TIER_PLAN_CODE["gold"]},
        metadata={},
        subscription_code="SUB_NEW",
    ))

    assert payment.status_code == 200
    assert cancelled == ["SUB_OLD"]
    assert m.get_user_by_email("buyer@example.com")["paystack_subscription_code"] == "SUB_NEW"
    settled_intent = get_payment_intent(reference)
    assert settled_intent["new_subscription_code"] == "SUB_NEW"
    assert settled_intent["replacement_status"] == "complete"


def test_replayed_subscription_create_cannot_restore_an_old_subscription(hook):
    """A provider redelivery must not move the account pointer backwards.

    Paystack may redeliver a signed ``subscription.create`` event after a
    later plan change has already installed a different subscription.  The
    event ledger knows the old delivery was processed, so the replay must be
    observational only.
    """
    client, m, _ = hook
    from nigeria.db import create_payment_intent, update_user_tier
    from nigeria.pricing import plan_def, to_kobo

    ensure_account_from_verified_identity(email="buyer@example.com")
    create_payment_intent(
        reference="ref_old_subscription",
        email="buyer@example.com",
        tier="gold",
        amount_minor=to_kobo(plan_def("gold")["founding_price"]),
        currency="NGN",
        recurring=True,
    )
    event = {
        "event": "subscription.create",
        "data": {
            "subscription_code": "SUB_OLD",
            "customer": {
                "email": "buyer@example.com",
                "customer_code": "CUS_1",
            },
            "plan": {"plan_code": TIER_PLAN_CODE["gold"]},
        },
    }

    first = _webhook(hook, event)
    assert first.status_code == 200
    assert m.get_user_by_email("buyer@example.com")["paystack_subscription_code"] == "SUB_OLD"

    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_NEWER",
    )
    replay = _webhook(hook, event)

    assert replay.status_code == 200
    assert m.get_user_by_email("buyer@example.com")["paystack_subscription_code"] == "SUB_NEWER"


def test_late_subscription_create_cannot_replace_the_current_subscription(hook):
    """Even a first delivery can be stale when provider events arrive late."""
    client, m, _ = hook
    from nigeria.db import create_payment_intent, update_user_tier
    from nigeria.pricing import plan_def, to_kobo

    ensure_account_from_verified_identity(email="buyer@example.com")
    create_payment_intent(
        reference="ref_abandoned_old_subscription",
        email="buyer@example.com",
        tier="gold",
        amount_minor=to_kobo(plan_def("gold")["founding_price"]),
        currency="NGN",
        recurring=True,
    )
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_CURRENT",
    )

    late = _webhook(hook, {
        "event": "subscription.create",
        "data": {
            "subscription_code": "SUB_ABANDONED",
            "customer": {
                "email": "buyer@example.com",
                "customer_code": "CUS_1",
            },
            "plan": {"plan_code": TIER_PLAN_CODE["gold"]},
        },
    })

    assert late.status_code == 200
    assert m.get_user_by_email("buyer@example.com")["paystack_subscription_code"] == "SUB_CURRENT"


def test_subscription_create_pointer_is_compare_and_set_in_the_database(hook):
    _client, _module, _sign_in = hook
    from nigeria.db import (
        get_user_by_email,
        record_paystack_subscription_create,
        update_user_tier,
            )

    ensure_account_from_verified_identity(email="buyer@example.com")
    assert record_paystack_subscription_create(
        email="buyer@example.com",
        subscription_code="SUB_FIRST",
        customer_code="CUS_1",
        subscription_tier="gold",
    )
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_NEWER",
    )

    assert not record_paystack_subscription_create(
        email="buyer@example.com",
        subscription_code="SUB_FIRST",
        customer_code="CUS_1",
        subscription_tier="gold",
    )
    assert get_user_by_email("buyer@example.com")["paystack_subscription_code"] == "SUB_NEWER"


def test_failed_old_subscription_cancellation_is_saved_for_retry(hook, monkeypatch):
    client, m, sign_in = hook
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    from nigeria.db import (
        get_payment_intent, pending_subscription_replacements,
        update_user_tier,
    )
    import nigeria.subscriptions as subscriptions

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="silver",
        paystack_subscription_code="SUB_OLD",
    )
    monkeypatch.setattr(
        subscriptions,
        "customer_subscriptions",
        lambda code, expected_email: [{
            "subscription_code": code,
            "status": "active",
            "plan": {"plan_code": TIER_PLAN_CODE["silver"]},
        }],
    )
    monkeypatch.setattr(
        subscriptions,
        "cancel_subscription",
        lambda code: (_ for _ in ()).throw(OSError("provider offline")),
    )
    monkeypatch.setattr(m, "initialize_transaction", lambda **kwargs: {
        "authorization_url": "https://checkout.test/change",
        "reference": kwargs["reference"],
        "access_code": "change-two",
    })
    checkout = client.post(
        "/subscribe/checkout",
        headers={"Authorization": "Bearer token"},
        json={
            "email": "buyer@example.com",
            "tier": "gold",
            "callback_url": "https://bankerai.ng/subscribe/callback",
            "recurring": True,
        },
    )
    reference = checkout.json()["reference"]

    payment = _webhook(hook, _charge(
        reference,
        tier="gold",
        plan={"plan_code": TIER_PLAN_CODE["gold"]},
        metadata={},
        subscription_code="SUB_NEW",
    ))

    assert payment.status_code == 200
    intent = get_payment_intent(reference)
    assert intent["replacement_status"] == "pending"
    assert intent["replacement_error"] == "OSError"
    assert [row["reference"] for row in pending_subscription_replacements()] == [reference]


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
    _prepare_intent("ref_1")
    monkeypatch.setattr(m, "verify_transaction", lambda reference: {
        "status": "success",
        "reference": reference,
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "metadata": {"tier": "gold"},
        "amount": 350000,
        "currency": "NGN",
        "paid_at": "2026-09-27T12:00:00Z",
    })
    r = client.get(
        "/subscribe/verify?reference=ref_1&email=buyer@example.com",
        headers={"Authorization": "Bearer token"},
    )
    assert r.status_code == 200
    assert r.json()["tier"] == "gold"
    assert m.get_user_by_email("buyer@example.com")["tier"] == "gold"


@pytest.mark.parametrize("recurring", [True, False])
def test_verify_says_whether_the_payment_renews(api, monkeypatch, recurring):
    """The success page told one-off buyers "Auto-renews monthly"."""
    from nigeria.db import create_payment_intent
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    ensure_account_from_verified_identity(email="buyer@example.com")
    create_payment_intent(reference="ref_kind", email="buyer@example.com", tier="gold",
                          amount_minor=350000, currency="NGN", recurring=recurring)
    monkeypatch.setattr(m, "verify_transaction", lambda reference: {
        "status": "success", "reference": reference,
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "amount": 350000, "currency": "NGN", "paid_at": "2026-09-27T12:00:00Z",
    })
    r = client.get("/subscribe/verify?reference=ref_kind&email=buyer@example.com",
                   headers={"Authorization": "Bearer token"})
    assert r.status_code == 200
    assert r.json()["recurring"] is recurring
    assert r.json()["expires_at"]


def test_verify_accepts_provider_fee_above_server_decided_price(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    _prepare_intent("ref_fee_verify", "diamond")
    monkeypatch.setattr(m, "verify_transaction", lambda reference: {
        "status": "success",
        "reference": reference,
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "amount": 1_025_381,
        "currency": "NGN",
        "paid_at": "2026-10-10T06:15:51Z",
    })

    response = client.get(
        "/subscribe/verify?reference=ref_fee_verify&email=buyer@example.com",
        headers={"Authorization": "Bearer token"},
    )

    assert response.status_code == 200
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "diamond"
    assert user["locked_price_naira"] == 10_000


def test_verify_still_rejects_underpayment(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    _prepare_intent("ref_underpaid_verify", "gold")
    monkeypatch.setattr(m, "verify_transaction", lambda reference: {
        "status": "success",
        "reference": reference,
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "amount": 349_999,
        "currency": "NGN",
        "paid_at": "2026-10-10T06:15:51Z",
    })

    response = client.get(
        "/subscribe/verify?reference=ref_underpaid_verify&email=buyer@example.com",
        headers={"Authorization": "Bearer token"},
    )

    assert response.status_code == 402
    assert m.get_user_by_email("buyer@example.com")["tier"] == "free"


def test_same_reference_cannot_extend_access_twice(hook):
    client, m, _ = hook
    _prepare_intent("ref_replay")
    payload = _charge(
        "ref_replay", plan=None,
        metadata={"tier": "diamond", "recurring": False},
    )

    first = _webhook(hook, payload)
    first_expiry = m.get_user_by_email("buyer@example.com")["tier_expires_at"]
    second = _webhook(hook, payload)
    second_expiry = m.get_user_by_email("buyer@example.com")["tier_expires_at"]

    assert first.json()["action"] == "tier_extended"
    assert second.json()["action"] == "payment_replayed"
    assert second_expiry == first_expiry
    from nigeria.db import get_conn
    with get_conn() as c:
        assert c.execute(
            "SELECT count(*) FROM payment_transactions WHERE provider_reference=?",
            ("ref_replay",),
        ).fetchone()[0] == 1


def test_checkout_intent_rejects_changed_amount_or_currency(hook):
    _prepare_intent("ref_tampered")
    payload = _charge("ref_tampered", plan=None, metadata={"tier": "gold"})
    payload["data"]["amount"] -= 100
    payload["data"]["currency"] = "USD"

    response = _webhook(hook, payload)

    assert response.status_code == 200
    assert response.json()["ignored"] in {
        "currency did not match NGN",
        "settled facts did not match checkout intent",
    }
    _, m, _ = hook
    assert m.get_user_by_email("buyer@example.com")["tier"] == "free"


def test_checkout_intent_accepts_provider_fee_without_changing_locked_price(hook):
    _prepare_intent("ref_fee", "diamond")
    payload = _charge(
        "ref_fee",
        plan={"plan_code": TIER_PLAN_CODE["diamond"]},
        metadata={},
        tier="diamond",
    )
    payload["data"]["amount"] = 1_025_381

    response = _webhook(hook, payload)

    assert response.status_code == 200
    assert response.json()["action"] == "tier_extended"
    _, m, _ = hook
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "diamond"
    assert user["locked_price_naira"] == 10_000


def test_checkout_intent_still_rejects_underpayment_in_ngn(hook):
    _prepare_intent("ref_underpaid", "gold")
    payload = _charge("ref_underpaid", plan=None, metadata={}, tier="gold")
    payload["data"]["amount"] = 349_999

    response = _webhook(hook, payload)

    assert response.status_code == 200
    assert response.json()["ignored"] == "settled facts did not match checkout intent"
    _, m, _ = hook
    assert m.get_user_by_email("buyer@example.com")["tier"] == "free"


def test_renewal_accepts_provider_fee_above_configured_plan(hook):
    _, m, _ = hook
    from nigeria.db import update_user_tier

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_FEE",
    )
    payload = _charge(
        "ref_renewal_fee",
        plan={"plan_code": TIER_PLAN_CODE["gold"]},
        metadata={},
        tier="gold",
        subscription_code="SUB_FEE",
    )
    payload["data"]["amount"] = 365_483

    response = _webhook(hook, payload)

    assert response.status_code == 200
    assert response.json()["action"] == "tier_extended"
    assert m.get_user_by_email("buyer@example.com")["tier"] == "gold"


def test_verified_renewal_restores_expired_matching_subscription(hook):
    _, m, _ = hook
    from nigeria.db import update_user_tier

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="free",
        paystack_subscription_code="SUB_LAPSED",
        paystack_subscription_status="attention",
        paystack_subscription_tier="gold",
    )
    payload = _charge(
        "ref_lapsed_renewal",
        plan={"plan_code": TIER_PLAN_CODE["gold"]},
        metadata={},
        tier="gold",
        subscription_code="SUB_LAPSED",
    )

    response = _webhook(hook, payload)

    assert response.status_code == 200
    assert response.json()["action"] == "tier_extended"
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "gold"
    assert user["paystack_subscription_status"] == "active"
    assert user["paystack_last_failure_at"] is None


def test_provider_cancellation_clears_the_local_recurring_marker(hook):
    _, m, _ = hook
    from nigeria.db import update_user_tier
    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_CANCEL",
    )
    payload = {
        "event": "subscription.disable",
        "data": {
            "subscription_code": "SUB_CANCEL",
            "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        },
    }

    response = _webhook(hook, payload)

    assert response.status_code == 200
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "gold"
    assert user["paystack_subscription_code"] is None


def test_failed_renewal_marks_attention_keeps_access_and_emails_once(hook, monkeypatch):
    _, m, _ = hook
    from nigeria.db import update_user_tier

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        tier_expires_at="2026-11-01T00:00:00+00:00",
        paystack_subscription_code="SUB_FAILED",
        paystack_subscription_status="active",
        paystack_subscription_tier="gold",
    )
    sent = []
    monkeypatch.setattr(
        m, "email_subscription_payment_failed",
        lambda **kwargs: sent.append(kwargs) or True,
    )
    payload = {
        "event": "invoice.payment_failed",
        "data": {
            "invoice_code": "INV_FAILED_1",
            "subscription": {"subscription_code": "SUB_FAILED"},
            "plan": {"plan_code": TIER_PLAN_CODE["gold"]},
            "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        },
    }

    first = _webhook(hook, payload)
    second = _webhook(hook, payload)

    assert first.json()["action"] == "payment_action_required"
    assert second.json()["action"] == "payment_action_required"
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "gold"
    assert user["tier_expires_at"] == "2026-11-01T00:00:00+00:00"
    assert user["paystack_subscription_code"] == "SUB_FAILED"
    assert user["paystack_subscription_status"] == "attention"
    assert user["paystack_subscription_tier"] == "gold"
    assert len(sent) == 1


def test_manage_subscription_link_is_owner_only(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    from nigeria.db import update_user_tier
    import nigeria.paystack as paystack

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        paystack_subscription_code="SUB_MANAGE",
        paystack_subscription_status="attention",
        paystack_subscription_tier="gold",
    )
    monkeypatch.setattr(paystack, "fetch_subscription", lambda code: {
        "subscription_code": code,
        "customer": {"email": "buyer@example.com"},
    })
    monkeypatch.setattr(
        paystack,
        "subscription_manage_link",
        lambda code: "https://paystack.com/manage/subscriptions/safe",
    )

    response = client.post(
        "/subscribe/manage",
        headers={"Authorization": "Bearer token"},
        json={"email": "buyer@example.com"},
    )

    assert response.status_code == 200
    assert response.json()["url"].startswith("https://paystack.com/")


def test_expiry_downgrades_access_but_keeps_failed_subscription_recoverable(api, monkeypatch):
    client, _, _ = api
    from nigeria.db import get_user_by_email, update_user_tier

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        tier_expires_at="2020-01-01T00:00:00+00:00",
        paystack_subscription_code="SUB_FAILED",
        paystack_subscription_status="attention",
        paystack_subscription_tier="gold",
    )
    monkeypatch.setenv("ADMIN_TOKEN", "admin-test")

    response = client.post(
        "/admin/sweep_expired_subs",
        headers={"x-admin-token": "admin-test"},
    )

    assert response.status_code == 200
    user = get_user_by_email("buyer@example.com")
    assert user["tier"] == "free"
    assert user["paystack_subscription_code"] == "SUB_FAILED"
    assert user["paystack_subscription_status"] == "attention"
    assert user["paystack_subscription_tier"] == "gold"


@pytest.mark.parametrize(
    ("hours_past_end", "status", "subscription", "last_reference", "tier_after"),
    [
        # Renewal on its way: kept through the grace period, dropped after it.
        (2, "active", "SUB_OK", None, "gold"),
        (71, None, "SUB_OK", None, "gold"),
        (73, "active", "SUB_OK", None, "free"),
        # No grace for a failed, cancelled or absent renewal, nor crypto.
        (2, "attention", "SUB_OK", None, "free"),
        (2, "non-renewing", "SUB_OK", None, "free"),
        (2, None, None, None, "free"),
        (2, "active", "SUB_OK", "crypto:abc", "free"),
    ],
)
def test_renewing_card_subscriber_keeps_the_plan_while_the_charge_is_due(
    api, monkeypatch, hours_past_end, status, subscription, last_reference, tier_after,
):
    client, m, _ = api
    from datetime import datetime, timedelta, timezone
    from nigeria.db import get_user_by_email, update_user_tier, get_conn, IS_POSTGRES

    assert m.RENEWAL_GRACE_DAYS == 3
    ended = datetime.now(timezone.utc) - timedelta(hours=hours_past_end)
    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com",
        tier="gold",
        tier_expires_at=ended.isoformat(),
        paystack_subscription_code=subscription,
        paystack_subscription_status=status,
        paystack_subscription_tier="gold" if subscription else None,
    )
    ph = "%s" if IS_POSTGRES else "?"
    with get_conn() as c:
        c.execute(
            f"UPDATE users SET paystack_subscription_status = {ph}, "
            f"paystack_last_reference = {ph} WHERE email = {ph}",
            (status, last_reference, "buyer@example.com"),
        )
    monkeypatch.setenv("ADMIN_TOKEN", "admin-test")

    response = client.post("/admin/sweep_expired_subs", headers={"x-admin-token": "admin-test"})

    assert response.status_code == 200
    assert get_user_by_email("buyer@example.com")["tier"] == tier_after



# --------------------------------------------------------------------------
# A failed card renewal can be replaced by paying once (transfer / USSD)
# --------------------------------------------------------------------------
def _attention_customer(m, monkeypatch, status="attention"):
    from nigeria.db import update_user_tier
    import nigeria.subscriptions as subscriptions

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com", tier="gold",
        paystack_subscription_code="SUB_FAILED",
        paystack_subscription_status=status, paystack_subscription_tier="gold",
    )
    monkeypatch.setattr(subscriptions, "customer_subscriptions", lambda code, expected_email: [{
        "subscription_code": code, "status": status,
        "plan": {"plan_code": TIER_PLAN_CODE["gold"]},
    }])
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    monkeypatch.setattr(m, "initialize_transaction", lambda **kwargs: {
        "authorization_url": "https://checkout.test/once",
        "reference": kwargs["reference"], "access_code": "once",
    })


def _one_off_checkout(client):
    return client.post("/subscribe/checkout", headers={"Authorization": "Bearer token"}, json={
        "email": "buyer@example.com", "tier": "gold",
        "callback_url": "https://bankerai.ng/subscribe/callback", "recurring": False,
    })


def test_failed_renewal_can_pay_once_instead(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    _attention_customer(m, monkeypatch)
    from nigeria.db import get_payment_intent

    response = _one_off_checkout(client)
    assert response.status_code == 200
    intent = get_payment_intent(response.json()["reference"])
    assert intent["replaces_subscription_code"] == "SUB_FAILED"
    assert not intent["recurring"]


def test_healthy_renewal_still_blocks_a_one_off_payment(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    _attention_customer(m, monkeypatch, status="active")
    response = _one_off_checkout(client)
    assert response.status_code == 409
    assert "Cancel your current renewal" in response.json()["detail"]


def test_one_off_payment_retires_the_failed_card_renewal(hook, monkeypatch):
    """Otherwise Paystack tries the old card again next month: charged twice."""
    client, m, _ = hook
    from nigeria.db import create_payment_intent, get_payment_intent, update_user_tier
    from nigeria.pricing import plan_def, to_kobo
    import nigeria.subscriptions as subscriptions

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(email="buyer@example.com", tier="gold", paystack_subscription_code="SUB_FAILED",
                     paystack_subscription_status="attention", paystack_subscription_tier="gold")
    create_payment_intent(
        reference="ref_once", email="buyer@example.com", tier="gold",
        amount_minor=to_kobo(plan_def("gold")["founding_price"]), currency="NGN",
        recurring=False, replaces_subscription_code="SUB_FAILED",
    )
    cancelled = []
    monkeypatch.setattr(subscriptions, "cancel_subscription", lambda code: cancelled.append(code) or True)

    r = _webhook(hook, _charge("ref_once", plan=None, metadata={"tier": "gold", "recurring": False}))
    assert r.status_code == 200
    assert cancelled == ["SUB_FAILED"]
    user = m.get_user_by_email("buyer@example.com")
    assert user["paystack_subscription_code"] is None
    assert user["tier"] == "gold"
    assert get_payment_intent("ref_once")["replacement_status"] == "complete"


def test_retirement_failure_is_retried_by_the_sweep(hook, monkeypatch):
    client, m, _ = hook
    from nigeria.db import create_payment_intent, get_payment_intent, update_user_tier
    from nigeria.pricing import plan_def, to_kobo
    import nigeria.subscriptions as subscriptions

    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(email="buyer@example.com", tier="gold", paystack_subscription_code="SUB_FAILED",
                     paystack_subscription_status="attention")
    create_payment_intent(
        reference="ref_once", email="buyer@example.com", tier="gold",
        amount_minor=to_kobo(plan_def("gold")["founding_price"]), currency="NGN",
        recurring=False, replaces_subscription_code="SUB_FAILED",
    )

    def down(code):
        raise RuntimeError("paystack down")
    monkeypatch.setattr(subscriptions, "cancel_subscription", down)
    assert _webhook(hook, _charge("ref_once", plan=None, metadata={"tier": "gold"})).status_code == 200
    assert get_payment_intent("ref_once")["replacement_status"] == "pending"

    cancelled = []
    monkeypatch.setattr(subscriptions, "cancel_subscription", lambda code: cancelled.append(code) or True)
    monkeypatch.setenv("ADMIN_TOKEN", "t")
    assert client.post("/admin/sweep_expired_subs", headers={"x-admin-token": "t"}).status_code == 200
    assert cancelled == ["SUB_FAILED"]
    assert get_payment_intent("ref_once")["replacement_status"] == "complete"


def test_abandoned_one_off_checkout_never_cancels_the_subscription(api, monkeypatch):
    """The checkout records which subscription it would replace before any
    money moves. Until it is paid, nothing may act on that."""
    client, m, sign_in = api
    sign_in("buyer@example.com")
    _attention_customer(m, monkeypatch)
    import nigeria.subscriptions as subscriptions
    from nigeria.subscriptions import retire_failed_subscription_after_one_off

    reference = _one_off_checkout(client).json()["reference"]
    cancelled = []
    monkeypatch.setattr(subscriptions, "cancel_subscription", lambda code: cancelled.append(code) or True)
    monkeypatch.setenv("ADMIN_TOKEN", "t")

    assert client.post("/admin/sweep_expired_subs", headers={"x-admin-token": "t"}).status_code == 200
    assert retire_failed_subscription_after_one_off(intent_reference=reference) is False
    assert cancelled == []
    assert m.get_user_by_email("buyer@example.com")["paystack_subscription_code"] == "SUB_FAILED"


# --------------------------------------------------------------------------
# Paystack's renewal charge.success carries the plan but no subscription code
# (Oct-Nov 2026: every card renewal was refused and customers were charged
# with no access). The stored subscription is confirmed with Paystack instead.
# --------------------------------------------------------------------------
def _lapsed_card_customer(status=None, sub_tier=None):
    from nigeria.db import update_user_tier
    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(
        email="buyer@example.com", tier="free",
        tier_expires_at="2026-09-19T08:13:56+00:00",
        paystack_subscription_code="SUB_STORED",
        paystack_subscription_status=status, paystack_subscription_tier=sub_tier,
    )


def _paystack_subscription(monkeypatch, *, email="buyer@example.com", plan=None, fail=False):
    import nigeria.paystack as paystack
    calls = []

    def fetch(code):
        calls.append(code)
        if fail:
            raise RuntimeError("paystack down")
        return {"subscription_code": code, "customer": {"email": email},
                "plan": {"plan_code": plan or TIER_PLAN_CODE["gold"]}}
    monkeypatch.setattr(paystack, "fetch_subscription", fetch)
    return calls


def _renewal_without_code(reference="ref_no_code"):
    payload = _charge(reference, plan={"plan_code": TIER_PLAN_CODE["gold"]},
                      metadata={}, tier="gold")
    payload["data"]["amount"] = 365_483
    return payload


def test_renewal_without_subscription_code_is_confirmed_with_paystack(hook, monkeypatch):
    _, m, _ = hook
    _lapsed_card_customer()
    calls = _paystack_subscription(monkeypatch)

    response = _webhook(hook, _renewal_without_code())

    assert response.status_code == 200
    assert response.json()["action"] == "tier_extended"
    assert calls == ["SUB_STORED"]
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "gold"
    assert user["paystack_subscription_code"] == "SUB_STORED"
    assert user["paystack_subscription_tier"] == "gold"


@pytest.mark.parametrize("owner, plan", [
    ("someone@else.com", None),
    ("buyer@example.com", TIER_PLAN_CODE["silver"]),
])
def test_renewal_without_code_is_refused_when_paystack_disagrees(hook, monkeypatch, owner, plan):
    _, m, _ = hook
    _lapsed_card_customer()
    _paystack_subscription(monkeypatch, email=owner, plan=plan)

    response = _webhook(hook, _renewal_without_code())

    assert response.json()["ignored"] == "renewal did not match the active subscription"
    assert m.get_user_by_email("buyer@example.com")["tier"] == "free"


def _customer_subscriptions(monkeypatch, items):
    import nigeria.subscriptions as subscriptions
    calls = []

    def by_customer(customer_code, *, expected_email):
        calls.append((customer_code, expected_email))
        return items
    monkeypatch.setattr(subscriptions, "customer_subscriptions_by_customer", by_customer)
    return calls


def test_renewal_for_account_that_lost_its_code_is_matched_by_customer(hook, monkeypatch):
    _, m, _ = hook
    ensure_account_from_verified_identity(email="buyer@example.com")
    calls = _customer_subscriptions(monkeypatch, [
        {"subscription_code": "SUB_OTHER_PLAN", "customer": {"email": "buyer@example.com"},
         "plan": {"plan_code": TIER_PLAN_CODE["silver"]}},
        {"subscription_code": "SUB_FOUND", "customer": {"email": "buyer@example.com"},
         "plan": {"plan_code": TIER_PLAN_CODE["gold"]}},
    ])

    response = _webhook(hook, _renewal_without_code())

    assert response.json()["action"] == "tier_extended"
    assert calls == [("CUS_1", "buyer@example.com")]
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "gold"
    assert user["paystack_subscription_code"] == "SUB_FOUND"


def test_renewal_with_no_matching_customer_subscription_is_refused(hook, monkeypatch):
    _, m, _ = hook
    ensure_account_from_verified_identity(email="buyer@example.com")
    _customer_subscriptions(monkeypatch, [])

    response = _webhook(hook, _renewal_without_code())

    assert response.json()["ignored"] == "renewal did not match the active subscription"
    assert m.get_user_by_email("buyer@example.com")["tier"] == "free"


def test_lost_code_renewal_never_overwrites_a_different_paid_plan(hook, monkeypatch):
    _, m, _ = hook
    from nigeria.db import update_user_tier
    ensure_account_from_verified_identity(email="buyer@example.com")
    update_user_tier(email="buyer@example.com", tier="diamond")
    calls = _customer_subscriptions(monkeypatch, [
        {"subscription_code": "SUB_OLD_GOLD", "customer": {"email": "buyer@example.com"},
         "plan": {"plan_code": TIER_PLAN_CODE["gold"]}},
    ])

    response = _webhook(hook, _renewal_without_code())

    assert response.json()["ignored"] == "renewal did not match the active subscription"
    assert calls == []
    assert m.get_user_by_email("buyer@example.com")["tier"] == "diamond"


def test_paystack_outage_during_renewal_asks_for_redelivery(hook, monkeypatch):
    _, m, _ = hook
    _lapsed_card_customer()
    _paystack_subscription(monkeypatch, fail=True)

    response = _webhook(hook, _renewal_without_code())

    assert response.status_code == 503
    assert m.get_user_by_email("buyer@example.com")["tier"] == "free"
    _paystack_subscription(monkeypatch)
    assert _webhook(hook, _renewal_without_code()).json()["action"] == "tier_extended"


def test_admin_reconcile_applies_a_refused_renewal_once(hook, monkeypatch):
    client, m, _ = hook
    from datetime import datetime, timedelta, timezone
    _lapsed_card_customer(status="cancelled")
    _paystack_subscription(monkeypatch)
    charge = _renewal_without_code("ref_refused")["data"]
    monkeypatch.setattr(m, "verify_transaction", lambda ref: dict(charge, reference=ref))
    monkeypatch.setenv("ADMIN_TOKEN", "admin-test")

    def reconcile():
        return client.post("/admin/reconcile_renewal?reference=ref_refused",
                           headers={"x-admin-token": "admin-test"})

    first = reconcile()
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["replayed"] is False and body["tier"] == "gold"
    expires = datetime.fromisoformat(body["expires_at"])
    assert expires > datetime.now(timezone.utc) + timedelta(days=31)
    user = m.get_user_by_email("buyer@example.com")
    assert user["tier"] == "gold"
    assert user["paystack_subscription_status"] == "cancelled"

    second = reconcile()
    assert second.json()["replayed"] is True
    assert m.get_user_by_email("buyer@example.com")["tier_expires_at"] == user["tier_expires_at"]


def test_admin_reconcile_needs_the_admin_token(hook, monkeypatch):
    client, _, _ = hook
    monkeypatch.setenv("ADMIN_TOKEN", "admin-test")
    response = client.post("/admin/reconcile_renewal?reference=x",
                           headers={"x-admin-token": "wrong"})
    assert response.status_code in (401, 403)
