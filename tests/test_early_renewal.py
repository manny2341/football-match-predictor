"""Paying again before access ends must not throw away the days left.

A one-off payment used to set the end date to payment time + 32 days, so a
customer who renewed early lost whatever was left. The renewal reminder goes
out 6-8 days before the end, so renewing early was the normal case: someone
who renewed on the reminder lost up to 8 days they had paid for.

Now a one-off payment (Naira or USDT, monthly or Week Pass) extends running
access on the same plan. These stay as before: a change of plan, a card
subscription Paystack is still billing, and subscription charges themselves.
"""
from datetime import datetime, timedelta, timezone

import nigeria.db as db
from nigeria.accounts import ensure_account_from_verified_identity

EMAIL = "renewer@example.com"
PAID_AT = "2026-11-06T12:00:00+00:00"


def _at(days: float, base: str = PAID_AT) -> str:
    return (datetime.fromisoformat(base) + timedelta(days=days)).isoformat()


def _account(*, tier="silver", expires=None, sub_code=None, sub_status=None):
    ensure_account_from_verified_identity(email=EMAIL)
    with db.get_conn() as c:
        c.execute(
            "UPDATE users SET tier = ?, tier_expires_at = ?, paystack_subscription_code = ?, "
            "paystack_subscription_status = ? WHERE email = ?",
            (tier, expires, sub_code, sub_status, EMAIL),
        )


def _pay(reference, *, tier="silver", amount=1500, days=32, recurring=False,
         subscription_code=None, paid_at=PAID_AT):
    db.create_payment_intent(
        reference=reference, email=EMAIL, tier=tier, amount_minor=amount * 100,
        currency="NGN", recurring=recurring, duration_days=days,
    )
    return db.fulfill_paystack_payment(
        reference=reference, email=EMAIL, tier=tier, amount_minor=amount * 100,
        currency="NGN", paid_at=paid_at, customer_code=None,
        subscription_code=subscription_code, intent_reference=reference,
        locked_price_naira=amount, founding=True,
    )


def test_renewing_on_the_reminder_keeps_the_days_left(api):
    _account(expires=_at(7))
    result = _pay("early")
    assert result["expires_at"] == _at(7 + 32)
    assert db.get_user_by_email(EMAIL)["tier_expires_at"] == _at(39)


def test_paying_after_access_ended_starts_from_the_payment(api):
    _account(tier="free", expires=_at(-3))
    assert _pay("late")["expires_at"] == _at(32)


def test_lapsed_but_not_yet_swept_access_is_not_extended(api):
    """The sweep runs daily, so the tier can still read silver after the end."""
    _account(expires=_at(-1))
    assert _pay("unswept")["expires_at"] == _at(32)


def test_changing_plan_does_not_carry_days_over(api):
    _account(tier="silver", expires=_at(10))
    assert _pay("upgrade", tier="gold", amount=3500)["expires_at"] == _at(32)


def test_active_card_subscription_is_not_extended(api):
    _account(expires=_at(10), sub_code="SUB_live", sub_status="active")
    assert _pay("alongside-card")["expires_at"] == _at(32)


def test_failed_card_renewal_replaced_by_one_off_keeps_its_days(api):
    """A declined card leaves access running until its end; the one-off
    payment that rescues it should add to that, not restart it."""
    _account(expires=_at(4), sub_code="SUB_failed", sub_status="attention")
    assert _pay("rescue")["expires_at"] == _at(4 + 32)


def test_subscription_charge_keeps_paystacks_schedule(api):
    _account(expires=_at(10))
    result = _pay("card-start", recurring=True, subscription_code="SUB_new")
    assert result["expires_at"] == _at(32)


def test_week_pass_then_month_adds_the_month_to_the_week(api):
    _account(tier="free")
    _pay("week", amount=500, days=7)
    result = _pay("month", paid_at=_at(5))
    assert result["expires_at"] == _at(7 + 32)


def test_replayed_early_renewal_does_not_extend_twice(api):
    _account(expires=_at(7))
    first = _pay("early")
    replay = db.fulfill_paystack_payment(
        reference="early", email=EMAIL, tier="silver", amount_minor=150000,
        currency="NGN", paid_at=PAID_AT, customer_code=None, subscription_code=None,
        intent_reference="early", locked_price_naira=1500, founding=True,
    )
    assert replay["applied"] is False
    assert replay["expires_at"] == first["expires_at"]
    assert db.get_user_by_email(EMAIL)["tier_expires_at"] == _at(39)


def _usdt(payment_id, nonce, address):
    db.create_crypto_payment(
        payment_id=payment_id, email=EMAIL, tier="silver", coin="bep20/usdt",
        deposit_address=address, expected_amount=5.0, nonce=nonce,
    )


def test_usdt_renewal_keeps_the_days_left(api):
    running_until = (datetime.now(timezone.utc) + timedelta(days=6)).replace(microsecond=0)
    _account(expires=running_until.isoformat())
    _usdt("usdt-early", "n1", "0x1111111111111111111111111111111111111111")
    result = db.fulfill_crypto_payment(payment_id="usdt-early", value_received=5.0,
                                       txid="tx-early", confirmations=1)
    assert result["expires_at"] == (running_until + timedelta(days=32)).isoformat()


def test_usdt_for_another_plan_starts_from_the_payment(api):
    _account(tier="gold", expires=(datetime.now(timezone.utc) + timedelta(days=6)).isoformat())
    _usdt("usdt-switch", "n2", "0x2222222222222222222222222222222222222222")
    before = datetime.now(timezone.utc)
    result = db.fulfill_crypto_payment(payment_id="usdt-switch", value_received=5.0,
                                       txid="tx-switch", confirmations=1)
    ends = datetime.fromisoformat(result["expires_at"])
    assert before + timedelta(days=31, hours=23) < ends <= datetime.now(timezone.utc) + timedelta(days=32)
