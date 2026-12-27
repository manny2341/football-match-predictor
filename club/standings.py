"""Current domestic-league tables reconstructed from completed results.

These tables are a navigation aid, not part of the prediction ledger.  They
are deliberately derived from the same completed-match files used by the
model and labelled as reconstructed because the feed does not carry official
points deductions or every competition-specific tie-break rule.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Callable, Iterable

import pandas as pd

from club.leagues import league_data_dir


REQUIRED_COLUMNS = {
    "Date", "season", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR",
}


def standings_from_matches(matches: pd.DataFrame) -> list[dict]:
    """Return a standard P/W/D/L/GF/GA/GD/Pts table for one season."""
    missing = REQUIRED_COLUMNS - set(matches.columns)
    if missing:
        raise ValueError(f"standings source missing: {', '.join(sorted(missing))}")

    played = matches.dropna(subset=["HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]).copy()
    if played.empty:
        return []
    played["Date"] = pd.to_datetime(played["Date"], errors="coerce")
    played = played.dropna(subset=["Date"]).sort_values("Date", kind="stable")

    rows: dict[str, dict] = {}
    form: dict[str, list[str]] = {}

    def row(team: str) -> dict:
        return rows.setdefault(team, {
            "team": team, "played": 0, "won": 0, "drawn": 0, "lost": 0,
            "goals_for": 0, "goals_against": 0, "goal_difference": 0,
            "points": 0, "form": [],
        })

    for match in played.itertuples(index=False):
        home, away = str(match.HomeTeam), str(match.AwayTeam)
        hg, ag = int(match.FTHG), int(match.FTAG)
        result = str(match.FTR).upper()
        if result not in {"H", "D", "A"}:
            continue
        home_row, away_row = row(home), row(away)
        for current, gf, ga in ((home_row, hg, ag), (away_row, ag, hg)):
            current["played"] += 1
            current["goals_for"] += gf
            current["goals_against"] += ga
        if result == "H":
            home_row["won"] += 1; home_row["points"] += 3
            away_row["lost"] += 1
            home_form, away_form = "W", "L"
        elif result == "A":
            away_row["won"] += 1; away_row["points"] += 3
            home_row["lost"] += 1
            home_form, away_form = "L", "W"
        else:
            home_row["drawn"] += 1; away_row["drawn"] += 1
            home_row["points"] += 1; away_row["points"] += 1
            home_form = away_form = "D"
        form.setdefault(home, []).append(home_form)
        form.setdefault(away, []).append(away_form)

    for team, current in rows.items():
        current["goal_difference"] = current["goals_for"] - current["goals_against"]
        current["form"] = form.get(team, [])[-5:]

    ordered = sorted(
        rows.values(),
        key=lambda item: (
            -item["points"], -item["goal_difference"], -item["goals_for"],
            item["team"].casefold(),
        ),
    )
    for position, current in enumerate(ordered, 1):
        current["position"] = position
    return ordered


#: Live results fill the gap only while the stored feed is mid-season and
#: behind by less than this. A bigger gap is a season boundary: a calendar-
#: year league's new season must not be added onto last season's table.
LIVE_GAP_MAX_DAYS = 45


def _live_supplement(season_matches: pd.DataFrame, live: pd.DataFrame,
                     today: pd.Timestamp) -> pd.DataFrame:
    """Completed live results newer than the stored feed, for this season.

    football-data.co.uk stays authoritative: only matches dated after its
    last result are taken, only between teams already in this season's
    table (an unresolved name is dropped, not invented as a new club), and
    nothing at all when the stored feed is a season-boundary distance behind.
    """
    if live is None or live.empty:
        return live.iloc[0:0] if live is not None else pd.DataFrame()
    stored_last = season_matches["Date"].max()
    if pd.isna(stored_last) or (today - stored_last).days > LIVE_GAP_MAX_DAYS:
        return live.iloc[0:0]
    teams = set(season_matches["HomeTeam"]).union(season_matches["AwayTeam"])
    recent = live.copy()
    recent["Date"] = pd.to_datetime(recent["Date"], errors="coerce")
    recent = recent[
        (recent["Date"] > stored_last)
        & (recent["Date"] <= today)
        & recent["HomeTeam"].isin(teams)
        & recent["AwayTeam"].isin(teams)
    ]
    return recent.drop_duplicates(subset=["Date", "HomeTeam", "AwayTeam"])


def build_standings(
    league: str,
    *,
    club_root: Path | None = None,
    as_of: date | None = None,
    live_results: Callable[[str], pd.DataFrame] | None = None,
) -> dict:
    """Load the latest completed season for ``league`` and build its table.

    ``live_results(league)`` may return recent completed matches (Date,
    HomeTeam, AwayTeam, FTHG, FTAG, FTR, football-data team names). They
    fill the days football-data.co.uk has not published yet: on 9 Nov 2026
    its files ran to 2 Nov, so every table missed a week of results that
    were already known and the grading job had already used.
    """
    root = club_root or Path(__file__).resolve().parent
    path = league_data_dir(league, root) / "processed.parquet"
    if not path.exists():
        raise FileNotFoundError(path)

    matches = pd.read_parquet(path, columns=list(REQUIRED_COLUMNS))
    if matches.empty:
        raise ValueError("no completed matches")
    matches["Date"] = pd.to_datetime(matches["Date"], errors="coerce")
    cutoff = pd.Timestamp(as_of or date.today()) + pd.Timedelta(days=1)
    matches = matches[matches["Date"] < cutoff]
    if matches.empty:
        raise ValueError("no completed matches before cutoff")

    season_dates = matches.groupby("season", dropna=True)["Date"].max().dropna()
    if season_dates.empty:
        raise ValueError("no season metadata")
    season = season_dates.idxmax()
    season_matches = matches[matches["season"] == season]
    stored_through = season_matches["Date"].max()

    supplement = pd.DataFrame()
    if live_results is not None:
        try:
            live = live_results(league)
        except Exception:  # noqa: BLE001 - live scores are a bonus, never fatal
            live = None
        today = pd.Timestamp(as_of or date.today())
        supplement = _live_supplement(season_matches, live, today)
    if not supplement.empty:
        supplement = supplement.assign(season=season)
        season_matches = pd.concat(
            [season_matches, supplement[list(REQUIRED_COLUMNS)]], ignore_index=True,
        )

    table = standings_from_matches(season_matches)
    if not table:
        raise ValueError("no gradable matches in latest season")

    live_count = int(len(supplement))
    return {
        "league": league,
        "season": str(season),
        "updated": season_matches["Date"].max().date().isoformat(),
        "results_through": stored_through.date().isoformat(),
        "live_results": live_count,
        "source": "reconstructed_results",
        "provisional": True,
        "note": (
            "Reconstructed from completed results in BankerAI's feed"
            + (f", with the {live_count} most recent from live scores" if live_count else "")
            + ". Official points deductions and competition-specific tie-breakers may differ."
        ),
        "table": table,
    }


def domestic_position(
    team: str, leagues: Iterable[str], *, build: Callable[..., dict] | None = None,
) -> dict | None:
    """``team``'s row in whichever of ``leagues`` it is playing in now.

    The ratings registry lists every division a club has been rated in, so a
    promoted club has two. The current table says which one it is in. None
    when no current table holds the club: absent, never a near match.
    """
    build = build or build_standings
    found = []
    for league in leagues:
        try:
            result = build(league)
        except (FileNotFoundError, ValueError):
            continue
        row = next((r for r in result["table"] if r["team"] == team), None)
        if row:
            found.append({"league": league, "season": result["season"],
                          "updated": result["updated"],
                          "teams": len(result["table"]), "row": row})
    return max(found, key=lambda f: f["updated"], default=None)
