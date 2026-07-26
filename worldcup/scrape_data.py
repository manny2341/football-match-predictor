"""
Pull international match history and FIFA rankings for World Cup modelling.

Sources:
  1. Kaggle "International Football Results 1872-2024" (mirrored raw on GitHub)
     — 45k+ international matches with tournament tags & neutral-venue flag.
  2. FIFA world rankings CSV (Kaggle mirror) — monthly team points.

Outputs (under worldcup/data/):
  results.csv       — all international matches
  rankings.csv      — FIFA rankings history
  wc2026_teams.csv  — 48 qualified teams for the 2026 World Cup

Run once before build_features.py. Idempotent — re-running refreshes.
"""
from __future__ import annotations

from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)

RESULTS_URL = (
    "https://raw.githubusercontent.com/martj42/international_results/master/results.csv"
)
SHOOTOUTS_URL = (
    "https://raw.githubusercontent.com/martj42/international_results/master/shootouts.csv"
)
RANKINGS_URL = (
    "https://raw.githubusercontent.com/cnc8/fifa-world-rankings/main/fifa_ranking-2024-04-04.csv"
)


def _download(url: str, out: Path) -> Path:
    print(f"→ Downloading {url.split('/')[-1]}…")
    r = requests.get(url, timeout=60)
    r.raise_for_status()
    out.write_bytes(r.content)
    print(f"  saved {out.name} ({out.stat().st_size / 1024:.1f} KB)")
    return out


def fetch_results() -> pd.DataFrame:
    path = _download(RESULTS_URL, DATA / "results.csv")
    df = pd.read_csv(path)
    df["date"] = pd.to_datetime(df["date"], errors="coerce")
    df = df.dropna(subset=["date", "home_team", "away_team", "home_score", "away_score"])
    df = df.sort_values("date").reset_index(drop=True)
    print(f"  {len(df):,} matches  ·  {df['date'].min().date()} → {df['date'].max().date()}")
    return df


def fetch_shootouts() -> pd.DataFrame:
    path = _download(SHOOTOUTS_URL, DATA / "shootouts.csv")
    return pd.read_csv(path)


def fetch_rankings() -> pd.DataFrame:
    try:
        path = _download(RANKINGS_URL, DATA / "rankings.csv")
        df = pd.read_csv(path)
        print(f"  {len(df):,} ranking rows across {df['country_full'].nunique()} teams")
        return df
    except Exception as e:
        print(f"  ! Rankings download failed ({e}); continuing without.")
        return pd.DataFrame()


WC2026_TEAMS = [
    # UEFA (16)
    "England", "France", "Spain", "Germany", "Portugal", "Netherlands", "Italy",
    "Belgium", "Croatia", "Denmark", "Switzerland", "Austria", "Poland", "Turkey",
    "Ukraine", "Serbia",
    # CONMEBOL (6)
    "Argentina", "Brazil", "Uruguay", "Colombia", "Ecuador", "Paraguay",
    # CONCACAF (6 — includes 3 hosts)
    "United States", "Canada", "Mexico", "Costa Rica", "Panama", "Jamaica",
    # CAF (9)
    "Morocco", "Senegal", "Egypt", "Nigeria", "Algeria", "Tunisia",
    "Ivory Coast", "Cameroon", "Ghana",
    # AFC (8)
    "Japan", "South Korea", "Iran", "Australia", "Saudi Arabia", "Qatar", "Iraq", "Uzbekistan",
    # OFC (1)
    "New Zealand",
    # Inter-confederation playoff winners (2)
    "Bolivia", "DR Congo",
]


def save_wc_teams() -> None:
    out = DATA / "wc2026_teams.csv"
    pd.DataFrame({"team": WC2026_TEAMS}).to_csv(out, index=False)
    print(f"→ Saved {len(WC2026_TEAMS)} qualified teams → {out.name}")


def main() -> None:
    print("=== Fetching international football data ===")
    fetch_results()
    fetch_shootouts()
    fetch_rankings()
    save_wc_teams()
    print("\n→ Done. Next: python -m worldcup.build_features")


if __name__ == "__main__":
    main()
