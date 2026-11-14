"""Reward members for friends they bring in.

Invite links have recorded who invited whom since launch (`?ref=CODE` →
users.referred_by and a `referrals` row), but nothing was ever given back:
`referrals.rewarded` was never set anywhere, and the only promise in the code
("3 friends → 1-week Silver") was a comment. A link with nothing behind it is
not a reason to share.

The rule (owner decision, 9 Nov 2026; numbers in nigeria.config):

* A friend qualifies the first time they make a signed-in Match Predictor
  check, not at signup. An account alone costs nothing to create, and a
  reward for creating one would pay for throwaway inboxes.
* The inviter gets REFERRAL_REWARD_DAYS per qualifying friend, at most
  REFERRAL_MONTHLY_CAP_DAYS per calendar month (UTC).
    - On Free (or a lapsed plan): Silver until now + the days.
    - On a paid plan that ends on a date (one-off, Week Pass, a cancelled
      card plan running out): that date moves later by the days, same tier.
    - On a recurring card subscription billed by Paystack, or comped access
      with no end date: recorded, not applied. Paystack bills on its own
      schedule, so moving our expiry would grant days the billing never sees.
* Only a real member's code earns anything. `?ref=` also carries channel
  tags (WACOMMUNITY, partner codes) that are attribution, not people.
* Each referral pays at most once: the `rewarded = 0` guard in the UPDATE is
  what two racing requests contend on.

A referral reward is a grant, not a payment. It never touches
locked_price_naira, so it cannot consume a founding spot, and it is logged as
a 'referral_reward' analytics event so granted Silver is distinguishable
from paid Silver in any count of customers.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

from nigeria.config import (
    REFERRAL_MONTHLY_CAP_DAYS, REFERRAL_REWARD_DAYS, REFERRAL_REWARD_TIER,
)
from nigeria.db import IS_POSTGRES, ensure_schema, get_conn

PAID_TIERS = ("silver", "gold", "diamond")
_CARD_STATES = ("active", "attention")


def _row(r: Any) -> dict | None:
    if r is None:
        return None
    return dict(r._d) if IS_POSTGRES else dict(r)


def _parse(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        d = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _month_start(now: datetime) -> str:
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat(timespec="seconds")


def days_rewarded_this_month(c: Any, referrer_code: str, now: datetime) -> int:
    row = c.execute(
        "SELECT COALESCE(SUM(reward_days), 0) AS d FROM referrals "
        "WHERE referrer_code = ? AND rewarded = 1 AND rewarded_at >= ?",
        (referrer_code, _month_start(now)),
    ).fetchone()
    got = _row(row) or {}
    return int(got.get("d") or 0)


def reward_for_first_check(referred_email: str, *, now: datetime | None = None) -> dict | None:
    """Apply the inviter's reward for this friend, once. Returns what happened,
    or None when there is nothing to reward (not referred, already rewarded,
    or the code is a channel tag rather than a member)."""
    ensure_schema()
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    stamp = now.isoformat(timespec="seconds")
    friend = referred_email.strip().lower()

    with get_conn() as c:
        # Every reward for one inviter must pass through the same lock. The
        # per-referral `rewarded = 0` guard only serializes two requests for the
        # same friend; it does not protect the shared monthly cap or the
        # inviter's read-modify-write expiry when different friends qualify at
        # the same time.
        if not IS_POSTGRES:
            c.execute("BEGIN IMMEDIATE")
        ref = _row(c.execute(
            "SELECT id, referrer_code FROM referrals "
            "WHERE referred_email = ? AND rewarded = 0 ORDER BY id LIMIT 1",
            (friend,),
        ).fetchone())
        if not ref:
            return None
        inviter_lock = " FOR UPDATE" if IS_POSTGRES else ""
        inviter = _row(c.execute(
            "SELECT email, tier, tier_expires_at, active, paystack_subscription_code, "
            "paystack_subscription_status FROM users WHERE referral_code = ?"
            + inviter_lock,
            (ref["referrer_code"],),
        ).fetchone())

        def settle(kind: str, days: int) -> bool:
            done = c.execute(
                "UPDATE referrals SET rewarded = 1, reward_type = ?, reward_days = ?, "
                "rewarded_at = ? WHERE id = ? AND rewarded = 0",
                (kind, days, stamp, ref["id"]),
            )
            return bool(done.rowcount)

        if not inviter:
            # A channel tag (WACOMMUNITY, a partner code): attribution only.
            # Left unrewarded and untouched, so it stays visible as a tag.
            return None
        inviter_email = str(inviter["email"]).strip().lower()
        if inviter_email == friend or not int(inviter.get("active") or 0):
            settle("not_eligible", 0)
            return {"kind": "not_eligible"}

        if days_rewarded_this_month(c, ref["referrer_code"], now) + REFERRAL_REWARD_DAYS \
                > REFERRAL_MONTHLY_CAP_DAYS:
            if not settle("capped", 0):
                return None
            return {"kind": "capped", "inviter": inviter_email}

        tier = str(inviter.get("tier") or "free").lower()
        expires = _parse(inviter.get("tier_expires_at"))
        on_card = bool(inviter.get("paystack_subscription_code")) and (
            str(inviter.get("paystack_subscription_status") or "active") in _CARD_STATES
        )
        paid_now = tier in PAID_TIERS and (expires is None or expires > now)

        if paid_now and (on_card or expires is None):
            kind = "recorded_card" if on_card else "recorded_no_expiry"
            if not settle(kind, 0):
                return None
            result = {"kind": kind, "inviter": inviter_email, "tier": tier}
        else:
            if paid_now:
                new_tier, until = tier, expires + timedelta(days=REFERRAL_REWARD_DAYS)
                kind = f"extended_{tier}"
            else:
                new_tier = REFERRAL_REWARD_TIER
                until = now + timedelta(days=REFERRAL_REWARD_DAYS)
                kind = f"{REFERRAL_REWARD_TIER}_{REFERRAL_REWARD_DAYS}d"
            if not settle(kind, REFERRAL_REWARD_DAYS):
                return None
            c.execute(
                "UPDATE users SET tier = ?, tier_expires_at = ? WHERE email = ?",
                (new_tier, until.isoformat(timespec="seconds"), inviter_email),
            )
            result = {
                "kind": kind, "inviter": inviter_email, "tier": new_tier,
                "days": REFERRAL_REWARD_DAYS, "until": until.isoformat(timespec="seconds"),
            }

        c.execute(
            "INSERT INTO analytics_events (user_email, event_type, event_data, created_at) "
            "VALUES (?, ?, ?, ?)",
            (inviter_email, "referral_reward",
             json.dumps({k: v for k, v in result.items() if k != "inviter"}), stamp),
        )
        return result


def referral_summary(referral_code: str, *, now: datetime | None = None) -> dict:
    """What a member sees about their own invites. Counts only, no friend emails."""
    ensure_schema()
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    with get_conn() as c:
        joined = _row(c.execute(
            "SELECT COUNT(*) AS n FROM referrals WHERE referrer_code = ?", (referral_code,),
        ).fetchone()) or {}
        qualified = _row(c.execute(
            "SELECT COUNT(*) AS n FROM referrals WHERE referrer_code = ? AND rewarded = 1 "
            "AND reward_type <> 'not_eligible'", (referral_code,),
        ).fetchone()) or {}
        month_days = days_rewarded_this_month(c, referral_code, now)
    return {
        "joined": int(joined.get("n") or 0),
        "qualified": int(qualified.get("n") or 0),
        "days_this_month": month_days,
        "reward_days": REFERRAL_REWARD_DAYS,
        "reward_tier": REFERRAL_REWARD_TIER,
        "monthly_cap_days": REFERRAL_MONTHLY_CAP_DAYS,
    }
