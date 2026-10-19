"""Opt-in customer return emails built from accountable BankerAI data.

This module deliberately keeps promotional consent separate from payment
email. Existing accounts default to no retention email, and a successful send
is rate-limited per account before it can be selected again.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from urllib.parse import urlencode

from nigeria.db import IS_POSTGRES, ensure_schema, get_conn, log_event
from nigeria.email import send_match_ready, send_weekly_recap
from nigeria.preferences import preferences_from_user


def _row_dict(row: Any) -> dict[str, Any]:
    if IS_POSTGRES and hasattr(row, "_d"):
        return dict(row._d)
    return dict(row)


def _iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat(timespec="seconds")


def weekly_settled_summary(*, now: datetime | None = None) -> dict[str, int]:
    """Return a reconstructible seven-day record from graded ledger rows."""
    ensure_schema()
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    start = current - timedelta(days=7)
    with get_conn() as c:
        row = c.execute(
            "SELECT COUNT(*) AS settled, "
            "SUM(CASE WHEN correct = 1 THEN 1 ELSE 0 END) AS wins, "
            "SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END) AS losses "
            "FROM picks_history WHERE correct IS NOT NULL "
            "AND COALESCE(voided, 0) = 0 AND match_date >= ? AND match_date < ?",
            (_iso(start), _iso(current)),
        ).fetchone()
    data = _row_dict(row)
    return {
        "settled": int(data.get("settled") or 0),
        "wins": int(data.get("wins") or 0),
        "losses": int(data.get("losses") or 0),
    }


def _eligible_users(*, now: datetime, limit: int) -> list[dict[str, Any]]:
    """Select only active, opted-in, recently inactive accounts."""
    inactive_before = _iso(now - timedelta(days=3))
    email_before = _iso(now - timedelta(days=7))
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM users WHERE active = 1 "
            "AND (weekly_recap_enabled = 1 OR match_ready_enabled = 1) "
            "AND (last_active_at IS NULL OR last_active_at <= ?) "
            "AND (last_retention_email_at IS NULL OR last_retention_email_at <= ?) "
            "ORDER BY COALESCE(last_active_at, created_at) ASC LIMIT ?",
            (inactive_before, email_before, max(1, min(limit, 200))),
        ).fetchall()
    return [_row_dict(row) for row in rows]


def _fixture_for_user(user: dict[str, Any], *, now: datetime) -> dict[str, Any] | None:
    prefs = preferences_from_user(user)["preferences"]
    leagues = set(prefs.get("favourite_leagues") or [])
    if not leagues:
        return None
    end = now + timedelta(days=7)
    placeholders = ",".join("?" for _ in leagues)
    with get_conn() as c:
        rows = c.execute(
            f"SELECT match_date, league, home, away FROM picks_history "
            f"WHERE league IN ({placeholders}) AND correct IS NULL "
            f"AND COALESCE(voided, 0) = 0 AND match_date > ? AND match_date <= ? "
            f"AND created_at <= ? AND created_at < match_date "
            f"ORDER BY match_date ASC LIMIT 100",
            (*sorted(leagues), _iso(now), _iso(end), _iso(now)),
        ).fetchall()
    fixtures = [_row_dict(row) for row in rows]
    if not fixtures:
        return None
    teams = set(prefs.get("favourite_teams") or [])
    if teams:
        preferred = next(
            (row for row in fixtures if row["home"] in teams or row["away"] in teams),
            None,
        )
        if preferred:
            return preferred
    return fixtures[0]


def _prediction_url(fixture: dict[str, Any]) -> str:
    query = urlencode({
        "ctx": "1",
        "league": fixture["league"],
        "date": fixture["match_date"],
        "home": fixture["home"],
        "away": fixture["away"],
        "source": "predictor",
    })
    return f"/predict?{query}"


def _mark_sent(*, email: str, now: datetime, kind: str) -> None:
    sent_at = _iso(now)
    with get_conn() as c:
        c.execute(
            "UPDATE users SET last_retention_email_at = ? WHERE email = ?",
            (sent_at, email),
        )
    log_event(
        email=email,
        event_type="retention_email_sent",
        event_data=json.dumps({"kind": kind}, separators=(",", ":")),
    )


def run_retention_email_batch(
    *,
    now: datetime | None = None,
    limit: int = 50,
    weekly_sender: Callable[..., bool] = send_weekly_recap,
    match_sender: Callable[..., bool] = send_match_ready,
) -> dict[str, int]:
    """Send one consented email at most once per seven days per account."""
    ensure_schema()
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    summary = weekly_settled_summary(now=current)
    result = {"eligible": 0, "sent": 0, "weekly": 0, "match_ready": 0, "failed": 0}
    users = _eligible_users(now=current, limit=limit)
    result["eligible"] = len(users)

    for user in users:
        email = str(user.get("email") or "").strip().lower()
        if not email:
            continue
        sent = False
        kind = ""
        # The weekly recap runs only on Monday and only when a real settled
        # denominator exists. No inferred hit rate or ROI is ever emailed.
        if current.weekday() == 0 and bool(user.get("weekly_recap_enabled")) and summary["settled"]:
            sent = weekly_sender(to_email=email, **summary)
            kind = "weekly"
        elif bool(user.get("match_ready_enabled")):
            fixture = _fixture_for_user(user, now=current)
            if fixture:
                sent = match_sender(
                    to_email=email,
                    league=str(fixture["league"]),
                    home=str(fixture["home"]),
                    away=str(fixture["away"]),
                    match_date=str(fixture["match_date"]),
                    prediction_path=_prediction_url(fixture),
                )
                kind = "match_ready"
        if sent:
            _mark_sent(email=email, now=current, kind=kind)
            result["sent"] += 1
            result[kind] += 1
        elif kind:
            result["failed"] += 1
    return result
