"""
Monte Carlo league-table simulator, parameterised by league code.

  python -m club.simulate_season --league SP1
  python -m club.simulate_season                # all leagues

Fixtures priority:
  1. data/{CODE}/fixtures.csv  (real fixtures if we've grabbed them)
  2. Synthetic full round-robin from the most-recent season's teams

Handles league-size differences (Bundesliga 18 vs the other 20).
"""
from __future__ import annotations

import argparse
import random
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import poisson

from club.leagues import all_codes, league_data_dir, league_info
from club.predict import load_artifacts, predict_match

ROOT = Path(__file__).resolve().parent

TITLE_TOP = 1
UCL_TOP = 4
UEL_TOP = 6


def build_lambda_cache(fixtures: list[tuple[str, str]], league: str):
    cache: dict[tuple[str, str], tuple[float, float]] = {}
    for h, a in fixtures:
        if (h, a) in cache:
            continue
        p = predict_match(h, a, league=league)
        cache[(h, a)] = (max(p["lambda_home"], 0.05), max(p["lambda_away"], 0.05))
    return cache


def points_for(gh: int, ga: int) -> tuple[int, int]:
    if gh > ga: return 3, 0
    if gh < ga: return 0, 3
    return 1, 1


def parse_played(fixtures_df: pd.DataFrame):
    pts: dict[str, int] = defaultdict(int)
    gd: dict[str, int] = defaultdict(int)
    remaining: list[tuple[str, str]] = []
    for row in fixtures_df.itertuples(index=False):
        h, a = row.HomeTeam, row.AwayTeam
        if pd.isna(getattr(row, "FTHG", np.nan)):
            remaining.append((h, a)); continue
        gh, ga = int(row.FTHG), int(row.FTAG)
        ph, pa = points_for(gh, ga)
        pts[h] += ph; pts[a] += pa
        gd[h] += (gh - ga); gd[a] += (ga - gh)
    for h, a in remaining:
        pts.setdefault(h, 0); pts.setdefault(a, 0)
        gd.setdefault(h, 0); gd.setdefault(a, 0)
    return dict(pts), dict(gd), remaining


def _simulate_one(starting_pts, starting_gd, fixtures, rng, lam_cache):
    pts = dict(starting_pts); gd = dict(starting_gd)
    for h, a in fixtures:
        lh, la = lam_cache[(h, a)]
        gh = poisson.rvs(lh, random_state=rng.randint(0, 2**31 - 1))
        ga = poisson.rvs(la, random_state=rng.randint(0, 2**31 - 1))
        ph, pa = points_for(int(gh), int(ga))
        pts[h] = pts.get(h, 0) + ph; pts[a] = pts.get(a, 0) + pa
        gd[h] = gd.get(h, 0) + (int(gh) - int(ga))
        gd[a] = gd.get(a, 0) + (int(ga) - int(gh))
    table = [(t, pts[t], gd[t]) for t in pts]
    table.sort(key=lambda x: (-x[1], -x[2], x[0]))
    return table


def _synth_round_robin(teams: list[str]) -> pd.DataFrame:
    rows = [{"HomeTeam": h, "AwayTeam": a} for h in teams for a in teams if h != a]
    return pd.DataFrame(rows)


def run(fixtures_df: pd.DataFrame, league: str, n_sims: int = 5000, seed: int = 42) -> pd.DataFrame:
    load_artifacts(league)
    rng = random.Random(seed)
    info = league_info(league)
    starting_pts, starting_gd, remaining = parse_played(fixtures_df)
    n_teams = len(starting_pts)
    releg_start = n_teams - 2   # bottom 3 for 20-team leagues, bottom 2 for 18
    if n_teams == 18:
        releg_start = n_teams - 1  # Bundesliga: 16-17 direct, 18 playoff → count bottom 3

    print(f"→ {info['flag']} {info['name']}: {n_teams} teams · "
          f"{len(remaining)} matches to simulate per sim (n_sims={n_sims})")

    lam_cache = build_lambda_cache(remaining, league)

    counters: dict[str, dict[str, int]] = defaultdict(lambda: {
        "title": 0, "top4": 0, "top6": 0, "releg": 0,
        "sum_pts": 0, "sum_pos": 0, "sum_pos_sq": 0,
    })
    for i in range(n_sims):
        table = _simulate_one(starting_pts, starting_gd, remaining, rng, lam_cache)
        for pos, (team, pts, gd) in enumerate(table, start=1):
            c = counters[team]
            if pos <= TITLE_TOP: c["title"] += 1
            if pos <= UCL_TOP: c["top4"] += 1
            if pos <= UEL_TOP: c["top6"] += 1
            if pos >= releg_start: c["releg"] += 1
            c["sum_pts"] += pts
            c["sum_pos"] += pos
            c["sum_pos_sq"] += pos * pos
        if (i + 1) % max(1, n_sims // 10) == 0:
            print(f"    {i + 1:,}/{n_sims:,}")

    rows = []
    for team, c in counters.items():
        avg_pos = c["sum_pos"] / n_sims
        var = c["sum_pos_sq"] / n_sims - avg_pos ** 2
        rows.append({
            "team": team,
            "P_title": c["title"] / n_sims,
            "P_top4": c["top4"] / n_sims,
            "P_top6": c["top6"] / n_sims,
            "P_relegation": c["releg"] / n_sims,
            "avg_points": c["sum_pts"] / n_sims,
            "avg_position": avg_pos,
            "sd_position": float(np.sqrt(max(var, 0))),
        })
    return pd.DataFrame(rows).sort_values("avg_points", ascending=False).reset_index(drop=True)


def simulate_league(code: str, n_sims: int = 5000) -> None:
    info = league_info(code)
    data_dir = league_data_dir(code, ROOT)
    fixtures_path = data_dir / "fixtures.csv"
    processed = data_dir / "processed.parquet"

    if fixtures_path.exists():
        df = pd.read_csv(fixtures_path)
        print(f"→ Using {fixtures_path.relative_to(ROOT)}")
    else:
        if not processed.exists():
            print(f"  ! {info['name']}: no fixtures.csv and no processed.parquet")
            return
        latest = pd.read_parquet(processed)
        recent = sorted(latest["season"].unique())[-1]
        teams = sorted(set(
            latest[latest["season"] == recent]["HomeTeam"].tolist()
            + latest[latest["season"] == recent]["AwayTeam"].tolist()
        ))
        df = _synth_round_robin(teams)
        print(f"→ No fixtures.csv — synthetic round-robin from {len(teams)} teams "
              f"({recent})")

    out_df = run(df, code, n_sims=n_sims)
    out = data_dir / "season_probs.csv"
    out_df.to_csv(out, index=False)
    print(f"→ Saved {out.relative_to(ROOT)}")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--league", default=None)
    p.add_argument("--sims", type=int, default=5000)
    args = p.parse_args()
    codes = [args.league] if args.league else all_codes()
    for c in codes:
        try:
            simulate_league(c, n_sims=args.sims)
        except Exception as e:
            print(f"  ! {c}: {e}")


if __name__ == "__main__":
    main()
