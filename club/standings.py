"""Current domestic-league tables reconstructed from completed results.

These tables are a navigation aid, not part of the prediction ledger.  They
are deliberately derived from the same completed-match files used by the
model and labelled as reconstructed because the feed does not carry official
points deductions or every competition-specific tie-break rule.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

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


def build_standings(
    league: str,
    *,
    club_root: Path | None = None,
    as_of: date | None = None,
) -> dict:
    """Load the latest completed season for ``league`` and build its table."""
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
    table = standings_from_matches(season_matches)
    if not table:
        raise ValueError("no gradable matches in latest season")

    return {
        "league": league,
        "season": str(season),
        "updated": season_matches["Date"].max().date().isoformat(),
        "source": "reconstructed_results",
        "provisional": True,
        "note": (
            "Reconstructed from completed results in BankerAI's feed. "
            "Official points deductions and competition-specific tie-breakers may differ."
        ),
        "table": table,
    }
