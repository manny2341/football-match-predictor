"""
Pull LIVE 2026 FIFA World Cup fixtures & results from football-data.org.

Free tier: 10 requests/min, no charge — plenty for our poll cadence.
Get a key at https://www.football-data.org/client/register and set:
    export FOOTBALL_DATA_API_KEY="xxxxx"

The API returns matches with status SCHEDULED / IN_PLAY / PAUSED / FINISHED
and (for knockouts) a "stage" field: GROUP_STAGE, LAST_16, QUARTER_FINALS,
SEMI_FINALS, FINAL, THIRD_PLACE.

Outputs data/live_matches.csv used by simulate.py to skip played games.
"""
from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)

API_BASE = "https://api.football-data.org/v4"
COMPETITION_CODE = "WC"  # FIFA World Cup

STAGE_MAP = {
    "GROUP_STAGE": "GROUP",
    "LAST_16": "R16",
    "QUARTER_FINALS": "QF",
    "SEMI_FINALS": "SF",
    "THIRD_PLACE": "3RD",
    "FINAL": "F",
}


def _headers() -> dict:
    key = os.environ.get("FOOTBALL_DATA_API_KEY")
    if not key:
        raise RuntimeError(
            "Set FOOTBALL_DATA_API_KEY. Register free at "
            "https://www.football-data.org/client/register"
        )
    return {"X-Auth-Token": key}


def fetch_matches(season: int | None = None) -> pd.DataFrame:
    url = f"{API_BASE}/competitions/{COMPETITION_CODE}/matches"
    params = {"season": season} if season else {}
    r = requests.get(url, headers=_headers(), params=params, timeout=30)
    r.raise_for_status()
    payload = r.json()

    rows = []
    for m in payload.get("matches", []):
        rows.append({
            "utc_date": m.get("utcDate"),
            "status": m.get("status"),
            "stage": STAGE_MAP.get(m.get("stage"), m.get("stage")),
            "home_team": (m.get("homeTeam") or {}).get("name"),
            "away_team": (m.get("awayTeam") or {}).get("name"),
            "home_score": (m.get("score") or {}).get("fullTime", {}).get("home"),
            "away_score": (m.get("score") or {}).get("fullTime", {}).get("away"),
            "winner": (m.get("score") or {}).get("winner"),
            "matchday": m.get("matchday"),
        })

    df = pd.DataFrame(rows)
    if df.empty:
        print("  ! API returned zero matches — check season / competition status.")
        return df

    df["utc_date"] = pd.to_datetime(df["utc_date"], errors="coerce")
    df = df.sort_values("utc_date").reset_index(drop=True)
    return df


NAME_ALIAS = {
    "USA": "United States",
    "Korea Republic": "South Korea",
    "IR Iran": "Iran",
    "Ivory Coast": "Ivory Coast",
    "Côte d'Ivoire": "Ivory Coast",
    "Türkiye": "Turkey",
    "Czechia": "Czech Republic",
}


def normalise_names(df: pd.DataFrame) -> pd.DataFrame:
    df["home_team"] = df["home_team"].replace(NAME_ALIAS)
    df["away_team"] = df["away_team"].replace(NAME_ALIAS)
    return df


def main() -> None:
    print("=== Fetching live 2026 World Cup data ===")
    df = fetch_matches(season=2026)
    if df.empty:
        return
    df = normalise_names(df)

    out = DATA / "live_matches.csv"
    df.to_csv(out, index=False)

    finished = df[df["status"] == "FINISHED"]
    upcoming = df[df["status"].isin(["SCHEDULED", "TIMED", "IN_PLAY", "PAUSED"])]

    print(f"→ Saved {out.name}: {len(df)} matches "
          f"({len(finished)} finished · {len(upcoming)} upcoming)")

    if len(finished):
        by_stage = finished.groupby("stage").size().to_dict()
        print(f"  Finished by stage: {by_stage}")
    if len(upcoming):
        nxt = upcoming.iloc[0]
        print(f"  Next kickoff: {nxt['utc_date']} — {nxt['home_team']} vs {nxt['away_team']}")


if __name__ == "__main__":
    main()
