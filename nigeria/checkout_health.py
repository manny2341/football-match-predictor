"""Hourly check that a customer can still start a payment, and an alert if not.

From 20 to 30 Nov 2026 no website payment could start: a CORS change dropped
the Idempotency-Key header the checkout sends, the browser's preflight got a
400, and the button said "Failed to fetch". Nothing on the server failed, so
nothing alerted; it was found ten days later from the sales figures. This
checks the payment path the way a customer's browser meets it, every hour,
and emails the owner the first time a check fails each day.

Checks (all read-only; nothing is charged or reserved):
1. CORS preflight for both checkout starts, from https://bankerai.ng with the
   exact headers the web client sends.
2. Paystack answers with our key and each configured plan exists.
3. Naira prices can be computed (the same call the checkout makes).
4. Visits without checkouts: several signed-in people opened /subscribe in
   the last 24 hours and no checkout of any kind started in 48. That is the
   signal that would have caught the 20 Nov break on its second day, and it
   catches failures no specific check anticipates.
"""
from __future__ import annotations

import hashlib
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import requests

#: The headers the web client sends on a checkout start (web/app/subscribe).
CHECKOUT_HEADERS = "authorization,content-type,idempotency-key"
CHECKOUT_PATHS = ("/subscribe/checkout", "/subscribe/crypto/checkout")
SITE_ORIGIN = "https://bankerai.ng"
#: People opening /subscribe in 24h with no checkout in 48h before it alerts.
VISITORS_WITHOUT_CHECKOUT = 3


def _api_base() -> str:
    return (os.environ.get("PUBLIC_API_URL")
            or "https://bankerai-production.up.railway.app").rstrip("/")


def check_preflight(get=requests.options) -> list[str]:
    problems = []
    for path in CHECKOUT_PATHS:
        try:
            r = get(f"{_api_base()}{path}", timeout=15, headers={
                "Origin": SITE_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": CHECKOUT_HEADERS,
            })
            allowed = r.headers.get("access-control-allow-origin")
            if r.status_code != 200 or allowed != SITE_ORIGIN:
                problems.append(f"Browser pre-check for {path} refused (HTTP {r.status_code}): "
                                "customers' payment button will fail.")
        except Exception as e:
            problems.append(f"Browser pre-check for {path} could not reach the API ({type(e).__name__}).")
    return problems


def check_paystack(get=requests.get) -> list[str]:
    key = os.environ.get("PAYSTACK_SECRET_KEY", "").strip()
    if not key:
        return ["PAYSTACK_SECRET_KEY is not set: no Naira payment can start."]
    problems = []
    headers = {"Authorization": f"Bearer {key}"}
    for tier in ("SILVER", "GOLD", "DIAMOND"):
        code = os.environ.get(f"PAYSTACK_PLAN_{tier}", "").strip()
        if not code:
            problems.append(f"PAYSTACK_PLAN_{tier} is not set: monthly {tier.title()} cannot start.")
            continue
        try:
            r = get(f"https://api.paystack.co/plan/{code}", headers=headers, timeout=15)
            if r.status_code != 200 or not (r.json() or {}).get("status"):
                problems.append(f"Paystack refused the {tier.title()} plan (HTTP {r.status_code}).")
        except Exception as e:
            problems.append(f"Paystack could not be reached ({type(e).__name__}).")
            break
    return problems


def check_prices() -> list[str]:
    try:
        from nigeria.db import paid_subscriber_count
        from nigeria.pricing import price_for_user
        count = paid_subscriber_count()
        for tier in ("silver", "gold", "diamond"):
            if not price_for_user(tier, count, None):
                return [f"No Naira price could be computed for {tier.title()}."]
    except Exception as e:
        return [f"Naira prices could not be computed ({type(e).__name__})."]
    return []


def check_visits_without_checkouts(now: datetime | None = None) -> list[str]:
    from nigeria.db import get_conn
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    day = (current - timedelta(hours=24)).isoformat(timespec="seconds")
    two_days = (current - timedelta(hours=48)).isoformat(timespec="seconds")

    def _n(row) -> int:
        return int((row["n"] if hasattr(row, "keys") else row[0]) or 0) if row else 0

    with get_conn() as c:
        n_visitors = _n(c.execute(
            "SELECT COUNT(DISTINCT user_email) AS n FROM analytics_events "
            "WHERE event_type = 'client_page_view' AND created_at >= ? "
            "AND event_data LIKE ? AND event_data NOT LIKE ? AND user_email LIKE ?",
            (day, '%"/subscribe/%', '%/subscribe/callback%', "%@%"),
        ).fetchone())
        n_started = _n(c.execute(
            "SELECT COUNT(*) AS n FROM analytics_events WHERE created_at >= ? AND event_type IN "
            "('paystack_checkout_initiated', 'crypto_checkout_initiated')",
            (two_days,),
        ).fetchone())
    if n_visitors >= VISITORS_WITHOUT_CHECKOUT and n_started == 0:
        return [f"{n_visitors} signed-in people opened a payment page in the last 24 hours "
                "and no checkout has started in 48. Try paying on bankerai.ng."]
    return []


def run_checkout_health(*, now: datetime | None = None,
                        sender: Callable[..., bool] | None = None) -> dict[str, Any]:
    """Run every check; email the owner once per day per distinct failure set."""
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    problems = (check_preflight() + check_paystack() + check_prices()
                + check_visits_without_checkouts(current))
    alerted = "not_needed"
    if problems:
        from nigeria.email import OWNER_ALERT_EMAIL, send_checkout_alert
        from nigeria.retention import _send_once
        send = sender or send_checkout_alert
        key = current.date().isoformat() + ":" + hashlib.sha256(
            "|".join(sorted(problems)).encode()).hexdigest()[:16]
        alerted = _send_once(
            email=OWNER_ALERT_EMAIL, kind="checkout_health_alert", dedupe_key=key, now=current,
            sender=lambda: send(problems=problems),
        )
    return {"ok": not problems, "problems": problems, "alert": alerted}
