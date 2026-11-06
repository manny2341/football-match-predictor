"""Gold+ early pick alert: the day's first picks, by email, before the rush.

The daily refresh commits the slate at 03:00 UTC. This runs at 05:30 UTC
(06:30 in Lagos), before the free WhatsApp drop at 09:05, so a Gold or
Diamond member who switched it on reads their list before most people have
opened the site.

What goes in the email is the top of the member's own /picks list: the
committed, not-yet-kicked-off slate, with their saved preferences applied the
same way /picks applies them. The caller builds the slate (api/main.py owns
that), so this module cannot invent a pick the ledger will not grade.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from nigeria.db import IS_POSTGRES, ensure_schema, get_conn
from nigeria.email import send_picks_alert
from nigeria.pick_identity import kickoff_precision
from nigeria.preferences import filter_pick_preferences, preferences_from_user
from nigeria.retention import _send_once

#: Tiers that get the alert. Gold is the plan that advertises it; Diamond
#: carries "All Gold features".
ALERT_TIERS = ("gold", "diamond")

#: How many picks the email lists. The rest are one tap away on /picks.
ALERT_PICKS = 5

LAGOS = timezone(timedelta(hours=1))   # WAT, no daylight saving


def _row_dict(row: Any) -> dict[str, Any]:
    if IS_POSTGRES and hasattr(row, "_d"):
        return dict(row._d)
    return dict(row)


def eligible_alert_users(*, limit: int = 500) -> list[dict[str, Any]]:
    """Active Gold+ accounts that switched the alert on. Tier is read from the
    row the expiry sweep maintains, so a lapsed member stops receiving it."""
    placeholders = ",".join("?" for _ in ALERT_TIERS)
    with get_conn() as c:
        rows = c.execute(
            f"SELECT * FROM users WHERE active = 1 AND picks_alert_enabled = 1 "
            f"AND LOWER(tier) IN ({placeholders}) ORDER BY created_at ASC LIMIT ?",
            (*ALERT_TIERS, max(1, min(limit, 1000))),
        ).fetchall()
    return [_row_dict(row) for row in rows]


def _kickoff_text(value: Any, precision: Any) -> str:
    if value is None:
        return ""
    try:
        ts = value if isinstance(value, datetime) else datetime.fromisoformat(str(value))
    except ValueError:
        return ""
    if hasattr(ts, "to_pydatetime"):
        ts = ts.to_pydatetime()
    if kickoff_precision(value, precision) != "datetime":
        return ts.strftime("%a %d %b")
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ts.astimezone(LAGOS).strftime("%a %d %b, %H:%M") + " Lagos"


def email_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Shape slate rows for the email. Probability is shown as the model's
    estimate for that one selection, never as a record."""
    out = []
    for r in rows:
        prob = r.get("pick_prob")
        out.append({
            "home": r.get("home"),
            "away": r.get("away"),
            "league": r.get("league"),
            "league_name": r.get("league_name"),
            "selection": r.get("selection") or r.get("pick_label"),
            "chance_pct": round(float(prob) * 100) if prob is not None else None,
            "kickoff": _kickoff_text(r.get("date"), r.get("kickoff_precision")),
        })
    return out


def run_picks_alert_batch(
    *,
    slate: list[dict[str, Any]],
    tier_limits: dict[str, int],
    tier_labels: dict[str, str],
    tier_weekend_limits: dict[str, int] | None = None,
    now: datetime | None = None,
    sender: Callable[..., bool] = send_picks_alert,
) -> dict[str, int]:
    """Send at most one alert per member per Lagos day.

    An empty slate sends nothing: no "no picks today" mail, and never a
    fallback ranking, because a pick that is not committed is not graded.
    """
    ensure_schema()
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    lagos_day = current.astimezone(LAGOS).date()
    day_key = lagos_day.isoformat()
    # Saturday and Sunday allowances are larger ("See all 80 picks").
    limits = (tier_weekend_limits or tier_limits) if lagos_day.weekday() >= 5 else tier_limits
    result = {"eligible": 0, "sent": 0, "skipped": 0, "empty": 0, "failed": 0}
    users = eligible_alert_users()
    result["eligible"] = len(users)
    if not slate:
        result["empty"] = len(users)
        return result

    for user in users:
        email = str(user.get("email") or "").strip().lower()
        tier = str(user.get("tier") or "").lower()
        if not email or tier not in ALERT_TIERS:
            continue
        limit = int(limits.get(tier) or tier_limits.get(tier) or 0)
        prefs = preferences_from_user(user)["preferences"]
        rows = filter_pick_preferences(list(slate), prefs, limit=limit)[:min(limit, ALERT_PICKS)]
        if not rows:
            result["empty"] += 1
            continue
        picks = email_rows(rows)
        outcome = _send_once(
            email=email,
            kind="picks_alert",
            dedupe_key=day_key,
            now=current,
            sender=lambda: sender(
                to_email=email, picks=picks,
                tier_label=tier_labels.get(tier, tier.title()), tier_limit=limit,
            ),
        )
        result[outcome if outcome in ("sent", "failed") else "skipped"] += 1
    return result
