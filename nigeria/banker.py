"""Banker of the Day: one published pick a day, chosen by a fixed rule and
recorded when chosen, so yesterday's banker can be graded honestly.

The rule: from the PUBLIC slate (the free picks an anonymous visitor already
sees on /picks), the pick with the highest estimated chance among matches
kicking off on the current Lagos day that have not kicked off. Ties go to
the earlier kickoff. Choosing from the public slate means this page never
gives away a pick that only paid plans see.

Why record it: a "yesterday's banker" line worked out after the results are
in could pick whichever pick won. The choice is written to
banker_of_the_day the first time it is made, with INSERT ... ON CONFLICT DO
NOTHING so two requests racing at midnight agree, and is graded by joining
to picks_history. A day with no qualifying public pick has no banker; the
page says so rather than reaching into tomorrow or the paid slate.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

import pandas as pd

from nigeria.db import IS_POSTGRES, ensure_schema, get_conn, now_iso

LAGOS = timezone(timedelta(hours=1))   # WAT, no daylight saving


def lagos_day(now: datetime | None = None) -> date:
    return (now or datetime.now(timezone.utc)).astimezone(LAGOS).date()


def _kickoff_day(row: dict[str, Any]) -> date | None:
    ts = row.get("date")
    if ts is None:
        return None
    ts = pd.Timestamp(ts)
    if pd.isna(ts):
        return None
    if row.get("kickoff_precision") == "date":
        return ts.date()                      # a date, not a 00:00 kickoff
    if ts.tzinfo is None:
        ts = ts.tz_localize("UTC")
    return ts.tz_convert("Africa/Lagos").date()


def choose(public_slate: list[dict[str, Any]], day: date) -> dict[str, Any] | None:
    """The day's banker by the fixed rule, or None. Pure: no I/O."""
    todays = [r for r in public_slate if _kickoff_day(r) == day and r.get("pick_prob") is not None]
    if not todays:
        return None
    return sorted(todays, key=lambda r: (-float(r["pick_prob"]), str(r.get("date"))))[0]


def _row(r: Any) -> dict[str, Any]:
    return dict(r._d) if IS_POSTGRES and hasattr(r, "_d") else dict(r)


def _match_date_text(row: dict[str, Any]) -> str:
    ts = pd.Timestamp(row["date"])
    return ts.isoformat() if row.get("kickoff_precision") != "date" else ts.date().isoformat()


def record_today(public_slate: list[dict[str, Any]], *, now: datetime | None = None) -> None:
    """Record today's banker if none is recorded yet and one qualifies.
    The pick must already be a committed picks_history row."""
    ensure_schema()
    day = lagos_day(now)
    with get_conn() as c:
        if c.execute("SELECT 1 FROM banker_of_the_day WHERE day = ?", (day.isoformat(),)).fetchone():
            return
    pick = choose(public_slate, day)
    if not pick:
        return
    with get_conn() as c:
        ledger = c.execute(
            "SELECT match_date FROM picks_history WHERE league = ? AND home = ? AND away = ? "
            "AND pick_label = ? AND match_date LIKE ? AND COALESCE(voided, 0) = 0",
            (pick["league"], pick["home"], pick["away"], pick["pick_label"],
             _match_date_text(pick)[:10] + "%"),
        ).fetchone()
        if not ledger:
            return   # never record a pick the ledger will not grade
        c.execute(
            "INSERT INTO banker_of_the_day (day, match_date, league, home, away, pick_label, chosen_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (day) DO NOTHING",
            (day.isoformat(), _row(ledger)["match_date"], pick["league"], pick["home"],
             pick["away"], pick["pick_label"], now_iso()),
        )


def history(*, now: datetime | None = None, days: int = 30) -> list[dict[str, Any]]:
    """Recorded bankers, newest first, each with its ledger grade."""
    ensure_schema()
    since = (lagos_day(now) - timedelta(days=days)).isoformat()
    with get_conn() as c:
        rows = c.execute(
            "SELECT b.day, p.match_date, p.league, p.home, p.away, p.pick_label, p.selection, "
            "p.market, p.pick_prob, p.fair_odds, p.correct, p.voided, p.actual_h, p.actual_a "
            "FROM banker_of_the_day b JOIN picks_history p ON p.match_date = b.match_date "
            "AND p.league = b.league AND p.home = b.home AND p.away = b.away "
            "AND p.pick_label = b.pick_label WHERE b.day >= ? ORDER BY b.day DESC",
            (since,),
        ).fetchall()
    out = []
    for r in rows:
        d = _row(r)
        d["result"] = ("void" if d.get("voided") else "pending" if d.get("correct") is None
                       else "won" if d.get("correct") else "lost")
        out.append(d)
    return out
