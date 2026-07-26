"""
Build the CURRENT tournament state from live_matches.csv.

Reads the fetched fixtures, figures out:
  - Which stage we're in (based on finished matches).
  - Which teams are still alive.
  - The pairings for the NEXT unplayed round (from scheduled matches).
  - A rolling Elo update using the real 2026 results.

Exports:
  live_state()  → dict consumed by simulate.py:
      {
        "next_stage":   "QF",
        "pairings":     [("Argentina", "Brazil"), ...],
        "finished":     [ ...list of dicts... ],
        "elo_updates":  {"Argentina": 1932.4, ...},
      }
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
LIVE_CSV = ROOT / "data" / "live_matches.csv"

STAGE_ORDER = ["GROUP", "R32", "R16", "QF", "SF", "F"]
K_WC = 60
HA_NEUTRAL = 0


def _load() -> pd.DataFrame:
    if not LIVE_CSV.exists():
        raise FileNotFoundError(
            f"{LIVE_CSV.name} not found. Run: python -m worldcup.live_results"
        )
    df = pd.read_csv(LIVE_CSV, parse_dates=["utc_date"])
    return df


def _apply_elo_updates(finished: pd.DataFrame, elo_start: dict[str, float]) -> dict[str, float]:
    elo = dict(elo_start)
    for row in finished.sort_values("utc_date").itertuples(index=False):
        h, a = row.home_team, row.away_team
        if h not in elo or a not in elo:
            continue
        Rh, Ra = elo[h], elo[a]
        Eh = 1 / (1 + 10 ** ((Ra - Rh - HA_NEUTRAL) / 400))
        Sh = 1.0 if row.home_score > row.away_score else (
            0.0 if row.home_score < row.away_score else 0.5
        )
        margin = abs(row.home_score - row.away_score)
        k_adj = K_WC * (1 + np.log1p(margin) / 3)
        elo[h] = Rh + k_adj * (Sh - Eh)
        elo[a] = Ra + k_adj * ((1 - Sh) - (1 - Eh))
    return elo


def _next_unplayed_stage(df: pd.DataFrame) -> str | None:
    """Earliest knockout stage that still has SCHEDULED / TIMED matches."""
    for stage in STAGE_ORDER[1:]:  # skip GROUP
        pending = df[(df["stage"] == stage) & (df["status"] != "FINISHED")]
        if not pending.empty:
            return stage
    return None


def _pairings_for(df: pd.DataFrame, stage: str) -> list[tuple[str, str]]:
    """ALL pairings for a stage (played + scheduled), chronological."""
    sub = df[df["stage"] == stage].sort_values("utc_date")
    return [(r.home_team, r.away_team) for r in sub.itertuples(index=False)
            if isinstance(r.home_team, str) and isinstance(r.away_team, str)]


def _locked_winners(df: pd.DataFrame, stage: str) -> dict[tuple[str, str], str]:
    """Finished matches at `stage` → {(home, away): winner}."""
    sub = df[(df["stage"] == stage) & (df["status"] == "FINISHED")]
    winners = {}
    for r in sub.itertuples(index=False):
        w = r.home_team if r.home_score > r.away_score else r.away_team
        winners[(r.home_team, r.away_team)] = w
    return winners


def live_state(elo_start: dict[str, float]) -> dict:
    df = _load()
    finished = df[df["status"] == "FINISHED"].copy()
    elo_updated = _apply_elo_updates(finished, elo_start)

    next_stage = _next_unplayed_stage(df)
    pairings = _pairings_for(df, next_stage) if next_stage else []
    locked = _locked_winners(df, next_stage) if next_stage else {}

    alive: set[str] = set()
    if next_stage:
        for h, a in pairings:
            alive.update([h, a])
    else:
        last_finished_stage = finished["stage"].iloc[-1] if len(finished) else None
        if last_finished_stage:
            last = finished[finished["stage"] == last_finished_stage]
            for row in last.itertuples(index=False):
                w = row.home_team if row.home_score > row.away_score else row.away_team
                alive.add(w)

    return {
        "next_stage": next_stage,
        "pairings": pairings,
        "locked_winners": locked,
        "alive": sorted(alive),
        "finished": finished.to_dict("records"),
        "elo_updates": elo_updated,
        "n_finished": int(len(finished)),
        "n_scheduled": int((df["status"] != "FINISHED").sum()),
    }


def main() -> None:
    from worldcup.predict import load_artifacts
    a = load_artifacts()
    state = live_state(a["elo_latest"])

    print(f"=== 2026 World Cup — live state ===")
    print(f"  Finished matches : {state['n_finished']}")
    print(f"  Upcoming matches : {state['n_scheduled']}")
    print(f"  Next stage       : {state['next_stage'] or 'tournament over'}")
    if state["pairings"]:
        print(f"  Next round pairings ({len(state['pairings'])}):")
        for h, a in state["pairings"]:
            print(f"    • {h}  vs  {a}")
    print(f"  Teams still alive: {len(state['alive'])}")


if __name__ == "__main__":
    main()
