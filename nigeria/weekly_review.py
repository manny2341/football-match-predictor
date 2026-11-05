"""Silver+ weekly review: a member's own week, graded, every Monday.

Two things the member chose, and nothing else:
- the picks they saved, joined to their graded picks_history rows;
- the bets they logged in the tracker, with their own stake and price.

Neither is BankerAI's published performance. Saved picks are a slice the
member picked, and tracker P&L is their own bookmaker history, which
nigeria/tracker.py keeps out of the model record on purpose. The email says
so, and carries no site-wide hit rate.

A member with nothing settled that week gets no email: an empty review
teaches people to ignore the next one.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from nigeria.db import (
    IS_POSTGRES,
    ensure_schema,
    get_conn,
    saved_picks_settled_between,
    tracked_bets_settled_between,
)
from nigeria.email import send_weekly_review
from nigeria.retention import _send_once
from nigeria.tracker import settle_tracked_bets

REVIEW_TIERS = ("silver", "gold", "diamond")
MAX_LISTED = 10


def _row_dict(row: Any) -> dict[str, Any]:
    if IS_POSTGRES and hasattr(row, "_d"):
        return dict(row._d)
    return dict(row)


def review_window(now: datetime) -> tuple[datetime, datetime]:
    """The last complete Monday-to-Sunday week (UTC) before ``now``."""
    current = now.astimezone(timezone.utc)
    end = datetime(current.year, current.month, current.day, tzinfo=timezone.utc) - timedelta(
        days=current.weekday(),
    )
    return end - timedelta(days=7), end


def eligible_review_users(*, limit: int = 1000) -> list[dict[str, Any]]:
    placeholders = ",".join("?" for _ in REVIEW_TIERS)
    with get_conn() as c:
        rows = c.execute(
            f"SELECT * FROM users WHERE active = 1 AND weekly_review_enabled = 1 "
            f"AND LOWER(tier) IN ({placeholders}) ORDER BY created_at ASC LIMIT ?",
            (*REVIEW_TIERS, max(1, min(limit, 5000))),
        ).fetchall()
    return [_row_dict(row) for row in rows]


def _selection(row: dict[str, Any]) -> str:
    return str(row.get("selection") or row.get("pick_label") or "").strip()


def build_review(email: str, *, start: datetime, end: datetime) -> dict[str, Any] | None:
    """The member's settled week, or None when nothing settled."""
    lo, hi = start.date().isoformat(), end.date().isoformat()
    saved = saved_picks_settled_between(email, lo, hi)
    bets = tracked_bets_settled_between(email, lo, hi)
    if not saved and not bets:
        return None

    saved_rows = [
        {
            "home": r.get("home"), "away": r.get("away"),
            "selection": _selection(r),
            "score": (
                f"{int(r['actual_h'])}–{int(r['actual_a'])}"
                if r.get("actual_h") is not None and r.get("actual_a") is not None else ""
            ),
            "won": bool(r.get("correct")),
        }
        for r in saved
    ]
    staked = sum(float(b["stake"]) for b in bets)
    returned = sum(
        float(b["stake"]) * float(b["odds"]) if b["status"] == "win"
        else float(b["stake"]) if b["status"] == "push"
        else 0.0
        for b in bets
    )
    bet_rows = [
        {
            "label": (
                f"{b['home']} v {b['away']}" if b.get("home") and b.get("away") else ""
            ),
            "selection": str(b.get("selection") or ""),
            "odds": float(b["odds"]),
            "stake": float(b["stake"]),
            "status": str(b["status"]),
        }
        for b in bets
    ]
    return {
        "week_label": f"{start.strftime('%a %d %b')} – {(end - timedelta(days=1)).strftime('%a %d %b')}",
        "saved": saved_rows[:MAX_LISTED],
        "saved_total": len(saved_rows),
        "saved_won": sum(1 for r in saved_rows if r["won"]),
        "saved_lost": sum(1 for r in saved_rows if not r["won"]),
        "bets": bet_rows[:MAX_LISTED],
        "bets_total": len(bet_rows),
        "bets_won": sum(1 for b in bets if b["status"] == "win"),
        "bets_lost": sum(1 for b in bets if b["status"] == "loss"),
        "bets_push": sum(1 for b in bets if b["status"] == "push"),
        "staked": round(staked, 2),
        "returned": round(returned, 2),
        "net": round(returned - staked, 2),
    }


def run_weekly_review_batch(
    *,
    now: datetime | None = None,
    sender: Callable[..., bool] = send_weekly_review,
    settle: Callable[[str], int] = settle_tracked_bets,
) -> dict[str, int]:
    """One review per member per reviewed week, whatever day it is run."""
    ensure_schema()
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    start, end = review_window(current)
    iso_year, iso_week, _ = start.isocalendar()
    week_key = f"{iso_year}-W{iso_week:02d}"
    result = {"eligible": 0, "sent": 0, "skipped": 0, "empty": 0, "failed": 0}
    users = eligible_review_users()
    result["eligible"] = len(users)
    for user in users:
        email = str(user.get("email") or "").strip().lower()
        if not email or str(user.get("tier") or "").lower() not in REVIEW_TIERS:
            continue
        # The same automatic settlement /tracker runs when the page opens, so
        # a bet on a finished match is graded before it is reported.
        try:
            settle(email)
        except Exception:
            pass
        review = build_review(email, start=start, end=end)
        if review is None:
            result["empty"] += 1
            continue
        outcome = _send_once(
            email=email, kind="weekly_review", dedupe_key=week_key, now=current,
            sender=lambda: sender(to_email=email, review=review),
        )
        result[outcome if outcome in ("sent", "failed") else "skipped"] += 1
    return result
