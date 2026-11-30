"""An abandoned Paystack checkout must not lock the account out of paying."""
from datetime import datetime, timedelta, timezone

import nigeria.db as db


def _age(reference: str, minutes: int):
    old = (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat(timespec="seconds")
    with db.get_conn() as c:
        c.execute("UPDATE payment_checkout_reservations SET updated_at = ?, created_at = ? "
                  "WHERE reference = ?", (old, old, reference))


def _intent(reference: str, status: str):
    db.create_payment_intent(reference=reference, email="steady@example.com", tier="silver",
                             amount_minor=150000, currency="NGN", recurring=True,
                             replaces_subscription_code=None, duration_days=32)
    db.mark_payment_intent(reference, status)


def test_a_fresh_reservation_still_blocks_a_second_checkout(api):
    first = db.reserve_payment_checkout(reference="r1", email="steady@example.com", tier="silver", recurring=True)
    second = db.reserve_payment_checkout(reference="r2", email="steady@example.com", tier="silver", recurring=False)
    assert first["acquired"] and not second["acquired"]


def test_an_abandoned_reservation_lapses(api):
    db.reserve_payment_checkout(reference="r1", email="steady@example.com", tier="silver", recurring=True)
    _intent("r1", "pending")
    _age("r1", db.CHECKOUT_RESERVATION_MINUTES + 5)
    again = db.reserve_payment_checkout(reference="r2", email="steady@example.com", tier="silver", recurring=False)
    assert again["acquired"] and again["reference"] == "r2"


def test_a_paid_reservation_never_lapses(api):
    db.reserve_payment_checkout(reference="r1", email="steady@example.com", tier="silver", recurring=True)
    _intent("r1", "success")
    _age("r1", 600)
    again = db.reserve_payment_checkout(reference="r2", email="steady@example.com", tier="silver", recurring=False)
    assert not again["acquired"]
