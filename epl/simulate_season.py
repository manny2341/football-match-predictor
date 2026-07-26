"""
Monte Carlo league-table simulator for the Premier League.

Given a fixture list of REMAINING matches (home vs away, no scores yet):
  - Simulate each match: goals from Poisson(λ_home), Poisson(λ_away).
  - Award 3 / 1 / 0 points, accumulate to a league table.
  - After all remaining matches, snapshot the ranking.
  - Aggregate over N sims: P(title), P(top 4), P(top 6), P(relegation).

Consumes a fixtures CSV with columns: HomeTeam,AwayTeam (already-played
matches optional, with FTHG,FTAG,FTR). If no CSV is provided, generates
a synthetic full round-robin from cached teams.
"""
from __future__ import annotations

import random
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import poisson

from epl.predict import load_artifacts, predict_match

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"

TITLE_THRESHOLD = 1
UCL_THRESHOLD = 4
UEL_THRESHOLD = 6
RELEG_START = 18


def build_lambda_cache(fixtures: list[tuple[str, str]]) -> dict[tuple[str, str], tuple[float, float]]:
    """
    Pre-compute (λ_h, λ_a) once for every unique fixture — the ensemble is
    the bottleneck; without this the sim runs O(N_sims × N_fixtures) predict
    calls (~2M for a full season × 5K sims).
    """
    cache: dict[tuple[str, str], tuple[float, float]] = {}
    print(f"→ Caching λ for {len(fixtures)} unique fixtures…")
    for h, a in fixtures:
        if (h, a) in cache:
            continue
        p = predict_match(h, a)
        cache[(h, a)] = (max(p["lambda_home"], 0.05), max(p["lambda_away"], 0.05))
    return cache


def simulate_match(
    home: str, away: str, rng: random.Random,
    lam_cache: dict[tuple[str, str], tuple[float, float]] | None = None,
) -> tuple[int, int]:
    if lam_cache is not None and (home, away) in lam_cache:
        lh, la = lam_cache[(home, away)]
    else:
        p = predict_match(home, away)
        lh, la = max(p["lambda_home"], 0.05), max(p["lambda_away"], 0.05)
    gh = poisson.rvs(lh, random_state=rng.randint(0, 2**31 - 1))
    ga = poisson.rvs(la, random_state=rng.randint(0, 2**31 - 1))
    return int(gh), int(ga)


def points_for(gh: int, ga: int) -> tuple[int, int]:
    if gh > ga:
        return 3, 0
    if gh < ga:
        return 0, 3
    return 1, 1


def simulate_season(
    starting_points: dict[str, int],
    starting_gd: dict[str, int],
    fixtures: list[tuple[str, str]],
    rng: random.Random,
    lam_cache: dict[tuple[str, str], tuple[float, float]] | None = None,
) -> list[tuple[str, int, int]]:
    """Play all remaining fixtures; return [(team, points, gd), ...] sorted."""
    pts = dict(starting_points)
    gd = dict(starting_gd)
    for h, a in fixtures:
        gh, ga = simulate_match(h, a, rng, lam_cache=lam_cache)
        ph, pa = points_for(gh, ga)
        pts[h] = pts.get(h, 0) + ph
        pts[a] = pts.get(a, 0) + pa
        gd[h] = gd.get(h, 0) + (gh - ga)
        gd[a] = gd.get(a, 0) + (ga - gh)
    table = [(t, pts[t], gd[t]) for t in pts]
    # Sort: points desc, goal diff desc, alphabetical tiebreak
    table.sort(key=lambda x: (-x[1], -x[2], x[0]))
    return table


def parse_played(fixtures_df: pd.DataFrame) -> tuple[dict[str, int], dict[str, int], list[tuple[str, str]]]:
    """Extract starting points & GD from played matches, return remaining fixtures."""
    pts: dict[str, int] = defaultdict(int)
    gd: dict[str, int] = defaultdict(int)
    remaining: list[tuple[str, str]] = []
    for row in fixtures_df.itertuples(index=False):
        h, a = row.HomeTeam, row.AwayTeam
        if pd.isna(getattr(row, "FTHG", np.nan)):
            remaining.append((h, a))
            continue
        gh, ga = int(row.FTHG), int(row.FTAG)
        ph, pa = points_for(gh, ga)
        pts[h] += ph; pts[a] += pa
        gd[h] += (gh - ga); gd[a] += (ga - gh)
    # Make sure every team is in the dicts (may have 0 played)
    for h, a in remaining:
        pts.setdefault(h, 0); pts.setdefault(a, 0)
        gd.setdefault(h, 0); gd.setdefault(a, 0)
    return dict(pts), dict(gd), remaining


def run(fixtures_df: pd.DataFrame, n_sims: int = 5_000, seed: int = 42) -> pd.DataFrame:
    load_artifacts()
    rng = random.Random(seed)
    starting_pts, starting_gd, remaining = parse_played(fixtures_df)
    print(f"→ {len(starting_pts)} teams · {sum(starting_pts.values())} points already awarded "
          f"· {len(remaining)} matches to simulate per sim")

    lam_cache = build_lambda_cache(remaining)

    counters: dict[str, dict[str, int]] = defaultdict(lambda: {
        "title": 0, "top4": 0, "top6": 0, "releg": 0,
        "sum_pts": 0, "sum_pos": 0, "sum_pos_sq": 0,
    })

    for i in range(n_sims):
        table = simulate_season(starting_pts, starting_gd, remaining, rng, lam_cache=lam_cache)
        for pos, (team, pts, gd) in enumerate(table, start=1):
            c = counters[team]
            if pos <= TITLE_THRESHOLD:
                c["title"] += 1
            if pos <= UCL_THRESHOLD:
                c["top4"] += 1
            if pos <= UEL_THRESHOLD:
                c["top6"] += 1
            if pos >= RELEG_START:
                c["releg"] += 1
            c["sum_pts"] += pts
            c["sum_pos"] += pos
            c["sum_pos_sq"] += pos * pos
        if (i + 1) % max(1, n_sims // 10) == 0:
            print(f"  {i + 1:,}/{n_sims:,}")

    rows = []
    for team, c in counters.items():
        avg_pos = c["sum_pos"] / n_sims
        var_pos = c["sum_pos_sq"] / n_sims - avg_pos ** 2
        rows.append({
            "team": team,
            "P_title": c["title"] / n_sims,
            "P_top4": c["top4"] / n_sims,
            "P_top6": c["top6"] / n_sims,
            "P_relegation": c["releg"] / n_sims,
            "avg_points": c["sum_pts"] / n_sims,
            "avg_position": avg_pos,
            "sd_position": float(np.sqrt(max(var_pos, 0))),
        })
    df = pd.DataFrame(rows).sort_values("avg_points", ascending=False).reset_index(drop=True)
    return df


def _synth_round_robin(teams: list[str]) -> pd.DataFrame:
    """Build a full 380-match (2 legs) fixture list — used when no fixture CSV yet."""
    rows = []
    for h in teams:
        for a in teams:
            if h == a:
                continue
            rows.append({"HomeTeam": h, "AwayTeam": a})
    return pd.DataFrame(rows)


def main() -> None:
    fixtures_path = DATA / "fixtures.csv"
    if fixtures_path.exists():
        print(f"→ Loading fixtures from {fixtures_path.name}")
        df = pd.read_csv(fixtures_path)
    else:
        a = load_artifacts()
        # Use the 20 teams that appeared in the most recent season's data.
        latest = pd.read_parquet(ROOT / "data" / "processed.parquet")
        recent_season = sorted(latest["season"].unique())[-1]
        teams = sorted(set(
            latest[latest["season"] == recent_season]["HomeTeam"].unique().tolist()
            + latest[latest["season"] == recent_season]["AwayTeam"].unique().tolist()
        ))
        print(f"→ No fixtures.csv — simulating a fresh 38-match season for "
              f"{len(teams)} teams from {recent_season}")
        df = _synth_round_robin(teams)

    out_df = run(df, n_sims=5000)
    out = DATA / "season_probs.csv"
    out_df.to_csv(out, index=False)
    print(f"\n→ Saved {out.name}")
    print("\n=== Predicted final table (top 20) ===")
    disp = out_df.head(20).copy()
    disp["P_title"] = (disp["P_title"] * 100).round(1)
    disp["P_top4"] = (disp["P_top4"] * 100).round(1)
    disp["P_top6"] = (disp["P_top6"] * 100).round(1)
    disp["P_relegation"] = (disp["P_relegation"] * 100).round(1)
    disp["avg_points"] = disp["avg_points"].round(1)
    print(disp[["team", "avg_points", "P_title", "P_top4", "P_top6", "P_relegation"]]
          .to_string(index=False))


if __name__ == "__main__":
    main()
