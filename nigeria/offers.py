"""One-off plan-offer email: Free to Silver (December 2026).

8 Dec 2026: 369 free accounts, 10 paying. The owner approved one offer email
to recently active Free accounts, after the privacy notice was updated to say
BankerAI may send occasional offers about its plans, each with an opt-out.

Who gets it, every rule applied before the per-run cap:
  * tier free (or the legacy "waitlist"), account active, not opted out
    (users.offers_opt_out)
  * signed in or used the site in the last ACTIVE_DAYS days (last_active_at)
  * no paid access ended in the last RECENT_PAID_DAYS days: those readers get
    the win-back email instead, and one sales email per person is enough
  * a deliverable-looking address (the same check the sign-up reminder uses)
  * never sent before: notification_deliveries kind offer_free_to_silver,
    key "dec-2026", is a permanent guard, so the same person never gets it
    twice however many times the run is called

Batch mail: it holds while Brevo's daily sends are down to the sign-in
reserve, and nothing is claimed for anyone it did not send to, so the next
run picks them up.

The unsubscribe link carries the account id and an HMAC, never the email
address. The key is derived from ADMIN_TOKEN, which Railway already holds,
so there is no new secret to set or leak.
"""
from __future__ import annotations

import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

KIND = "offer_free_to_silver"
DEDUPE_KEY = "dec-2026"
ACTIVE_DAYS = 90
RECENT_PAID_DAYS = 30
#: Brevo's free plan is 300 a day; the sign-in reserve is kept back on top.
MAX_PER_RUN = 150

API_URL = os.environ.get("PUBLIC_API_URL", "https://bankerai-production.up.railway.app").rstrip("/")


class OffersUnavailable(RuntimeError):
    """No signing key: links could not be made, so nothing may be sent."""


def _key() -> bytes:
    token = os.environ.get("ADMIN_TOKEN", "").strip()
    if not token:
        raise OffersUnavailable("ADMIN_TOKEN is not set")
    return hmac.new(token.encode(), b"bankerai-offers-unsubscribe-v1", hashlib.sha256).digest()


def unsubscribe_token(user_id: int) -> str:
    return hmac.new(_key(), str(int(user_id)).encode(), hashlib.sha256).hexdigest()[:32]


def token_ok(user_id: int, token: str) -> bool:
    try:
        expected = unsubscribe_token(user_id)
    except OffersUnavailable:
        return False
    return hmac.compare_digest(expected, (token or "").strip())


def unsubscribe_links(user_id: int) -> tuple[str, str]:
    """(page link for the email body, one-click POST URL for the header)."""
    from nigeria.email import SITE_URL

    t = unsubscribe_token(user_id)
    return (f"{SITE_URL}/unsubscribe?u={int(user_id)}&t={t}",
            f"{API_URL}/offers/unsubscribe?u={int(user_id)}&t={t}")


def _parse_ts(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        d = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _first_name(name: Any) -> str:
    first = str(name or "").strip().split(" ")[0]
    # A name field holding an address or a handle reads worse than none.
    if not first or "@" in first or len(first) > 30 or not first[0].isalpha():
        return ""
    return first[:1].upper() + first[1:]


def _rows() -> list[dict[str, Any]]:
    from nigeria.db import IS_POSTGRES, ensure_schema, get_conn

    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT id, email, name, tier, active, last_active_at, tier_expires_at, "
            "offers_opt_out FROM users WHERE tier IN ('free', 'waitlist')"
        ).fetchall()
    return [r._d if IS_POSTGRES and hasattr(r, "_d") else dict(r) for r in rows]


def select_recipients(rows: list[dict[str, Any]], *, now: datetime) -> tuple[list[dict], dict[str, int]]:
    from nigeria.finish_signup import looks_deliverable

    counts = {"free_accounts": len(rows), "opted_out": 0, "inactive": 0,
              "recently_paid": 0, "undeliverable": 0}
    out = []
    for r in rows:
        email = str(r.get("email") or "").strip().lower()
        if r.get("active") is not None and int(r.get("active") or 0) == 0:
            counts["inactive"] += 1
            continue
        if int(r.get("offers_opt_out") or 0):
            counts["opted_out"] += 1
            continue
        seen = _parse_ts(r.get("last_active_at"))
        if not seen or seen < now - timedelta(days=ACTIVE_DAYS):
            counts["inactive"] += 1
            continue
        ended = _parse_ts(r.get("tier_expires_at"))
        if ended and ended > now - timedelta(days=RECENT_PAID_DAYS):
            counts["recently_paid"] += 1
            continue
        if not email or email.startswith("deleted:") or not looks_deliverable(email):
            counts["undeliverable"] += 1
            continue
        out.append({"id": int(r["id"]), "email": email, "first_name": _first_name(r.get("name"))})
    return out, counts


def _already_sent(emails: list[str]) -> set[str]:
    if not emails:
        return set()
    from nigeria.db import IS_POSTGRES, get_conn

    placeholders = ",".join("?" for _ in emails)
    with get_conn() as c:
        rows = c.execute(
            "SELECT user_email FROM notification_deliveries "
            f"WHERE kind = ? AND dedupe_key = ? AND status = 'sent' AND user_email IN ({placeholders})",
            (KIND, DEDUPE_KEY, *emails),
        ).fetchall()
    return {str((r._d if IS_POSTGRES and hasattr(r, "_d") else dict(r))["user_email"]) for r in rows}


def run_free_to_silver_offer(
    *, dry_run: bool = True, now: datetime | None = None,
    rows: list[dict[str, Any]] | None = None,
    sender: Callable[..., bool] | None = None,
    sends_left: Callable[[], int | None] | None = None,
    limit: int = MAX_PER_RUN,
) -> dict[str, Any]:
    """Select and, unless dry_run, send. Returns counts only, never addresses.

    dry_run writes nothing: no claims, no email.
    """
    from nigeria import email as mail
    from nigeria.db import claim_notification_delivery, finish_notification_delivery, log_event, paid_subscriber_count
    from nigeria.pricing import WEEK_PASS_DAYS, resolve_pricing

    _key()  # refuse up front rather than send mail with broken links
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    recipients, counts = select_recipients(_rows() if rows is None else rows, now=current)
    sent_before = _already_sent([r["email"] for r in recipients])
    due = [r for r in recipients if r["email"] not in sent_before]
    result: dict[str, Any] = {
        "dry_run": dry_run, **counts, "eligible": len(recipients),
        "already_sent": len(sent_before), "due": len(due),
        "sent": 0, "failed": 0, "deferred": max(0, len(due) - limit),
        "held_for_signin_codes": False,
    }
    if dry_run or not due:
        return result

    left = (sends_left or mail.daily_sends_left)()
    reserve = mail._signin_reserve()
    if left is not None and left <= reserve:
        result["held_for_signin_codes"] = True
        result["deferred"] = len(due)
        return result
    budget = limit if left is None else min(limit, left - reserve)

    snap = resolve_pricing(paid_subscriber_count())
    silver = next(p for p in snap["plans"] if p["id"] == "silver")
    send = sender or mail.send_free_to_silver_offer
    batch = due[:max(0, budget)]
    for r in batch:
        attempt_id = claim_notification_delivery(
            email=r["email"], kind=KIND, dedupe_key=DEDUPE_KEY, now=current)
        if not attempt_id:
            result["already_sent"] += 1
            continue
        page, one_click = unsubscribe_links(r["id"])
        error = ""
        try:
            ok = bool(send(
                to_email=r["email"], first_name=r["first_name"],
                silver_price=int(silver["price"]), silver_list_price=int(silver["list_price"]),
                week_price=silver.get("week_price"), week_days=WEEK_PASS_DAYS,
                founding_open=bool(snap["founding_open"]),
                unsubscribe_url=page, one_click_url=one_click,
            ))
        except Exception as exc:  # recorded as failed; the next run retries
            ok = False
            error = type(exc).__name__
        finish_notification_delivery(
            email=r["email"], kind=KIND, dedupe_key=DEDUPE_KEY, attempt_id=attempt_id,
            sent=ok, error=error or "provider_rejected", now=current)
        if ok:
            log_event(email=r["email"], event_type="offer_email_sent",
                      event_data='{"offer": "free_to_silver", "key": "dec-2026"}')
        result["sent" if ok else "failed"] += 1
    result["deferred"] = len(due) - len(batch)
    return result
