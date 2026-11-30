"""Opt-in customer notifications built from accountable BankerAI data.

Notification consent is separate from transactional payment email. Weekly
recaps and match-ready alerts follow their own schedules and duplicate guards;
they are not withheld merely because a customer recently used BankerAI.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from urllib.parse import urlencode

from nigeria.db import (
    IS_POSTGRES,
    claim_notification_delivery,
    ensure_schema,
    finish_notification_delivery,
    get_conn,
    log_event,
    update_notification_preferences,
)
from nigeria.email import (
    send_match_ready_digest,
    send_notification_confirmation,
    send_weekly_recap,
)
from nigeria.pick_identity import public_fixture_id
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


def _eligible_users(*, limit: int) -> list[dict[str, Any]]:
    """Select active accounts that explicitly enabled a notification."""
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM users WHERE active = 1 "
            "AND (weekly_recap_enabled = 1 OR match_ready_enabled = 1) "
            "ORDER BY created_at ASC LIMIT ?",
            (max(1, min(limit, 200)),),
        ).fetchall()
    return [_row_dict(row) for row in rows]


def _fixtures_for_user(user: dict[str, Any], *, now: datetime) -> list[dict[str, Any]]:
    """Return accountable fixtures that match the customer's saved choices.

    Favourite teams are strict: once at least one team is saved, an unrelated
    match from the same league must never be used as a fallback. Accounts that
    have only saved leagues keep the original one-fixture reminder behaviour.
    """
    prefs = preferences_from_user(user)["preferences"]
    leagues = set(prefs.get("favourite_leagues") or [])
    teams = set(prefs.get("favourite_teams") or [])
    if not leagues and not teams:
        return []
    # The job runs daily. A 24-hour window makes the message genuinely timely
    # and avoids emailing a match that may still be a week away.
    end = now + timedelta(hours=24)
    if teams:
        placeholders = ",".join("?" for _ in teams)
        preference_clause = f"(home IN ({placeholders}) OR away IN ({placeholders}))"
        preference_params = (*sorted(teams), *sorted(teams))
    else:
        placeholders = ",".join("?" for _ in leagues)
        preference_clause = f"league IN ({placeholders})"
        preference_params = tuple(sorted(leagues))
    with get_conn() as c:
        rows = c.execute(
            f"SELECT DISTINCT match_date, league, home, away FROM picks_history "
            f"WHERE {preference_clause} AND correct IS NULL "
            f"AND COALESCE(voided, 0) = 0 AND match_date > ? AND match_date <= ? "
            f"AND created_at <= ? AND created_at < match_date "
            f"ORDER BY match_date ASC LIMIT 100",
            (*preference_params, _iso(now), _iso(end), _iso(now)),
        ).fetchall()
    fixtures = [_row_dict(row) for row in rows]
    return fixtures if teams else fixtures[:1]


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


def _send_once(
    *, email: str, kind: str, dedupe_key: str, now: datetime,
    sender: Callable[[], bool],
) -> str:
    """Return sent, failed, or skipped for one duplicate-safe delivery."""
    attempt_id = claim_notification_delivery(
        email=email, kind=kind, dedupe_key=dedupe_key, now=now,
    )
    if not attempt_id:
        return "skipped"
    error = ""
    try:
        sent = bool(sender())
    except Exception as exc:
        sent = False
        error = type(exc).__name__
    finish_notification_delivery(
        email=email,
        kind=kind,
        dedupe_key=dedupe_key,
        attempt_id=attempt_id,
        sent=sent,
        error=error or "provider_rejected",
        now=now,
    )
    if not sent:
        return "failed"
    log_event(
        email=email,
        event_type="notification_email_sent",
        event_data=json.dumps(
            {"kind": kind, "dedupe_key": dedupe_key}, separators=(",", ":"),
        ),
    )
    return "sent"


def save_notification_preferences(
    *, email: str, weekly_recap_enabled: bool, match_ready_enabled: bool,
    picks_alert_enabled: bool | None = None,
    weekly_review_enabled: bool | None = None,
    result_emails_enabled: bool | None = None,
    confirmation_sender: Callable[..., bool] = send_notification_confirmation,
) -> dict[str, Any]:
    """Save consent and send one observable confirmation for this account.

    picks_alert_enabled=None keeps the stored value (a client that predates
    the alert must not switch it off by leaving it out).
    """
    updated_at = update_notification_preferences(
        email=email,
        weekly_recap_enabled=weekly_recap_enabled,
        match_ready_enabled=match_ready_enabled,
        picks_alert_enabled=picks_alert_enabled,
        weekly_review_enabled=weekly_review_enabled,
        result_emails_enabled=result_emails_enabled,
    )
    if result_emails_enabled is None:
        from nigeria.db import notification_preferences as _stored
        result_emails_enabled = bool((_stored(email) or {}).get("result_emails_enabled"))
    if picks_alert_enabled is None or weekly_review_enabled is None:
        from nigeria.db import notification_preferences
        stored = notification_preferences(email) or {}
        if picks_alert_enabled is None:
            picks_alert_enabled = bool(stored.get("picks_alert_enabled"))
        if weekly_review_enabled is None:
            weekly_review_enabled = bool(stored.get("weekly_review_enabled"))
    log_event(
        email=email,
        event_type="notification_preferences_updated",
        event_data=json.dumps(
            {
                "weekly_recap_enabled": weekly_recap_enabled,
                "match_ready_enabled": match_ready_enabled,
                "picks_alert_enabled": picks_alert_enabled,
                "weekly_review_enabled": weekly_review_enabled,
                "result_emails_enabled": result_emails_enabled,
            },
            separators=(",", ":"),
        ),
    )
    enabled = (weekly_recap_enabled or match_ready_enabled
               or picks_alert_enabled or weekly_review_enabled)
    confirmation_sent = False
    # Existing opted-in customers also receive the confirmation on their next
    # save after launch because the delivery ledger, not the old preference
    # value, is the source of truth for whether it has been sent.
    if enabled:
        current = datetime.now(timezone.utc)
        result = _send_once(
            email=email,
            kind="preferences_confirmation",
            # The early pick alert arrived after many members had already
            # received the v1 confirmation; switching it on earns its own.
            # Each later channel earns its own confirmation; members who got
            # v1 before it existed would otherwise never hear it is on.
            dedupe_key=(
                "weekly-review-v1" if weekly_review_enabled
                else "picks-alert-v1" if picks_alert_enabled else "v1"
            ),
            now=current,
            sender=lambda: confirmation_sender(
                to_email=email,
                weekly_recap_enabled=weekly_recap_enabled,
                match_ready_enabled=match_ready_enabled,
                picks_alert_enabled=picks_alert_enabled,
                weekly_review_enabled=weekly_review_enabled,
            ),
        )
        confirmation_sent = result == "sent"
    return {
        "weekly_recap_enabled": weekly_recap_enabled,
        "match_ready_enabled": match_ready_enabled,
        "picks_alert_enabled": picks_alert_enabled,
        "weekly_review_enabled": weekly_review_enabled,
        "result_emails_enabled": result_emails_enabled,
        "updated_at": updated_at,
        "confirmation_sent": confirmation_sent,
    }


def run_retention_email_batch(
    *,
    now: datetime | None = None,
    limit: int = 50,
    weekly_sender: Callable[..., bool] = send_weekly_recap,
    match_sender: Callable[..., bool] = send_match_ready_digest,
) -> dict[str, int]:
    """Send scheduled notifications with per-message duplicate protection."""
    ensure_schema()
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    summary = weekly_settled_summary(now=current)
    result = {"eligible": 0, "sent": 0, "weekly": 0, "match_ready": 0, "failed": 0}
    users = _eligible_users(limit=limit)
    result["eligible"] = len(users)

    for user in users:
        email = str(user.get("email") or "").strip().lower()
        if not email:
            continue
        if bool(user.get("match_ready_enabled")):
            fixtures = _fixtures_for_user(user, now=current)
            claimed: list[tuple[str, str, dict[str, Any]]] = []
            for fixture in fixtures:
                fixture_key = public_fixture_id(
                    league=str(fixture["league"]),
                    match_date=fixture["match_date"],
                    home=str(fixture["home"]),
                    away=str(fixture["away"]),
                )
                attempt_id = claim_notification_delivery(
                    email=email,
                    kind="match_ready",
                    dedupe_key=fixture_key,
                    now=current,
                )
                if attempt_id:
                    claimed.append((fixture_key, attempt_id, fixture))
            if claimed:
                delivery_error = ""
                email_fixtures = [
                    {
                        "league": str(fixture["league"]),
                        "home": str(fixture["home"]),
                        "away": str(fixture["away"]),
                        "match_date": str(fixture["match_date"]),
                        "prediction_path": _prediction_url(fixture),
                    }
                    for _fixture_key, _attempt_id, fixture in claimed
                ]
                try:
                    sent = bool(match_sender(to_email=email, fixtures=email_fixtures))
                except Exception as exc:
                    sent = False
                    delivery_error = type(exc).__name__
                for fixture_key, attempt_id, _fixture in claimed:
                    finish_notification_delivery(
                        email=email,
                        kind="match_ready",
                        dedupe_key=fixture_key,
                        attempt_id=attempt_id,
                        sent=sent,
                        error=delivery_error or "provider_rejected",
                        now=current,
                    )
                if sent:
                    log_event(
                        email=email,
                        event_type="notification_email_sent",
                        event_data=json.dumps(
                            {"kind": "match_ready", "fixture_count": len(claimed)},
                            separators=(",", ":"),
                        ),
                    )
                    result["sent"] += 1
                    result["match_ready"] += 1
                else:
                    result["failed"] += 1

        # Weekly recap is independent of match-ready delivery. It runs on
        # Monday for every opted-in account and contains only reconstructible
        # settled-ledger counts.
        if (
            current.weekday() == 0
            and bool(user.get("weekly_recap_enabled"))
            and summary["settled"]
        ):
            iso_year, iso_week, _ = current.isocalendar()
            outcome = _send_once(
                email=email,
                kind="weekly",
                dedupe_key=f"{iso_year}-W{iso_week:02d}",
                now=current,
                sender=lambda: weekly_sender(to_email=email, **summary),
            )
            if outcome == "sent":
                result["sent"] += 1
                result["weekly"] += 1
            elif outcome == "failed":
                result["failed"] += 1
    return result
