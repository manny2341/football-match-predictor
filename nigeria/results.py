"""Stable access to BankerAI's cached football result feeds.

The refresh job, slip settlement, health reporting, and audit tooling all read
the same result files.  Keeping path selection and team matching here prevents
those consumers from depending on private refresh-job helpers.
"""
from __future__ import annotations

from pathlib import Path

import pandas as pd

from club.leagues import league_data_dir


PROJECT_ROOT = Path(__file__).resolve().parent.parent


def team_matches(name_a: str, name_b: str) -> bool:
    """Match stored team names after the feed's known harmless variations."""

    def normalise(value: str) -> str:
        return (value or "").strip().lower().replace("fc", "").replace(".", "").strip()

    return normalise(name_a) == normalise(name_b)


def latest_csv_for_league(code: str) -> Path | None:
    """Return the newest locally cached result CSV for ``code``."""
    data_dir = league_data_dir(code, PROJECT_ROOT / "club")
    if not data_dir.exists():
        return None
    single = data_dir / f"{code}_all.csv"
    if single.exists():
        return single
    csvs = sorted(data_dir.glob(f"{code}_*.csv"))
    return csvs[-1] if csvs else None


# Result files are rewritten by the refresh job, so mtime is the correct cache
# invalidation signal for parsed frames.
_RESULTS_CSV_CACHE: dict[str, tuple[float, pd.DataFrame]] = {}


def load_results_frame(path: Path) -> pd.DataFrame | None:
    """Load and normalise one result file, cached until its mtime changes."""
    key = str(path)
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return None
    cached = _RESULTS_CSV_CACHE.get(key)
    if cached is not None and cached[0] == mtime:
        return cached[1]
    try:
        frame = pd.read_csv(path, encoding="latin-1")
    except Exception:
        return None
    if "HG" in frame.columns and "HomeTeam" not in frame.columns:
        frame = frame.rename(
            columns={
                "Home": "HomeTeam",
                "Away": "AwayTeam",
                "HG": "FTHG",
                "AG": "FTAG",
                "Res": "FTR",
            }
        )
    required = {"HomeTeam", "AwayTeam", "FTHG", "FTAG", "Date"}
    if not required.issubset(frame.columns):
        return None
    frame["Date"] = pd.to_datetime(frame["Date"], dayfirst=True, errors="coerce")
    _RESULTS_CSV_CACHE[key] = (mtime, frame)
    return frame


def score_from_csv(
    match_date: str,
    league: str,
    home: str,
    away: str,
) -> tuple[int, int] | None:
    """Return a final score when the cached result feed contains the match."""
    path = latest_csv_for_league(league)
    if path is None:
        return None
    frame = load_results_frame(path)
    if frame is None:
        return None
    target = pd.to_datetime(match_date, errors="coerce")
    if pd.isna(target):
        return None
    hit = frame[
        (frame["Date"].dt.date == target.date())
        & frame["HomeTeam"].apply(lambda value: team_matches(value, home))
        & frame["AwayTeam"].apply(lambda value: team_matches(value, away))
    ]
    if hit.empty:
        return None
    row = hit.iloc[0]
    if pd.isna(row["FTHG"]) or pd.isna(row["FTAG"]):
        return None
    return int(row["FTHG"]), int(row["FTAG"])


def latest_result_date(code: str) -> str | None:
    """Return the latest completed result date available for a league."""
    path = latest_csv_for_league(code)
    if path is None:
        return None
    frame = load_results_frame(path)
    if frame is None:
        return None
    completed = frame[frame["FTHG"].notna()]
    latest = completed["Date"].max()
    return str(latest)[:10] if pd.notna(latest) else None
