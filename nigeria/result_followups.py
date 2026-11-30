"""Email a member the result of a match they asked to follow.

A reader checks a match on Predict, presses "Email me the result", and the
morning after it is played gets one email: the final score beside the
model's home, draw and away chances as they stood when they checked. A member
can also switch on "every match I check" on /notifications, which follows
each match they check from then on.

Why it exists: in the 30 days to 30 Nov 2026 only about one new account in
six came back after its second day, and the opt-in emails (weekly review,
early pick alert) had almost no takers. A match the reader chose is the one
result they want to hear about.

What it is not: these are the model's chances on a match the member chose,
not published picks, so the email shows them per match and never adds them
up into a hit rate. Published picks are graded on the Track Record.

Consent is explicit, as for every other non-transactional email: the button
or the switch, nothing inferred. Club football in the domestic leagues only;
UEFA and national-team checks use a different model and are not followed.
"""
from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import pandas as pd

from club.display_names import display_name
from club.leagues import LEAGUES
from nigeria.db import IS_POSTGRES, ensure_schema, get_conn, get_user_by_email, now_iso

#: A followed match not played within this many days of the check (postponed,
#: or a fixture the results feed never carried) stops being looked for.
FOLLOW_DAYS = 14
#: Matches listed in one email; the rest still count as reported.
MAX_LISTED = 8


def _row(row: Any) -> dict[str, Any]:
    if IS_POSTGRES and hasattr(row, "_d"):
        return dict(row._d)
    return dict(row)


def followable(league: str) -> bool:
    return league in LEAGUES


def follow_match(*, email: str, league: str, home: str, away: str,
                 p_home: float, p_draw: float, p_away: float,
                 now: datetime | None = None) -> bool:
    """Record a follow. The chances are the model's at the time of the check
    and are never recomputed: a refreshed model must not rewrite what the
    member was shown. Returns False for a league that is not followed."""
    if not followable(league):
        return False
    ensure_schema()
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    with get_conn() as c:
        c.execute(
            "INSERT INTO match_followups (email, league, home, away, checked_day, "
            "p_home, p_draw, p_away, status, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?) ON CONFLICT DO NOTHING",
            (email.strip().lower(), league, home, away, current.date().isoformat(),
             float(p_home), float(p_draw), float(p_away), now_iso()),
        )
    return True


def is_following(*, email: str, league: str, home: str, away: str) -> bool:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT 1 FROM match_followups WHERE email = ? AND league = ? AND home = ? "
            "AND away = ? AND status = 'pending' LIMIT 1",
            (email.strip().lower(), league, home, away),
        ).fetchone()
    return row is not None


def follows_every_check(email: str) -> bool:
    user = get_user_by_email(email)
    return bool(user and user.get("result_emails_enabled"))


def _pending() -> list[dict[str, Any]]:
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM match_followups WHERE status = 'pending' ORDER BY created_at",
        ).fetchall()
    return [_row(r) for r in rows]


def _set_status(rows: list[dict[str, Any]], status: str) -> None:
    with get_conn() as c:
        for r in rows:
            c.execute(
                "UPDATE match_followups SET status = ?, resolved_at = ? WHERE email = ? "
                "AND league = ? AND home = ? AND away = ? AND checked_day = ?",
                (status, now_iso(), r["email"], r["league"], r["home"], r["away"], r["checked_day"]),
            )


def _league_results(code: str) -> pd.DataFrame | None:
    """Stored results plus the live overlay the result pages use."""
    from nigeria.played_fixtures import _with_live_overlay
    from nigeria.results import latest_csv_for_league, load_results_frame
    path = latest_csv_for_league(code)
    frame = load_results_frame(path) if path else None
    if frame is None or frame.empty:
        return None
    rows = _with_live_overlay(code, frame)
    return rows[rows["FTHG"].notna() & rows["FTAG"].notna()]


def _played(follow: dict[str, Any], results: pd.DataFrame | None) -> dict[str, Any] | None:
    """The followed match's result, played on or after the day it was checked."""
    if results is None:
        return None
    since = pd.Timestamp(follow["checked_day"])
    hit = results[(results["HomeTeam"] == follow["home"]) & (results["AwayTeam"] == follow["away"])
                  & (results["Date"] >= since)].sort_values("Date")
    if hit.empty:
        return None
    r = hit.iloc[0]
    return {"date": pd.Timestamp(r["Date"]).date().isoformat(),
            "home_goals": int(r["FTHG"]), "away_goals": int(r["FTAG"])}


def _report(follow: dict[str, Any], result: dict[str, Any]) -> dict[str, Any]:
    from nigeria.played_fixtures import fixture_slug
    hd, ad = display_name(follow["home"]), display_name(follow["away"])
    chances = {"home": float(follow["p_home"]), "draw": float(follow["p_draw"]),
               "away": float(follow["p_away"])}
    likely = max(chances, key=chances.get)
    hg, ag = result["home_goals"], result["away_goals"]
    actual = "home" if hg > ag else "away" if ag > hg else "draw"
    return {
        "home": hd, "away": ad, "date": result["date"],
        "league_name": LEAGUES.get(follow["league"], {}).get("name", follow["league"]),
        "home_goals": hg, "away_goals": ag,
        "p_home": chances["home"], "p_draw": chances["draw"], "p_away": chances["away"],
        "likely": likely, "actual": actual,
        "slug": fixture_slug(hd, ad),
    }


def run_result_followups(
    *, now: datetime | None = None,
    sender: Callable[..., bool] | None = None,
) -> dict[str, int]:
    """One email per member per run, listing every followed match now played."""
    from nigeria.email import send_match_results
    from nigeria.retention import _send_once
    send = sender or send_match_results
    ensure_schema()
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    cutoff = (current - timedelta(days=FOLLOW_DAYS)).date().isoformat()
    out = {"pending": 0, "played": 0, "sent": 0, "failed": 0, "skipped": 0, "expired": 0}
    pending = _pending()
    out["pending"] = len(pending)
    cache: dict[str, pd.DataFrame | None] = {}
    by_user: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = {}
    expired: list[dict[str, Any]] = []
    for f in pending:
        if f["league"] not in cache:
            try:
                cache[f["league"]] = _league_results(f["league"])
            except Exception as exc:   # one league's feed must not stop the rest
                print(f"! [result_followups] {f['league']} results failed: {type(exc).__name__}")
                cache[f["league"]] = None
        result = _played(f, cache[f["league"]])
        if result is None:
            if f["checked_day"] < cutoff:
                expired.append(f)
            continue
        by_user.setdefault(f["email"], []).append((f, result))
    if expired:
        _set_status(expired, "expired")
        out["expired"] = len(expired)
    for email, items in by_user.items():
        out["played"] += len(items)
        reports = sorted((_report(f, r) for f, r in items), key=lambda m: m["date"])
        key = hashlib.sha256("|".join(
            sorted(f"{f['league']}:{f['home']}:{f['away']}:{f['checked_day']}" for f, _ in items)
        ).encode()).hexdigest()[:24]
        outcome = _send_once(
            email=email, kind="match_result", dedupe_key=key, now=current,
            sender=lambda e=email, rs=reports: send(to_email=e, matches=rs[:MAX_LISTED],
                                                     total=len(rs)),
        )
        if outcome == "failed":
            out["failed"] += 1
            continue
        # sent, or already sent by an earlier run: either way it is reported.
        _set_status([f for f, _ in items], "sent")
        out["sent" if outcome == "sent" else "skipped"] += 1
    return out
