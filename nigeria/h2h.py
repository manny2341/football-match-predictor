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
import requests

from club.build_features import load_raw
from club.fetch_fixtures import (
    ESPN_LEAGUE_PATHS,
    ESPN_SCOREBOARD_URL,
    ESPN_TEAM_ALIASES,
    resolve_team_name,
)
from club.leagues import LEAGUES
from club.odds_api_scores import replaces_espn


_LIVE_CACHE_SECONDS = 15 * 60
_LIVE_LOOKBACK_DAYS = 90

# lru_cache keeps answers, not exceptions, so a refused scoreboard was asked
# again by every lookup: two to four requests each, on every form, head-to-head
# and played-match read, from the day ESPN began refusing the server (2 Dec
# 2026). In a burst those lookups outlasted the website's 4 s budget and its
# match pages errored. A league that has just been refused is left alone for a
# few minutes; callers get the same LiveResultsUnavailable as before.
_ESPN_RETRY_SECONDS = 5 * 60
_espn_refused_at: dict[str, float] = {}


class LiveResultsUnavailable(RuntimeError):
    """The live scoreboard could not provide any usable month."""


@lru_cache(maxsize=32)
def _matches(league: str) -> pd.DataFrame:
    """Load-and-cache all historical matches for a league."""
    df = load_raw(league)
    return df[["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]].copy()


def _live_results_enabled() -> bool:
    return os.getenv("BANKERAI_LIVE_RESULTS", "1").strip().lower() not in {
        "0", "false", "no", "off",
    }


def _score(value: object) -> int | None:
    try:
        return int(float(str(value)))
    except (TypeError, ValueError):
        return None


@lru_cache(maxsize=96)
def _espn_completed_matches(league: str, cache_bucket: int) -> tuple[pd.DataFrame, str]:
    """Recent completed league results from ESPN, cached for 15 minutes.

    football-data.co.uk remains the long-term historical source, but its
    current-season CSV can lag or fail to refresh. The Coach needs the latest
    completed matches, so this small overlay fetches only the recent calendar
    months and is merged over the stored history by ``_matches_with_live``.
    ``cache_bucket`` is deliberately unused beyond the cache key.
    """
    del cache_bucket
    path = ESPN_LEAGUE_PATHS.get(league)
    if not path:
        return pd.DataFrame(columns=[
            "Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR",
        ]), "unsupported"
    if replaces_espn(league):
        raise LiveResultsUnavailable("The Odds API is the live source")

    refused_at = _espn_refused_at.get(league)
    if refused_at is not None and time.monotonic() - refused_at < _ESPN_RETRY_SECONDS:
        raise LiveResultsUnavailable("scoreboard refused moments ago")

    now = pd.Timestamp.now(tz="UTC")
    start = now - pd.Timedelta(days=_LIVE_LOOKBACK_DAYS)
    months: list[str] = []
    cursor = start.replace(day=1)
    while cursor <= now:
        months.append(cursor.strftime("%Y%m"))
        cursor = (cursor + pd.Timedelta(days=32)).replace(day=1)

    stored = _matches(league)
    known = set(stored["HomeTeam"]).union(stored["AwayTeam"])
    aliases = ESPN_TEAM_ALIASES.get(league, {})
    events: list[dict] = []
    failed = 0
    for month in months:
        url = ESPN_SCOREBOARD_URL.format(path=path, month=month)
        try:
            response = requests.get(url, timeout=10)
            response.raise_for_status()
            payload = response.json()
            if not isinstance(payload, dict) or not isinstance(payload.get("events"), list):
                raise ValueError("scoreboard payload has no event list")
            events.extend(event for event in payload["events"] if isinstance(event, dict))
        except (requests.RequestException, ValueError):
            failed += 1

    if failed == len(months):
        _espn_refused_at[league] = time.monotonic()
        raise LiveResultsUnavailable("all recent scoreboard months failed")

    rows: list[dict] = []
    seen: set[str] = set()
    for event in events:
        event_id = str(event.get("id") or "")
        if event_id and event_id in seen:
            continue
        if event_id:
            seen.add(event_id)
        status = ((event.get("status") or {}).get("type") or {}).get("name")
        if status != "STATUS_FULL_TIME":
            continue
        played = pd.to_datetime(event.get("date"), errors="coerce", utc=True)
        if pd.isna(played) or played > now:
            continue
        competitions = event.get("competitions") or []
        if not isinstance(competitions, list) or not competitions \
                or not isinstance(competitions[0], dict):
            continue
        competitors = competitions[0].get("competitors") or []
        if not isinstance(competitors, list):
            continue
        sides: dict[str, tuple[str, int]] = {}
        for competitor in competitors:
            if not isinstance(competitor, dict):
                continue
            home_away = competitor.get("homeAway")
            team = competitor.get("team") or {}
            if not isinstance(team, dict):
                continue
            espn_name = str(team.get("displayName") or "").strip()
            goals = _score(competitor.get("score"))
            if home_away not in {"home", "away"} or not espn_name or goals is None:
                continue
            resolved = resolve_team_name(espn_name, known, aliases)
            if not resolved:
                continue
            sides[home_away] = (resolved, goals)
        if set(sides) != {"home", "away"}:
            continue
        home, hg = sides["home"]
        away, ag = sides["away"]
        rows.append({
            "Date": played.tz_convert(None).normalize(),
            "HomeTeam": home,
            "AwayTeam": away,
            "FTHG": hg,
            "FTAG": ag,
            "FTR": "H" if hg > ag else "A" if ag > hg else "D",
        })

    status = "partial" if failed else "current"
    return pd.DataFrame(rows, columns=[
        "Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR",
    ]), status


@lru_cache(maxsize=96)
def _odds_api_completed_matches(league: str, cache_bucket: int) -> pd.DataFrame:
    """Recent finals from The Odds API, read from the daily refresh's cache.

    The fallback for when ESPN refuses the server (403 from 2 Dec 2026). It
    never calls the API itself: a reader's request must not spend credits,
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
    aliases = {**ESPN_TEAM_ALIASES.get(league, {}), **ODDS_API_TEAM_ALIASES.get(league, {})}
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
    try:
        live, status = _espn_completed_matches(league, bucket)
    except LiveResultsUnavailable:
        live = _odds_api_completed_matches(league, bucket)
        if live.empty:
            return stored.copy(), "unavailable"
        status = "fallback"
    if live.empty:
        return stored.copy(), status
    merged = pd.concat([stored, live], ignore_index=True)
    merged = merged.drop_duplicates(
        subset=["Date", "HomeTeam", "AwayTeam"], keep="last",
    ).sort_values("Date").reset_index(drop=True)
    return merged, status


def recent_live_results(league: str) -> pd.DataFrame:
    """Recent completed matches from ESPN (football-data team names), or an
    empty frame when live results are off or unreachable. Shared with the
    league tables so both read one cached overlay."""
    empty = pd.DataFrame(columns=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"])
    if not _live_results_enabled():
        return empty
    bucket = int(time.time() // _LIVE_CACHE_SECONDS)
    try:
        live, _status = _espn_completed_matches(league, bucket)
    except LiveResultsUnavailable:
        return _odds_api_completed_matches(league, bucket)
    return live


def invalidate_h2h_cache() -> None:
    """Make the next Coach lookup read the freshly downloaded result files."""
    _matches.cache_clear()
    _espn_completed_matches.cache_clear()
    _espn_refused_at.clear()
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
