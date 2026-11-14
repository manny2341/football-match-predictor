"""Emails around the end of a paid period, for customers who will not be
charged automatically.

Pay-once (Naira card, bank transfer, USSD) and USDT customers lapse unless
they come back and pay again, so the only thing standing between "forgot" and
"left" is what we tell them. Three emails, each sent at most once per paid
period (keyed on the expiry date in analytics_events):

  reminder  6-8 days before expiry, worded for how they actually paid. It used
            to say "your USDT payment" to Naira customers too.
  ended     the day access ends, for every customer who had paid. A notice
            about their own account, not marketing.
  winback   3 days later, once, asking what would bring them back. Skipped for
            anyone who cancelled their renewal on purpose: they already told us.

A Week Pass lasts 7 days, so the 6-8 day reminder would land the morning
after purchase. Its reminder goes 1-2 days before the end instead. It gets
no win-back: a pass ending is the product working, and asking "why didn't
you renew?" every week would be noise.

And one for card subscribers, who are charged automatically:

  heads_up  ~3 days before Paystack's next charge, with the date and amount
            read from Paystack itself. Failed card renewals, not cancellations,
            were where paying customers were being lost.

Only customers who have actually paid are emailed, so trial grants never
receive "your payment" wording. "Paid" means a row in payment_transactions
or a Paystack payment event: the ledger only began on 10 October 2026, and
customers who paid before that (including every failed renewal so far)
would otherwise be invisible here.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from nigeria.db import (
    IS_POSTGRES,
    claim_notification_delivery,
    ensure_schema,
    finish_notification_delivery,
    get_conn,
    log_event,
)
from nigeria.email import (
    send_access_ended, send_renewal_heads_up, send_renewal_reminder, send_winback,
)

PAID_TIERS = ("silver", "gold", "diamond")

_PAID_BEFORE = (
    "(EXISTS (SELECT 1 FROM payment_transactions p "
    "         WHERE p.email = users.email AND p.status = 'success') "
    " OR EXISTS (SELECT 1 FROM payment_events pe "
    "         WHERE lower(pe.user_email) = lower(users.email) "
    "         AND pe.event_type IN ('charge.success', 'invoice.payment_failed', 'subscription.create')))"
)


#: The entitlement running now was bought as a Week Pass. Matched on the
#: expiry because a pass that extended another one stores the combined end
#: on both the account and its own ledger row.
_WEEK_PASS = (
    "EXISTS (SELECT 1 FROM payment_transactions wp "
    "        JOIN payment_intents wi ON wi.reference = wp.intent_reference "
    "        WHERE wp.email = users.email "
    "        AND wp.entitlement_expires_at = users.tier_expires_at "
    "        AND wi.duration_days < 32)"
)


def _row(row: Any) -> dict[str, Any]:
    if IS_POSTGRES and hasattr(row, "_d"):
        return dict(row._d)
    return dict(row)


def _expiry_day(value: str) -> str:
    return str(value)[:10]


def _already_sent(c: Any, email: str, event_type: str, expiry_day: str) -> bool:
    rows = c.execute(
        "SELECT event_data FROM analytics_events WHERE user_email = ? AND event_type = ?",
        (email, event_type),
    ).fetchall()
    for row in rows:
        data = _row(row).get("event_data") or ""
        try:
            if json.loads(data).get("expires") == expiry_day:
                return True
        except (ValueError, AttributeError):
            continue
    return False


def _paid_with(last_reference: str | None) -> str:
    return "usdt" if str(last_reference or "").startswith("crypto:") else "naira"


def _fetch_subscription(code: str) -> dict:
    from nigeria.paystack import fetch_subscription
    return fetch_subscription(code)


def _parse(value: Any) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def run_renewal_emails(
    now: datetime | None = None,
    *,
    reminder_sender: Callable[..., bool] = send_renewal_reminder,
    ended_sender: Callable[..., bool] = send_access_ended,
    winback_sender: Callable[..., bool] = send_winback,
    heads_up_sender: Callable[..., bool] = send_renewal_heads_up,
    subscription_fetcher: Callable[[str], dict] = _fetch_subscription,
) -> dict[str, int]:
    """One daily pass. Returns counts only, never addresses."""
    ensure_schema()
    now = now or datetime.now(timezone.utc)
    iso = lambda d: d.astimezone(timezone.utc).isoformat()  # noqa: E731
    tiers = ",".join(f"'{t}'" for t in PAID_TIERS)
    queued: list[tuple[str, str, dict[str, Any]]] = []

    with get_conn() as c:
        # Still paid, and nothing will charge them: monthly payments end in
        # 6-8 days, Week Passes in 1-2.
        unrenewed = (
            "SELECT email, tier, tier_expires_at, paystack_last_reference FROM users "
            f"WHERE tier IN ({tiers}) AND tier_expires_at BETWEEN ? AND ? "
            "AND (paystack_subscription_code IS NULL "
            "     OR substr(COALESCE(paystack_last_reference, ''), 1, 7) = 'crypto:') "
            f"AND {_PAID_BEFORE} "
        )
        for week_pass, sql, window in (
            (False, unrenewed + f"AND NOT {_WEEK_PASS}", (6, 8)),
            (True, unrenewed + f"AND {_WEEK_PASS}", (1, 2)),
        ):
            for raw in c.execute(
                sql, (iso(now + timedelta(days=window[0])), iso(now + timedelta(days=window[1]))),
            ).fetchall():
                row = _row(raw)
                day = _expiry_day(row["tier_expires_at"])
                if not _already_sent(c, row["email"], "renewal_reminder_sent", day):
                    queued.append(("renewal_reminder_sent", row["email"],
                                   {**row, "expires": day, "week_pass": week_pass}))

        # Dropped to Free by the sweep within the last two days. Two days, so
        # one missed cron run does not skip anyone; the dedupe stops repeats.
        # tier_expires_at survives the sweep, which is what makes this work.
        for raw in c.execute(
            "SELECT email, tier_expires_at, paystack_subscription_tier, paystack_subscription_status "
            "FROM users WHERE tier = 'free' AND tier_expires_at BETWEEN ? AND ? "
            f"AND COALESCE(active, 1) = 1 AND {_PAID_BEFORE}",
            (iso(now - timedelta(days=2)), iso(now)),
        ).fetchall():
            row = _row(raw)
            day = _expiry_day(row["tier_expires_at"])
            if not _already_sent(c, row["email"], "access_ended_sent", day):
                queued.append(("access_ended_sent", row["email"], {**row, "expires": day}))

        for raw in c.execute(
            "SELECT email, tier_expires_at, paystack_subscription_tier, paystack_subscription_status "
            "FROM users WHERE tier = 'free' AND tier_expires_at BETWEEN ? AND ? "
            "AND COALESCE(paystack_subscription_status, '') NOT IN ('cancelled', 'non-renewing') "
            f"AND COALESCE(active, 1) = 1 AND {_PAID_BEFORE} AND NOT {_WEEK_PASS}",
            (iso(now - timedelta(days=5)), iso(now - timedelta(days=3))),
        ).fetchall():
            row = _row(raw)
            day = _expiry_day(row["tier_expires_at"])
            if not _already_sent(c, row["email"], "winback_sent", day):
                queued.append(("winback_sent", row["email"], {**row, "expires": day}))

        # Card subscribers whose period ends within the week. Paystack holds
        # the real charge date and amount; it is asked below, outside the
        # transaction, and only these few rows are fetched.
        card_candidates = [
            _row(raw) for raw in c.execute(
                "SELECT email, tier, tier_expires_at, paystack_subscription_code FROM users "
                f"WHERE tier IN ({tiers}) AND paystack_subscription_code IS NOT NULL "
                "AND substr(COALESCE(paystack_last_reference, ''), 1, 7) != 'crypto:' "
                "AND COALESCE(paystack_subscription_status, 'active') = 'active' "
                "AND tier_expires_at BETWEEN ? AND ?",
                (iso(now), iso(now + timedelta(days=7))),
            ).fetchall()
        ]

        # The tier a lapsed customer had is not kept on the row once swept, so
        # read it from their latest payment, then from the subscription they
        # held (customers who paid before the ledger began have no payment row).
        for _, email, row in queued:
            if row.get("tier") in PAID_TIERS:
                continue
            last = c.execute(
                "SELECT tier FROM payment_transactions WHERE email = ? AND status = 'success' "
                "ORDER BY paid_at DESC LIMIT 1",
                (email,),
            ).fetchone()
            held = row.get("paystack_subscription_tier")
            row["tier"] = (
                (_row(last).get("tier") if last else None)
                or (held if held in PAID_TIERS else None)
                or "silver"
            )

    # Heads-up: next charge 2-3 days from now (the cron runs daily, so each
    # charge falls in exactly one run's window).
    for row in card_candidates:
        try:
            sub = subscription_fetcher(str(row["paystack_subscription_code"]))
        except Exception as exc:
            print(f"[renewals] subscription lookup failed: {type(exc).__name__}")
            continue
        charge_at = _parse(sub.get("next_payment_date"))
        if (
            str(sub.get("status") or "").lower() != "active"
            or charge_at is None
            or not (now + timedelta(days=2) < charge_at <= now + timedelta(days=3))
        ):
            continue
        day = charge_at.date().isoformat()
        with get_conn() as c:
            if _already_sent(c, row["email"], "renewal_heads_up_sent", day):
                continue
        amount = sub.get("amount")
        queued.append(("renewal_heads_up_sent", row["email"], {
            **row, "expires": day, "charge_on": charge_at.isoformat(),
            "amount_naira": int(amount) // 100 if isinstance(amount, (int, float)) and amount > 0 else None,
        }))

    counts = {"renewal_reminder_sent": 0, "access_ended_sent": 0, "winback_sent": 0,
              "renewal_heads_up_sent": 0, "failed": 0}
    for event_type, email, row in queued:
        dedupe_key = str(row["expires"])
        attempt_id = claim_notification_delivery(
            email=email,
            kind=event_type,
            dedupe_key=dedupe_key,
            now=now,
        )
        if not attempt_id:
            continue
        error = ""
        try:
            if event_type == "renewal_reminder_sent":
                expires = datetime.fromisoformat(str(row["tier_expires_at"]).replace("Z", "+00:00"))
                sent = reminder_sender(
                    to_email=email, tier=row["tier"],
                    days_remaining=max(0, (expires - now).days),
                    expires_at=row["tier_expires_at"],
                    paid_with=_paid_with(row.get("paystack_last_reference")),
                    week_pass=bool(row.get("week_pass")),
                )
            elif event_type == "renewal_heads_up_sent":
                sent = heads_up_sender(to_email=email, tier=row["tier"], charge_on=row["charge_on"],
                                       amount_naira=row["amount_naira"])
            elif event_type == "access_ended_sent":
                sent = ended_sender(to_email=email, tier=row["tier"], ended_on=row["expires"])
            else:
                sent = winback_sender(to_email=email, tier=row["tier"])
        except Exception as exc:  # one bad address must not stop the batch
            print(f"[renewals] {event_type} failed: {type(exc).__name__}")
            sent = False
            error = type(exc).__name__
        finish_notification_delivery(
            email=email,
            kind=event_type,
            dedupe_key=dedupe_key,
            attempt_id=attempt_id,
            sent=bool(sent),
            error=error or "provider_rejected",
            now=now,
        )
        if sent:
            counts[event_type] += 1
            log_event(email=email, event_type=event_type,
                      event_data=json.dumps({"tier": row["tier"], "expires": row["expires"]}))
        else:
            counts["failed"] += 1
    return counts
