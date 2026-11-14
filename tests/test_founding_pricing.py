"""Founding-member pricing.

The rule that makes this more than a discount banner: a member who first paid
at a founding price keeps it after the cap closes, for as long as they stay
subscribed. That only holds if the price is STORED at first payment and never
recomputed — recompute it and every founding member is silently re-priced the
moment the 500th signup lands.
"""
import pytest

from nigeria.accounts import ensure_account_from_verified_identity
from nigeria.pricing import (
    FOUNDING_CAP, PLANS, is_acceptable_amount, plan_def,
    price_for_user, resolve_pricing, to_kobo,
)


# --------------------------------------------------------------------------
# The snapshot the page renders
# --------------------------------------------------------------------------
def test_one_spot_left_is_still_open():
    s = resolve_pricing(499)
    assert s["founding_open"] is True
    assert s["spots_left"] == 1
    gold = next(p for p in s["plans"] if p["id"] == "gold")
    assert gold["price"] == 3500
    assert gold["discounted"] is True
    assert gold["discount_pct"] == 50


def test_the_cap_closes_the_window():
    s = resolve_pricing(FOUNDING_CAP)
    assert s["founding_open"] is False
    assert s["spots_left"] == 0
    assert [p["price"] for p in s["plans"]] == [0, 3000, 7000, 15000]
    assert not any(p["discounted"] for p in s["plans"])


def test_free_is_never_discounted():
    """0 vs 0 is not a 100% saving, and a badge on the free card is a lie."""
    for count in (0, 499, 500, 10_000):
        free = next(p for p in resolve_pricing(count)["plans"] if p["id"] == "free")
        assert free["price"] == 0
        assert free["discounted"] is False
        assert free["discount_pct"] == 0


def test_a_negative_or_silly_count_does_not_break_the_page():
    assert resolve_pricing(-5)["spots_left"] == FOUNDING_CAP
    assert resolve_pricing(10**9)["founding_open"] is False


# --------------------------------------------------------------------------
# What an individual pays
# --------------------------------------------------------------------------
def test_new_member_inside_the_window_pays_founding():
    assert price_for_user("silver", 10) == 1500


def test_new_member_after_the_cap_pays_list():
    assert price_for_user("silver", 500) == 3000


def test_founding_member_is_grandfathered_long_after_the_cap():
    assert price_for_user("gold", 5000, 3500) == 3500


def test_a_bogus_locked_price_is_ignored_not_charged():
    """A stored price above list is corrupt, not a bargain. It must not become
    the charge, and it must not crash the checkout either."""
    assert price_for_user("gold", 5000, 99999) == 7000
    assert price_for_user("gold", 5000, 0) == 7000
    assert price_for_user("gold", 5000, -100) == 7000


def test_locked_price_survives_the_boundary_exactly():
    """The 500th signup must not re-price the 499 before it."""
    for count in (499, 500, 501):
        assert price_for_user("diamond", count, 10000) == 10000


def test_unknown_plan_is_rejected():
    with pytest.raises(ValueError):
        price_for_user("platinum", 1)


# --------------------------------------------------------------------------
# What the webhook will accept
# --------------------------------------------------------------------------
def test_both_prices_are_acceptable_amounts():
    """A founding renewal arrives at the founding price years after the cap."""
    assert is_acceptable_amount("gold", 3500)
    assert is_acceptable_amount("gold", 7000)


def test_an_amount_above_the_price_is_accepted():
    """Paystack's "pass transaction fee to customer" setting adds its fee to
    the charge, so the settled amount arrives ABOVE the plan price. An exact
    match refused every real payment for a day — Diamond at 10,253 against a
    10,000 plan, Gold at 3,654, Silver at 1,522 — each customer charged and
    left on the free tier. Overpayment is never the customer's problem."""
    assert is_acceptable_amount("diamond", 10_253)
    assert is_acceptable_amount("gold", 3_654)
    assert is_acceptable_amount("silver", 1_522)


def test_underpayment_is_still_refused():
    assert not is_acceptable_amount("gold", 1)
    assert not is_acceptable_amount("gold", 3499)
    assert not is_acceptable_amount("platinum", 7000)


def test_provider_fee_can_raise_settled_total_above_checkout_intent():
    from nigeria.pricing import settled_amount_covers

    assert settled_amount_covers(expected_minor=1_000_000, settled_minor=1_025_381)
    assert settled_amount_covers(expected_minor=1_000_000, settled_minor=1_000_000)
    assert not settled_amount_covers(expected_minor=1_000_000, settled_minor=999_999)
    assert not settled_amount_covers(expected_minor=0, settled_minor=1)


def test_kobo_conversion_is_exact():
    assert to_kobo(1500) == 150_000
    assert to_kobo(15000) == 1_500_000


# --------------------------------------------------------------------------
# Catalogue sanity — these are prices, so the shape matters
# --------------------------------------------------------------------------
def test_every_paid_plan_discounts_and_no_plan_is_inverted():
    for p in PLANS:
        assert p["founding_price"] <= p["list_price"], p["id"]
        if p["list_price"] > 0:
            assert p["founding_price"] > 0, p["id"]


def test_picks_per_day_matches_what_the_api_enforces():
    """The pricing card must not advertise an allowance the server refuses."""
    from nigeria.config import TIERS as CONFIG_TIERS
    by_name = {n.lower(): c for n, c in CONFIG_TIERS.items()}
    for p in PLANS:
        assert p["picks_per_day"] == by_name[p["id"]]["picks_per_day"], p["id"]


# --------------------------------------------------------------------------
# Storage: locking, counting, backfill
# --------------------------------------------------------------------------
def test_first_payment_locks_and_a_renewal_cannot_move_it(api):
    client, m, _ = api
    from nigeria.db import (lock_founding_price, locked_price_for,
                            paid_subscriber_count)

    ensure_account_from_verified_identity(email="founder@example.com")
    assert paid_subscriber_count() == 0

    lock_founding_price("founder@example.com", "gold", 3500, founding=True)
    assert locked_price_for("founder@example.com", "gold") == 3500
    assert locked_price_for("founder@example.com", "diamond") is None
    assert paid_subscriber_count() == 1

    # A renewal, or a later signup at list price, must not overwrite it.
    lock_founding_price("founder@example.com", "gold", 7000, founding=False)
    assert locked_price_for("founder@example.com", "gold") == 3500
    assert paid_subscriber_count() == 1, "a renewal must not consume a second spot"


def test_a_cancelled_member_still_occupies_their_spot(api):
    """They used one. Freeing it would sell the same 500 spots twice."""
    client, m, _ = api
    from nigeria.db import (lock_founding_price, paid_subscriber_count,
                            update_user_tier)

    ensure_account_from_verified_identity(email="lapsed@example.com")
    lock_founding_price("lapsed@example.com", "silver", 1500, founding=True)
    update_user_tier(email="lapsed@example.com", tier="free")   # swept on expiry
    assert paid_subscriber_count() == 1


def test_founder_price_is_tier_bound_and_ends_after_lapse(api):
    from nigeria.db import (deactivate_founding_price, lock_founding_price,
                            locked_price_for)

    ensure_account_from_verified_identity(email="member@example.com")
    lock_founding_price("member@example.com", "silver", 1500, founding=True)

    assert locked_price_for("member@example.com", "silver") == 1500
    assert locked_price_for("member@example.com", "gold") is None
    lock_founding_price("member@example.com", "gold", 3500, founding=True)
    assert locked_price_for("member@example.com", "silver") == 1500
    assert locked_price_for("member@example.com", "gold") == 3500
    deactivate_founding_price("member@example.com")
    assert locked_price_for("member@example.com", "silver") is None
    assert locked_price_for("member@example.com", "gold") is None


def test_free_accounts_never_count(api):
    client, m, _ = api
    from nigeria.db import paid_subscriber_count

    for i in range(5):
        ensure_account_from_verified_identity(email=f"free{i}@example.com")
    assert paid_subscriber_count() == 0


def test_backfill_locks_existing_members_at_what_they_pay(api):
    client, m, _ = api
    from nigeria.db import (backfill_founding_members, locked_price_for,
                            update_user_tier)

    for email, tier in (("a@example.com", "silver"), ("b@example.com", "gold"),
                        ("c@example.com", "free")):
        ensure_account_from_verified_identity(email=email)
        update_user_tier(email=email, tier=tier)

    assert backfill_founding_members() == 2
    assert locked_price_for("a@example.com", "silver") == 1500
    assert locked_price_for("b@example.com", "gold") == 3500
    assert locked_price_for("c@example.com", "silver") is None
    assert backfill_founding_members() == 0, "backfill must be idempotent"


# --------------------------------------------------------------------------
# The endpoint
# --------------------------------------------------------------------------
def test_pricing_endpoint_shape(api):
    client, m, _ = api
    m._bust_pricing_cache()
    r = client.get("/pricing")
    assert r.status_code == 200
    d = r.json()
    assert d["cap"] == 500 and d["founding_open"] is True
    assert [p["id"] for p in d["plans"]] == ["free", "silver", "gold", "diamond"]
    assert [p["price"] for p in d["plans"]] == [0, 1500, 3500, 10000]


def test_pricing_endpoint_never_publishes_the_subscriber_count(api):
    """The endpoint is unauthenticated and cached, so every field is public.
    "485 of 500 spots left" is one subtraction from "this company has fifteen
    paying customers"."""
    client, m, _ = api
    m._bust_pricing_cache()
    d = client.get("/pricing").json()
    assert "paid_subscribers" not in d
    assert "spots_left" not in d
    # And the payload must not change shape as members join — if any field
    # tracked the count, adding payers would move it.
    from nigeria.db import lock_founding_price
    before = client.get("/pricing").json()
    for i in range(7):
        ensure_account_from_verified_identity(email=f"payer{i}@example.com")
        lock_founding_price(f"payer{i}@example.com", "silver", 1500, founding=True)
    m._bust_pricing_cache()
    after = client.get("/pricing").json()
    assert after == before, "a field in the public snapshot tracks the subscriber count"


def test_pricing_endpoint_never_exposes_a_locked_price(api):
    """The snapshot is public and cached across callers. One member's
    grandfathered rate must not leak into everyone else's page."""
    client, m, _ = api
    m._bust_pricing_cache()
    body = client.get("/pricing").text
    assert "locked" not in body.lower()


def test_admin_stats_still_reports_the_founding_position(api, monkeypatch):
    """Removing it from the public snapshot must not remove it from the
    owner's own view — otherwise nobody can see the window closing."""
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    from nigeria.db import lock_founding_price
    for i in range(4):
        ensure_account_from_verified_identity(email=f"paid{i}@example.com")
        lock_founding_price(f"paid{i}@example.com", "gold", 3500, founding=True)

    r = client.get("/admin/stats", headers={"x-admin-token": "test-admin-token"})
    assert r.status_code == 200
    f = r.json()["founding"]
    assert f["spots_used"] == 4
    assert f["spots_left"] == 496
    assert f["open"] is True

    assert client.get("/admin/stats").status_code in (401, 500)


# --------------------------------------------------------------------------
# Owner alerts
# --------------------------------------------------------------------------
def test_alert_fires_once_at_the_cap(api, monkeypatch):
    client, m, _ = api
    sent = []
    monkeypatch.setattr("nigeria.email.send_founding_cap_alert",
                        lambda **kw: sent.append(kw) or True)

    m._maybe_alert_founding(500)
    m._maybe_alert_founding(501)          # the 501st must not re-announce
    m._maybe_alert_founding(600)
    assert len(sent) == 1
    assert sent[0]["reached"] is True and sent[0]["count"] == 500


def test_warning_fires_before_the_cap(api, monkeypatch):
    """The warning is the notice period for creating the list-price Paystack
    plans; without them the cap arrives and checkout 503s."""
    client, m, _ = api
    sent = []
    monkeypatch.setattr("nigeria.email.send_founding_cap_alert",
                        lambda **kw: sent.append(kw) or True)

    from nigeria.pricing import FOUNDING_WARN_AT
    m._maybe_alert_founding(FOUNDING_WARN_AT)
    m._maybe_alert_founding(FOUNDING_WARN_AT + 1)
    assert len(sent) == 1
    assert sent[0]["reached"] is False


def test_no_alert_well_below_the_threshold(api, monkeypatch):
    client, m, _ = api
    sent = []
    monkeypatch.setattr("nigeria.email.send_founding_cap_alert",
                        lambda **kw: sent.append(kw) or True)
    m._maybe_alert_founding(15)
    assert sent == []


def test_a_failing_alert_never_breaks_the_payment(api, monkeypatch):
    """This runs inside the webhook. An alert that cannot send must not turn a
    customer's successful payment into an error."""
    client, m, _ = api

    def boom(**kw):
        raise RuntimeError("smtp down")

    monkeypatch.setattr("nigeria.email.send_founding_cap_alert", boom)
    m._maybe_alert_founding(500)          # must not raise
