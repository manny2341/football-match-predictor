"""
Seed live_matches.csv from the historical results.csv (2026 WC entries).

Use this when you don't have a football-data.org API key. Produces the
same CSV format that live_results.py would; live_bracket.py / simulate.py
consume it identically.

Stage inference for a 48-team WC:
  matches  1– 72  → GROUP
  matches 73– 88  → R32
  matches 89– 96  → R16
  matches 97–100  → QF
  matches 101–102 → SF
  match    103    → 3RD
  match    104    → F
"""
from __future__ import annotations

from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
HIST = DATA / "results.csv"
OUT = DATA / "live_matches.csv"

STAGE_SPANS = [
    (72, "GROUP"),
    (88, "R32"),
    (96, "R16"),
    (100, "QF"),
    (102, "SF"),
    (103, "3RD"),
    (104, "F"),
]


def infer_stage(idx: int) -> str:
    for upto, label in STAGE_SPANS:
        if idx <= upto:
            return label
    return "F"


def main() -> None:
    if not HIST.exists():
        raise FileNotFoundError("Run: python -m worldcup.scrape_data")

    df = pd.read_csv(HIST, parse_dates=["date"])
    wc = df[(df["date"] >= "2026-06-01") & (df["tournament"] == "FIFA World Cup")].copy()
    wc = wc.sort_values("date").reset_index(drop=True)
    print(f"→ Found {len(wc)} FIFA World Cup 2026 matches in results.csv")

    finished_mask = wc["home_score"].notna() & wc["away_score"].notna()
    wc["status"] = finished_mask.map({True: "FINISHED", False: "SCHEDULED"})
    wc["stage"] = [infer_stage(i + 1) for i in range(len(wc))]
    wc["utc_date"] = wc["date"]
    wc["matchday"] = None

    def _winner(r: pd.Series) -> str | None:
        if r["status"] != "FINISHED":
            return None
        if r["home_score"] > r["away_score"]:
            return "HOME_TEAM"
        if r["home_score"] < r["away_score"]:
            return "AWAY_TEAM"
        return "DRAW"

    wc["winner"] = wc.apply(_winner, axis=1)

    out = wc[[
        "utc_date", "status", "stage",
        "home_team", "away_team",
        "home_score", "away_score", "winner", "matchday",
    ]]
    out.to_csv(OUT, index=False)

    finished = int(finished_mask.sum())
    upcoming = int((~finished_mask).sum())
    by_stage = out.groupby("stage").size().to_dict()
    print(f"→ Saved {OUT.name}: {len(out)} matches "
          f"({finished} finished · {upcoming} upcoming)")
    print(f"  Stage breakdown: {by_stage}")
    if upcoming:
        nxt = out[out["status"] != "FINISHED"].iloc[0]
        print(f"  Next kickoff: {nxt['utc_date']} — {nxt['home_team']} vs {nxt['away_team']} "
              f"({nxt['stage']})")


if __name__ == "__main__":
    main()
