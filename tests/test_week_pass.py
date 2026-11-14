"""The Week Pass: 7 days of Silver or Gold, paid once.

Approved by the owner on 3 Nov 2026 at ₦500 and ₦1,200, for the founding
window only. These tests pin the rules that keep it from costing money or
access:

  * the server decides the price, and refuses to sell once no price applies
  * the pass lasts 7 days, and a second pass extends the first
  * it never locks a founding rate or uses a founding spot
  * it cannot replace paid access on another plan
  * a pending monthly checkout is never resumed for a pass, or the reverse
  * its reminder comes the day before it ends, and it gets no win-back email
"""
from datetime import datetime, timedelta, timezone
import json

import pytest

from nigeria.accounts import ensure_account_from_verified_identity

import nigeria.db as db
from nigeria.pricing import FOUNDING_CAP, resolve_pricing, week_price

PAID_AT = "2026-11-06T12:00:00+00:00"


def _paid_at(offset_days: float = 0) -> str:
    base = datetime.fromisoformat(PAID_AT)
    return (base + timedelta(days=offset_days)).isoformat()


# ---- price authority ---------------------------------------------------------

def test_week_prices_are_the_approved_founding_prices():
    assert week_price("silver", 0) == 500
    assert week_price("gold", 0) == 1200
    assert week_price("diamond", 0) is None
    assert week_price("free", 0) is None


def test_no_week_pass_is_sold_after_the_founding_window():
    """No price after the window has been approved, so none is invented."""
    assert week_price("silver", FOUNDING_CAP) is None
    assert week_price("gold", FOUNDING_CAP + 10) is None


def test_snapshot_carries_the_week_price_per_plan():
    plans = {p["id"]: p for p in resolve_pricing(3)["plans"]}
    assert plans["silver"]["week_price"] == 500
    assert plans["gold"]["week_price"] == 1200
    assert plans["diamond"]["week_price"] is None
    assert resolve_pricing(3)["week_pass_days"] == 7


def test_monthly_stays_cheaper_than_four_week_passes():
    """The reminder email says so, and the Week Pass is priced to keep it true."""
    plans = {p["id"]: p for p in resolve_pricing(0)["plans"]}
    for tier in ("silver", "gold"):
        assert plans[tier]["price"] < 4 * plans[tier]["week_price"]


# ---- checkout ----------------------------------------------------------------

@pytest.fixture
def shop(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    calls = []

    def initialize(**kwargs):
        calls.append(kwargs)
        return {
            "authorization_url": f"https://checkout.test/{kwargs['reference']}",
            "reference": kwargs["reference"],
            "access_code": "access",
        }

    monkeypatch.setattr(m, "initialize_transaction", initialize)
    return client, m, calls


def _checkout(client, *, tier="silver", recurring=False, duration="week"):
    return client.post(
        "/subscribe/checkout",
        headers={"Authorization": "Bearer token"},
        json={
            "email": "buyer@example.com",
            "tier": tier,
            "callback_url": "https://bankerai.ng/subscribe/callback",
            "recurring": recurring,
            "duration": duration,
        },
    )


def test_week_checkout_records_a_seven_day_intent_at_the_week_price(shop):
    client, m, calls = shop
    r = _checkout(client, tier="gold")
    assert r.status_code == 200
    intent = db.get_payment_intent(r.json()["reference"])
    assert intent["amount_minor"] == 120000
    assert intent["duration_days"] == 7
    assert intent["recurring"] == 0
    assert calls[0]["amount_naira"] == 1200
    assert calls[0]["recurring"] is False


def test_monthly_checkout_is_unchanged(shop):
    client, m, calls = shop
    r = _checkout(client, tier="silver", duration="month")
    assert r.status_code == 200
    intent = db.get_payment_intent(r.json()["reference"])
    assert intent["amount_minor"] == 150000
    assert intent["duration_days"] == 32


def test_a_week_pass_cannot_auto_renew(shop):
    client, _, calls = shop
    assert _checkout(client, recurring=True).status_code == 400
    assert calls == []


def test_there_is_no_diamond_week_pass(shop):
    client, _, calls = shop
    assert _checkout(client, tier="diamond").status_code == 400
    assert calls == []


def test_week_pass_is_refused_when_no_price_applies(shop, monkeypatch):
    client, _, calls = shop
    monkeypatch.setattr(db, "paid_subscriber_count", lambda live=False: FOUNDING_CAP)
    assert _checkout(client).status_code == 503
    assert calls == []


def test_week_pass_cannot_replace_running_access_on_another_plan(shop):
    client, _, calls = shop
    ensure_account_from_verified_identity(email="buyer@example.com")
    future = (datetime.now(timezone.utc) + timedelta(days=20)).isoformat()
    db.update_user_tier(email="buyer@example.com", tier="gold", tier_expires_at=future)
    r = _checkout(client, tier="silver")
    assert r.status_code == 409
    assert "Gold" in r.json()["detail"]
    assert calls == []


def test_week_pass_on_the_same_plan_is_allowed_while_it_runs(shop):
    client, _, _ = shop
    ensure_account_from_verified_identity(email="buyer@example.com")
    future = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    db.update_user_tier(email="buyer@example.com", tier="silver", tier_expires_at=future)
    assert _checkout(client, tier="silver").status_code == 200


def test_open_monthly_checkout_is_not_resumed_for_a_week_pass(shop):
    """Its amount is fixed: resuming it would charge ₦1,500 for a ₦500 pass."""
    client, _, calls = shop
    assert _checkout(client, duration="month").status_code == 200
    second = _checkout(client, duration="week")
    assert second.status_code == 409
    assert len(calls) == 1


def test_open_week_checkout_is_resumed_for_the_same_week_pass(shop):
    client, _, calls = shop
    first = _checkout(client)
    second = _checkout(client)
    assert second.status_code == 200
    assert second.json()["resumed"] is True
    assert second.json()["reference"] == first.json()["reference"]
    assert len(calls) == 1


def test_quote_offers_the_week_pass(shop):
    client, _, _ = shop
    r = client.get(
        "/pricing/quote?tier=silver&email=buyer@example.com",
        headers={"Authorization": "Bearer token"},
    )
    assert r.status_code == 200
    assert r.json()["week_pass"] == {"amount_naira": 500, "days": 7}
    r = client.get(
        "/pricing/quote?tier=diamond&email=buyer@example.com",
        headers={"Authorization": "Bearer token"},
    )
    assert r.json()["week_pass"] is None


# ---- fulfilment --------------------------------------------------------------

def _intent(reference, *, tier="silver", days=7, amount=500):
    ensure_account_from_verified_identity(email="buyer@example.com")
    db.create_payment_intent(
        reference=reference, email="buyer@example.com", tier=tier,
        amount_minor=amount * 100, currency="NGN", recurring=False,
        duration_days=days,
    )


def _fulfil(reference, *, tier="silver", amount=500, paid_at=PAID_AT):
    return db.fulfill_paystack_payment(
        reference=reference, email="buyer@example.com", tier=tier,
        amount_minor=amount * 100, currency="NGN", paid_at=paid_at,
        customer_code=None, subscription_code=None,
        intent_reference=reference,
        # What the callers compute from price_paid_at(): a founding rate. A
        # pass must ignore it.
        locked_price_naira=1500, founding=True,
    )


def test_week_pass_lasts_seven_days(api):
    _intent("wk1")
    result = _fulfil("wk1")
    assert result["expires_at"] == _paid_at(7)
    user = db.get_user_by_email("buyer@example.com")
    assert user["tier"] == "silver"
    assert user["tier_expires_at"] == _paid_at(7)


def test_week_pass_never_locks_a_rate_or_uses_a_founding_spot(api):
    _intent("wk1")
    _fulfil("wk1")
    user = db.get_user_by_email("buyer@example.com")
    assert user.get("locked_price_naira") is None
    assert not user.get("founding_member")
    assert db.paid_subscriber_count() == 0
    with db.get_conn() as c:
        locks = c.execute("SELECT COUNT(*) AS n FROM founding_price_locks").fetchone()
    assert locks["n"] == 0


def test_second_week_pass_extends_the_first(api):
    _intent("wk1")
    _fulfil("wk1")
    _intent("wk2")
    result = _fulfil("wk2", paid_at=_paid_at(5))
    assert result["expires_at"] == _paid_at(14)


def test_a_replayed_week_pass_does_not_extend_again(api):
    _intent("wk1")
    first = _fulfil("wk1")
    replay = _fulfil("wk1")
    assert replay["applied"] is False
    assert replay["expires_at"] == first["expires_at"]


def test_monthly_payment_still_grants_32_days_and_locks_its_rate(api):
    _intent("mo1", days=32, amount=1500)
    result = _fulfil("mo1", amount=1500)
    assert result["expires_at"] == _paid_at(32)
    assert db.get_user_by_email("buyer@example.com")["locked_price_naira"] == 1500


def test_week_pass_webhook_accepts_the_week_amount(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setattr(m, "verify_webhook_signature", lambda body, sig: True)
    sent = []
    monkeypatch.setattr(m, "email_payment_confirmed", lambda **kw: sent.append(kw) or True)
    _intent("wk-hook", tier="gold", amount=1200)
    body = json.dumps({"event": "charge.success", "data": {
        "reference": "wk-hook", "amount": 121800, "currency": "NGN",
        "status": "success", "paid_at": PAID_AT,
        "customer": {"email": "buyer@example.com", "customer_code": "CUS_1"},
        "metadata": {"tier": "gold", "recurring": False},
    }}).encode()
    r = client.post("/subscribe/webhook", content=body,
                    headers={"x-paystack-signature": "x", "content-type": "application/json"})
    assert r.status_code == 200
    assert r.json()["expires_at"] == _paid_at(7)
    assert db.get_user_by_email("buyer@example.com")["tier"] == "gold"
    assert sent and sent[0]["auto_renews"] is False


# ---- emails ------------------------------------------------------------------

class Outbox:
    def __init__(self):
        self.sent = []

    def sender(self, kind):
        def send(**kwargs):
            self.sent.append((kind, kwargs))
            return True
        return send

    def run(self, now):
        from nigeria.renewals import run_renewal_emails
        return run_renewal_emails(
            now,
            reminder_sender=self.sender("reminder"),
            ended_sender=self.sender("ended"),
            winback_sender=self.sender("winback"),
            heads_up_sender=self.sender("heads_up"),
            subscription_fetcher=lambda code: {},
        )

    def kinds(self):
        return [kind for kind, _ in self.sent]


def _week_pass_holder():
    _intent("wk1")
    _fulfil("wk1")
    return datetime.fromisoformat(_paid_at(7))


def test_no_reminder_the_morning_after_buying_a_week_pass(api):
    _week_pass_holder()
    box = Outbox()
    box.run(datetime.fromisoformat(_paid_at(0.8)))
    assert box.kinds() == []


def test_week_pass_reminder_comes_the_day_before_it_ends(api):
    ends = _week_pass_holder()
    box = Outbox()
    box.run(ends - timedelta(days=1, hours=12))
    assert box.kinds() == ["reminder"]
    _, kw = box.sent[0]
    assert kw["week_pass"] is True
    box.run(ends - timedelta(days=1, hours=2))
    assert box.kinds() == ["reminder"], "one reminder per pass"


def test_monthly_one_off_reminder_is_unchanged(api):
    _intent("mo1", days=32, amount=1500)
    _fulfil("mo1", amount=1500)
    ends = datetime.fromisoformat(_paid_at(32))
    box = Outbox()
    box.run(ends - timedelta(days=7))
    assert box.kinds() == ["reminder"]
    assert box.sent[0][1]["week_pass"] is False


def test_lapsed_week_pass_gets_no_winback(api):
    ends = _week_pass_holder()
    db.update_user_tier(email="buyer@example.com", tier="free")
    box = Outbox()
    box.run(ends + timedelta(hours=12))
    box.run(ends + timedelta(days=4))
    assert "winback" not in box.kinds()
    assert box.kinds() == ["ended"]


def test_week_pass_reminder_links_back_to_the_week_pass(monkeypatch):
    import nigeria.email as email
    captured = {}
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: captured.update(
        subject=subject, html=html, text=text) or True)
    email.send_renewal_reminder(to_email="buyer@example.com", tier="silver", days_remaining=1,
                                expires_at=_paid_at(7), paid_with="naira", week_pass=True)
    assert "/subscribe/silver?plan=week" in captured["text"]
    assert "Week Pass" in captured["text"]


def test_one_off_receipt_does_not_promise_auto_renewal(monkeypatch):
    import nigeria.email as email
    captured = {}
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: captured.update(
        html=html, text=text) or True)
    email.send_payment_confirmed(to_email="buyer@example.com", tier="silver", method="paystack",
                                 amount_display="₦500", expires_at=_paid_at(7),
                                 auto_renews=False)
    assert "auto-renew" not in captured["text"].lower()
    assert "auto-renew" not in captured["html"].lower()
    assert "one-off" in captured["text"]
