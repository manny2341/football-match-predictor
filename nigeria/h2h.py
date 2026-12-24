"""
Team form + head-to-head lookups for the "Ask the Coach" AI assistant.

Reads the same historical CSVs the model trains on (via `club.build_features.
load_raw`) and returns compact, JSON-serializable summaries the LLM can use
in tool calls. Everything is grounded in real match data — no synthesis, no
prediction — so answers stay verifiable.

DataFrames are cached per league because CSV load + concat is expensive
(~200ms for EPL, worse for older leagues with 10 seasons).
"""
from __future__ import annotations

from functools import lru_cache
import os
import time
from typing import Literal

import pandas as pd

from club.build_features import load_raw
from club.fetch_fixtures import (
    FEED_TEAM_ALIASES,
    resolve_team_name,
)
from club.leagues import LEAGUES


_LIVE_CACHE_SECONDS = 15 * 60


@lru_cache(maxsize=32)
def _matches(league: str) -> pd.DataFrame:
    """Load-and-cache all historical matches for a league."""
    df = load_raw(league)
    return df[["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]].copy()


def _live_results_enabled() -> bool:
    return os.getenv("BANKERAI_LIVE_RESULTS", "1").strip().lower() not in {
        "0", "false", "no", "off",
    }


@lru_cache(maxsize=96)
def _odds_api_completed_matches(league: str, cache_bucket: int) -> pd.DataFrame:
    """Recent finals from The Odds API, read from the daily refresh's cache.

    football-data.co.uk's current-season files run 3-4 days late, so these are
    laid over the stored history. It never calls the API itself: a reader's request must not spend credits,
    so this is only as fresh as the last /admin/refresh. Empty when no key is
    set or the league is not covered, and the caller then reports
    "unavailable" exactly as before.
    """
    del cache_bucket
    from club.fetch_fixtures import ODDS_API_TEAM_ALIASES
    from club.odds_api_scores import cached_scores, final_scores

    columns = ["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]
    events = cached_scores(league)
    if not events:
        return pd.DataFrame(columns=columns)
    stored = _matches(league)
    known = set(stored["HomeTeam"]).union(stored["AwayTeam"])
    aliases = {**FEED_TEAM_ALIASES.get(league, {}), **ODDS_API_TEAM_ALIASES.get(league, {})}
    today = pd.Timestamp.now(tz="UTC").tz_convert(None).normalize()
    rows = []
    for day, home, away, hg, ag in final_scores(
            events, lambda name: resolve_team_name(name, known, aliases)):
        played = pd.Timestamp(day)
        if played > today:
            continue
        rows.append({"Date": played, "HomeTeam": home, "AwayTeam": away,
                     "FTHG": hg, "FTAG": ag,
                     "FTR": "H" if hg > ag else "A" if ag > hg else "D"})
    return pd.DataFrame(rows, columns=columns)


def _matches_with_live(league: str) -> tuple[pd.DataFrame, str]:
    stored = _matches(league)
    if not _live_results_enabled():
        return stored.copy(), "disabled"
    bucket = int(time.time() // _LIVE_CACHE_SECONDS)
    live = _odds_api_completed_matches(league, bucket)
    if live.empty:
        return stored.copy(), "unavailable"
    merged = pd.concat([stored, live], ignore_index=True)
    merged = merged.drop_duplicates(
        subset=["Date", "HomeTeam", "AwayTeam"], keep="last",
    ).sort_values("Date").reset_index(drop=True)
    # Not "current": the scores cache is refreshed daily, not live.
    return merged, "fallback"


def recent_live_results(league: str) -> pd.DataFrame:
    """Recent completed matches (football-data team names), or an
    empty frame when live results are off or unreachable. Shared with the
    league tables so both read one cached overlay."""
    empty = pd.DataFrame(columns=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"])
    if not _live_results_enabled():
        return empty
    bucket = int(time.time() // _LIVE_CACHE_SECONDS)
    return _odds_api_completed_matches(league, bucket)


def invalidate_h2h_cache() -> None:
    """Make the next Coach lookup read the freshly downloaded result files."""
    _matches.cache_clear()
    _odds_api_completed_matches.cache_clear()


def _match_result(team: str, home: str, away: str, hg: int, ag: int) -> str:
    """W / D / L from `team`'s perspective."""
    if hg == ag:
        return "D"
    home_won = hg > ag
    is_home = team == home
    return "W" if (home_won and is_home) or (not home_won and not is_home) else "L"


def team_form(league: str, team: str, last_n: int = 5,
              before: str | None = None) -> dict:
    """Recent form for a single team across all competitions in `league`.

    `before` (YYYY-MM-DD) bounds the history to matches played STRICTLY before
    that date — pass the kickoff of the fixture being discussed.

    Why it matters: form is only meaningful as of a moment. Asked about a
    fixture that has already been played, an unbounded query answers with
    matches that happened AFTER it, so the Coach explains a prediction using
    results that did not exist when the prediction was made. For an upcoming
    fixture the two are identical, since every completed match precedes it —
    which is exactly why the bug would sit unnoticed until someone asked about
    a settled pick.

    Only completed matches are ever considered: load_raw() drops rows without
    a final score, so fixtures cannot leak in as form.
    """
    if league not in LEAGUES:
        raise ValueError(f"Unknown league '{league}'")

    df, live_refresh_status = _matches_with_live(league)
    data_through = (
        df["Date"].max().strftime("%Y-%m-%d") if not df.empty else None
    )
    if before:
        cutoff = pd.Timestamp(before)
        df = df[df["Date"] < cutoff]
    team_matches = df[(df["HomeTeam"] == team) | (df["AwayTeam"] == team)]
    if team_matches.empty:
        return {
            "team": team, "league": league, "last_n": last_n, "before": before,
            "matches": [], "record": {"W": 0, "D": 0, "L": 0},
            "goals_for": 0, "goals_against": 0, "streak": "",
            "data_through": data_through,
            "live_refresh_status": live_refresh_status,
        }

    recent = team_matches.sort_values("Date", ascending=False).head(last_n)

    results: list[str] = []
    matches_out: list[dict] = []
    gf = ga = 0
    for row in recent.itertuples(index=False):
        result = _match_result(team, row.HomeTeam, row.AwayTeam, row.FTHG, row.FTAG)
        results.append(result)
        is_home = row.HomeTeam == team
        team_goals = int(row.FTHG if is_home else row.FTAG)
        opp_goals = int(row.FTAG if is_home else row.FTHG)
        gf += team_goals
        ga += opp_goals
        matches_out.append({
            "date":       row.Date.strftime("%Y-%m-%d"),
            "opponent":   row.AwayTeam if is_home else row.HomeTeam,
            "venue":      "H" if is_home else "A",
            "score":      f"{team_goals}-{opp_goals}",
            "result":     result,
        })

    # Streak = consecutive same-result count from most recent match.
    streak_result = results[0] if results else ""
    streak_len = 0
    for r in results:
        if r != streak_result:
            break
        streak_len += 1

    record = {"W": results.count("W"), "D": results.count("D"), "L": results.count("L")}
    return {
        "team":            team,
        "league":          league,
        "last_n":          last_n,
        # Echoed so the model can say what window it is describing, and so a
        # missing cutoff is visible rather than assumed.
        "before":          before,
        "record":          record,
        "goals_for":       gf,
        "goals_against":   ga,
        "goal_diff":       gf - ga,
        "streak":          f"{streak_len}{streak_result}" if streak_len else "",
        "form_string":     "".join(results),   # e.g. "WWDLW"
        "matches":         matches_out,
        "latest_match_date": matches_out[0]["date"],
        "data_through":    data_through,
        "live_refresh_status": live_refresh_status,
    }


def head_to_head(league: str, home: str, away: str, last_n: int = 10) -> dict:
    """Historical meetings between two teams (both venues), most recent first."""
    if league not in LEAGUES:
        raise ValueError(f"Unknown league '{league}'")

    df, live_refresh_status = _matches_with_live(league)
    data_through = (
        df["Date"].max().strftime("%Y-%m-%d") if not df.empty else None
    )
    mask = (
        ((df["HomeTeam"] == home) & (df["AwayTeam"] == away))
        | ((df["HomeTeam"] == away) & (df["AwayTeam"] == home))
    )
    meetings = df[mask].sort_values("Date", ascending=False).head(last_n)

    if meetings.empty:
        return {
            "home": home, "away": away, "league": league,
            "meetings": [], "total": 0,
            "home_team_wins": 0, "away_team_wins": 0, "draws": 0,
            "avg_goals": 0.0, "btts_pct": 0.0,
            "data_through": data_through,
            "live_refresh_status": live_refresh_status,
        }

    home_wins = away_wins = draws = 0
    total_goals = 0
    btts_count = 0
    out: list[dict] = []
    for row in meetings.itertuples(index=False):
        hg, ag = int(row.FTHG), int(row.FTAG)
        total_goals += hg + ag
        if hg > 0 and ag > 0:
            btts_count += 1
        # Wins attributed to the team named `home` / `away` in the QUERY,
        # regardless of which team was home in that specific historical fixture.
        if row.FTR == "D":
            draws += 1
        elif (row.FTR == "H" and row.HomeTeam == home) or (row.FTR == "A" and row.AwayTeam == home):
            home_wins += 1
        else:
            away_wins += 1
        out.append({
            "date":  row.Date.strftime("%Y-%m-%d"),
            "home":  row.HomeTeam,
            "away":  row.AwayTeam,
            "score": f"{hg}-{ag}",
        })

    n = len(meetings)
    return {
        "home":           home,
        "away":           away,
        "league":         league,
        "total":          n,
        "home_team_wins": home_wins,
        "away_team_wins": away_wins,
        "draws":          draws,
        "avg_goals":      round(total_goals / n, 2),
        "btts_pct":       round(100 * btts_count / n, 1),
        "meetings":       out,
        "latest_meeting_date": out[0]["date"],
        "data_through":   data_through,
        "live_refresh_status": live_refresh_status,
    }
