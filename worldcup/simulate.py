"""
Monte Carlo tournament simulator for the FIFA World Cup 2026.

Two modes:
  - Static:  hard-coded KNOCKOUT_BRACKET (pre-tournament sims).
  - Live:    read live_bracket.live_state() → skip finished matches,
             simulate only remaining pairings with live-updated Elo.

For each mode: N tournaments, aggregate P(reach stage X) per team.
Match sim uses Poisson(λ_home), Poisson(λ_away); ties in knockouts
resolved by classifier's P(H) / [P(H)+P(A)] share.
"""
from __future__ import annotations

import random
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import poisson

from worldcup.predict import load_artifacts, predict_match

ROOT = Path(__file__).resolve().parent

STAGES_STATIC = ["R32", "R16", "QF", "SF", "F", "W"]
STAGES_LIVE = ["R16", "QF", "SF", "F", "W"]

# Illustrative R32 seeding (replace with actual FIFA draw when published).
# 16 pairs → winner advances to R16.
KNOCKOUT_BRACKET: list[tuple[str, str]] = [
    ("Argentina", "Nigeria"),
    ("France", "Senegal"),
    ("Spain", "Japan"),
    ("Germany", "Mexico"),
    ("Brazil", "Ecuador"),
    ("England", "United States"),
    ("Portugal", "Morocco"),
    ("Netherlands", "South Korea"),
    ("Italy", "Australia"),
    ("Belgium", "Canada"),
    ("Croatia", "Uruguay"),
    ("Denmark", "Iran"),
    ("Switzerland", "Ghana"),
    ("Colombia", "Serbia"),
    ("Poland", "Egypt"),
    ("Uruguay", "Ivory Coast"),
]


def simulate_match(home: str, away: str, rng: random.Random) -> str:
    """Return the winning team name. Neutral venue assumed."""
    p = predict_match(home, away, neutral=True)
    gh = poisson.rvs(max(p["lambda_home"], 0.05), random_state=rng.randint(0, 2**31 - 1))
    ga = poisson.rvs(max(p["lambda_away"], 0.05), random_state=rng.randint(0, 2**31 - 1))
    if gh > ga:
        return home
    if ga > gh:
        return away
    # Extra time / shootout: resolve by classifier win-share (excluding draw).
    p_h_only = p["p_home"] / (p["p_home"] + p["p_away"] + 1e-9)
    return home if rng.random() < p_h_only else away


def simulate_tournament(
    bracket: list[tuple[str, str]],
    stages: list[str],
    rng: random.Random,
    locked_winners: dict[tuple[str, str], str] | None = None,
) -> dict[str, str]:
    """
    Return dict {team: furthest_stage_reached}. `stages` = per-round labels.
    `locked_winners` overrides the model for entry-stage pairings that have
    already been played in real life (used by run_live).
    """
    locked = locked_winners or {}
    entry_stage = stages[0]
    stages_reached: dict[str, str] = {}
    for h, a in bracket:
        stages_reached[h] = entry_stage
        stages_reached[a] = entry_stage

    current = list(bracket)
    for stage_idx, stage in enumerate(stages[1:], start=1):
        winners = []
        for h, a in current:
            if stage_idx == 1 and (h, a) in locked:
                w = locked[(h, a)]
            else:
                w = simulate_match(h, a, rng)
            stages_reached[w] = stage
            winners.append(w)
        if len(winners) == 1:
            break
        current = list(zip(winners[::2], winners[1::2]))
    return stages_reached


def _aggregate(counts: dict[str, Counter], stages: list[str], n_sims: int) -> pd.DataFrame:
    rows = []
    for team, ctr in counts.items():
        row = {"team": team}
        cum = 0
        for stage in reversed(stages):
            cum += ctr[stage]
            row[f"P_{stage}"] = cum / n_sims
        rows.append(row)
    return pd.DataFrame(rows).sort_values("P_W", ascending=False).reset_index(drop=True)


def _stages_from_entry(entry: str) -> list[str]:
    """Get the label sequence starting at `entry` (e.g. 'R16' → [R16, QF, SF, F, W])."""
    if entry in STAGES_STATIC:
        return STAGES_STATIC[STAGES_STATIC.index(entry):]
    raise ValueError(f"Unknown entry stage: {entry}")


def run(n_sims: int = 10_000, seed: int = 42) -> pd.DataFrame:
    load_artifacts()
    rng = random.Random(seed)
    stages = STAGES_STATIC

    counts: dict[str, Counter] = defaultdict(Counter)
    print(f"→ Running {n_sims:,} STATIC tournament sims…")
    for i in range(n_sims):
        result = simulate_tournament(KNOCKOUT_BRACKET, stages, rng)
        for team, stage in result.items():
            counts[team][stage] += 1
        if (i + 1) % max(1, n_sims // 10) == 0:
            print(f"  {i + 1:,}/{n_sims:,}")

    return _aggregate(counts, stages, n_sims)


def run_live(n_sims: int = 10_000, seed: int = 42) -> pd.DataFrame:
    """Simulate ONLY the remaining knockout rounds, using live results."""
    from worldcup.live_bracket import live_state

    artifacts = load_artifacts()
    state = live_state(artifacts["elo_latest"])

    if not state["next_stage"] or not state["pairings"]:
        print("→ Nothing to simulate (tournament complete or no scheduled matches).")
        return pd.DataFrame()

    # Patch cached Elo with live-updated ratings for the sim.
    artifacts["elo_latest"].update(state["elo_updates"])

    stages = _stages_from_entry(state["next_stage"])
    rng = random.Random(seed)
    counts: dict[str, Counter] = defaultdict(Counter)

    n_locked = len(state.get("locked_winners", {}))
    print(f"→ Live sim: {n_sims:,} runs from {state['next_stage']} onward "
          f"({len(state['pairings'])} pairings, {n_locked} already-played locked in, "
          f"{len(state['alive'])} teams still involved).")
    for i in range(n_sims):
        result = simulate_tournament(
            state["pairings"], stages, rng, locked_winners=state.get("locked_winners"),
        )
        for team, stage in result.items():
            counts[team][stage] += 1
        if (i + 1) % max(1, n_sims // 10) == 0:
            print(f"  {i + 1:,}/{n_sims:,}")

    return _aggregate(counts, stages, n_sims)


def main() -> None:
    import sys
    mode = sys.argv[1] if len(sys.argv) > 1 else "static"
    if mode == "live":
        df = run_live(n_sims=10_000)
        out = ROOT / "data" / "tournament_probs_live.csv"
    else:
        df = run(n_sims=10_000)
        out = ROOT / "data" / "tournament_probs.csv"

    if df.empty:
        return
    df.to_csv(out, index=False)
    print(f"\n→ Saved {out.name}")
    print("\n=== Top 10 title contenders ===")
    cols = ["team", "P_W", "P_F", "P_SF"] + (["P_QF"] if "P_QF" in df.columns else [])
    print(df[cols].head(10).to_string(index=False))


if __name__ == "__main__":
    main()
