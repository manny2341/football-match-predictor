"""
Pull all available Premier League season CSVs from football-data.co.uk.

The site publishes one CSV per season at:
  https://www.football-data.co.uk/mmz4281/{season}/E0.csv

Where {season} is a 4-digit code, e.g. 2324 = 2023/24, 2526 = 2025/26.
Each file contains 380 matches with full-time / half-time scores, shots,
corners, cards, referee and closing odds from ~10 bookmakers.

Copies from the parent project's data/ folder (E0_1415…E0_2324) are picked
up automatically; only newer seasons are downloaded.

Outputs data/E0_*.csv (idempotent — re-running just refreshes latest).
"""
from __future__ import annotations

from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
PARENT_DATA = ROOT.parent / "data"
DATA.mkdir(exist_ok=True)

# 12 seasons — as many as football-data.co.uk hosts back to.
SEASONS = ["1415", "1516", "1617", "1718", "1819", "1920",
           "2021", "2122", "2223", "2324", "2425", "2526"]
URL = "https://www.football-data.co.uk/mmz4281/{season}/E0.csv"


def _fetch(season: str) -> Path:
    out = DATA / f"E0_{season}.csv"
    parent_copy = PARENT_DATA / f"E0_{season}.csv"
    if out.exists():
        print(f"  ✓ {out.name} already present ({out.stat().st_size / 1024:.0f} KB)")
        return out
    if parent_copy.exists():
        out.write_bytes(parent_copy.read_bytes())
        print(f"  ← copied {out.name} from parent project data/")
        return out
    url = URL.format(season=season)
    print(f"  ↓ downloading {out.name} from football-data.co.uk…")
    r = requests.get(url, timeout=60)
    r.raise_for_status()
    if len(r.content) < 1024:
        print(f"    ! {out.name} looks empty; skipping (season may not have started).")
        return out
    out.write_bytes(r.content)
    print(f"    saved ({out.stat().st_size / 1024:.0f} KB)")
    return out


def main() -> None:
    print("=== Fetching Premier League seasons ===")
    saved = []
    for s in SEASONS:
        try:
            path = _fetch(s)
            if path.exists() and path.stat().st_size > 1024:
                saved.append(path)
        except Exception as e:
            print(f"  ! {s}: {e}")

    print(f"\n→ {len(saved)} seasons available under {DATA}")
    if saved:
        latest = pd.read_csv(saved[-1], encoding="latin-1")
        print(f"  latest = {saved[-1].name} · {len(latest)} matches · "
              f"through {pd.to_datetime(latest['Date'], dayfirst=True).max().date()}")
    print("\n→ Next: python -m epl.build_features")


if __name__ == "__main__":
    main()
