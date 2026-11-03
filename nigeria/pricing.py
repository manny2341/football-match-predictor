"""Founding-member pricing — the single source of truth for what a plan costs.

Python owns this, not TypeScript, because this is the number that gets
CHARGED. The browser renders a price; this module decides one. Putting the
authority in the client would create a second price table free to drift from
the one Paystack is handed, which is the failure mode every other price
constant in this repo already warns about.

The rules:

  * List prices are the real prices. Founding prices are a launch discount.
  * The discount is open while FEWER THAN `FOUNDING_CAP` paid subscriptions
    have ever existed. Free accounts never count. A cancelled paid account
    still counts — it used a spot, and un-counting it would let the same 500
    spots be sold repeatedly.
  * Anyone who first paid at a founding price keeps it for as long as they
    stay continuously subscribed. That price is STORED on their row at first
    payment and never recomputed: recomputing it would silently re-price
    every existing member the moment the cap was reached.
"""
from __future__ import annotations

from typing import Literal, TypedDict

FOUNDING_CAP = 500

#: Alert the owner this far out as well as at the cap. The warning is not
#: decoration: closing the window needs list-price Paystack plans that do not
#: exist yet, and checkout returns 503 rather than under-charging if the cap
#: arrives without them. Fifty spots is the notice period for creating them.
FOUNDING_WARN_AT = FOUNDING_CAP - 50

PlanId = Literal["free", "silver", "gold", "diamond"]
PaidPlanId = Literal["silver", "gold", "diamond"]


class PlanDef(TypedDict):
    id: str
    name: str
    list_price: int
    founding_price: int
    picks_per_day: int


#: picks_per_day mirrors nigeria/config.py::TIERS, which is what the API
#: actually enforces. Feature copy deliberately lives in web/lib/tiers.ts and
#: is NOT duplicated here — this module is about money.
PLANS: tuple[PlanDef, ...] = (
    {"id": "free",    "name": "Free",    "list_price": 0,     "founding_price": 0,     "picks_per_day": 3},
    {"id": "silver",  "name": "Silver",  "list_price": 3000,  "founding_price": 1500,  "picks_per_day": 10},
    {"id": "gold",    "name": "Gold",    "list_price": 7000,  "founding_price": 3500,  "picks_per_day": 25},
    {"id": "diamond", "name": "Diamond", "list_price": 15000, "founding_price": 10000, "picks_per_day": 40},
)

_BY_ID = {p["id"]: p for p in PLANS}

#: The Week Pass: seven days of a plan, paid once, never renewed.
#:
#: Monthly was the only way to pay, in a market that buys data, airtime and
#: tips by the week. Paid tipsters sell weekly VIP access at ₦2,000-₦13,500.
#: The pass gives a weekend punter a way in under ₦1,000. Monthly stays
#: clearly better value: ₦1,500 buys about four weeks of Silver, against three
#: Week Passes for the same money.
#:
#: Approved by the owner on 3 Nov 2026 at ₦500 (Silver) and ₦1,200 (Gold),
#: during the founding window only. No price after the window closes has been
#: approved, so `list_price` is None and week_price() returns None once the
#: cap is reached. Checkout then refuses with 503, the same rule the monthly
#: plans follow, rather than inventing a number. Diamond has no Week Pass.
#:
#: A pass is not a subscription. It never locks a founding rate and never
#: uses one of the 500 founding spots: paid_subscriber_count() counts locked
#: rates, and fulfill_paystack_payment() does not set one for a pass.
WEEK_PASS_DAYS = 7
WEEK_PASS: dict[str, dict[str, int | None]] = {
    "silver": {"founding_price": 500, "list_price": None},
    "gold":   {"founding_price": 1200, "list_price": None},
}

#: How long one monthly one-off payment (card, transfer, USSD or USDT) lasts.
ONE_OFF_DAYS = 32


def plan_def(plan_id: str) -> PlanDef:
    p = _BY_ID.get(plan_id)
    if p is None:
        raise ValueError(f"Unknown plan: {plan_id}")
    return p


def week_price(plan_id: str, paid_subscribers: int) -> int | None:
    """What a Week Pass costs right now, or None when none is on sale.

    Server-side and pure, like price_for_user(). None means "do not sell":
    Diamond and Free have no pass, and no price has been approved for after
    the founding window.
    """
    row = WEEK_PASS.get(plan_id)
    if row is None:
        return None
    price = (row["founding_price"] if int(paid_subscribers) < FOUNDING_CAP
             else row["list_price"])
    return int(price) if price else None


def resolve_pricing(paid_subscribers: int) -> dict:
    """The snapshot the pricing page renders. Pure — no database, no clock."""
    count = max(0, int(paid_subscribers))
    founding_open = count < FOUNDING_CAP
    plans = []
    for p in PLANS:
        price = p["founding_price"] if founding_open else p["list_price"]
        discounted = price < p["list_price"]
        plans.append({
            **p,
            "price": price,
            "discounted": discounted,
            "discount_pct": round((1 - price / p["list_price"]) * 100) if discounted else 0,
            "week_price": week_price(p["id"], count),
        })
    return {
        "paid_subscribers": count,
        "cap": FOUNDING_CAP,
        "founding_open": founding_open,
        "spots_left": max(0, FOUNDING_CAP - count),
        "week_pass_days": WEEK_PASS_DAYS,
        "plans": plans,
    }


def price_for_user(plan_id: str, paid_subscribers: int,
                   locked_price: int | None = None) -> int:
    """What THIS caller pays, in naira. Server-side only.

    `locked_price` is what is stored on their row from a previous payment.
    It is honoured only when it is a real discount on this plan — a stored
    value above the list price is ignored rather than trusted, because a row
    that somehow held 99999 must never become a 99999-naira charge.
    """
    plan = plan_def(plan_id)
    if plan["list_price"] <= 0:
        return 0
    if locked_price is not None and 0 < locked_price <= plan["list_price"]:
        return int(locked_price)
    return (plan["founding_price"] if paid_subscribers < FOUNDING_CAP
            else plan["list_price"])


def is_acceptable_amount(plan_id: str, naira: int) -> bool:
    """Would we have charged this? Used by the webhook before granting access.

    Deliberately accepts EITHER price rather than recomputing the current one:
    a renewal for a founding member legitimately arrives at the founding price
    long after the cap closed, and a payment that began just before the 500th
    signup can land just after it. Anything else is rejected.
    """
    plan = _BY_ID.get(plan_id)
    if plan is None:
        return False
    paid = int(naira)
    if plan["list_price"] <= 0:
        return paid >= 0

    # AT LEAST the cheapest legitimate price for this plan — not an exact
    # match. Exact equality looked obviously right and rejected every real
    # payment for a day: Paystack's merchant setting "pass transaction fee to
    # customer" is on, so the settled amount is the plan price PLUS the fee.
    # A 10,000 Diamond arrived as 10,253, Gold as 3,654, Silver as 1,522 —
    # each a few naira over, each refused, each a customer charged and left on
    # the free tier.
    #
    # Overpayment can never be the customer's problem, so the floor is the
    # lower of the two prices: a founding member's renewal still clears it
    # years after the cap, and anything genuinely short is still refused.
    floor = min(plan["founding_price"], plan["list_price"])
    return paid >= floor


def to_kobo(naira: int) -> int:
    return int(round(naira * 100))


def settled_amount_covers(*, expected_minor: int, settled_minor: int) -> bool:
    """Whether a provider-confirmed charge covers the server-decided price.

    Paystack can add its processing fee to the customer-facing amount when
    "pass fees to customers" is enabled.  The verified transaction then
    reports that larger amount even though the checkout intent and plan still
    represent the exact product price.  Treat the intent as a floor: paying
    less is never enough, while a provider-confirmed surcharge must not leave
    a customer charged and unentitled.
    """
    expected = int(expected_minor)
    settled = int(settled_minor)
    return expected > 0 and settled >= expected


def public_snapshot(snap: dict) -> dict:
    """The same snapshot with the subscriber numbers removed.

    `/pricing` is unauthenticated and cached by browsers and CDNs, so every
    field in it is published. "485 of 500 spots left" is arithmetic away from
    "this company has fifteen paying customers" — a number that belongs to the
    owner, not to competitors, journalists, or a prospect deciding whether the
    product has traction. The discount itself is still advertised; only the
    count goes.

    `cap` stays because "the first 500 members" is the offer, and it reveals
    nothing on its own.
    """
    return {
        "cap": snap["cap"],
        "founding_open": snap["founding_open"],
        "week_pass_days": snap["week_pass_days"],
        "plans": snap["plans"],
    }


def price_paid_at(plan_id: str, naira: int) -> int:
    """Which of the plan's two prices this charge represents.

    The settled amount is not the price: Paystack adds its fee to it when the
    merchant passes fees to the customer, so a 10,000 Diamond arrives as
    10,253. Storing that raw figure as the locked price would grandfather the
    member at 10,253 and quote them that on every renewal for ever.

    Returns the list price if the charge clears it, otherwise the founding
    price — the two legitimate rates, never the arbitrary amount in between.
    """
    plan = plan_def(plan_id)
    if plan["list_price"] <= 0:
        return 0
    return plan["list_price"] if int(naira) >= plan["list_price"] else plan["founding_price"]
