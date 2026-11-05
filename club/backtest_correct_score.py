"""
Leak-free calibration audit for the Diamond correct-score breakdown.

Same held-out slice and pre-match feature rows as backtest_aux_markets, but
with buckets fine enough for low-probability events: almost every scoreline
sits under 20%, so the aux audit's 20%-wide bands would put them all in one
bin and hide any miscalibration.

Two families are checked, each pooled across fixtures:
  - Correct score: every cell of the 0-5 x 0-5 grid plus "any other score".
  - Exact total goals: 0..5 and 6+.

A family is fit to sell when, in every bucket with at least MIN_N
predictions, the model is not overconfident by more than MAX_OVER relative
(actual >= pred * (1 - MAX_OVER)). For a long shot a relative gap is what
matters: a 10% score that lands 7% of the time has fair odds of 10.0 that
should have been 14.3.

    python -m club.backtest_correct_score            # all leagues, 2 seasons
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from club.leagues import LEAGUES, all_codes, league_data_dir
from club.predict import BREAKDOWN_MAX_GOALS, EXACT_GOALS_MAX, predict_from_row

ROOT = Path(__file__).resolve().parent
MIN_N = 300
MAX_OVER = 0.15

CS_BUCKETS = [(0, .02), (.02, .04), (.04, .06), (.06, .08), (.08, .10),
              (.10, .12), (.12, .15), (.15, .20), (.20, 1.01)]
EG_BUCKETS = [(0, .05), (.05, .10), (.10, .15), (.15, .20), (.20, .25),
              (.25, .30), (.30, .40), (.40, 1.01)]


def _league_rows(code: str, n_seasons: int) -> tuple[list, list]:
    parquet = league_data_dir(code, ROOT) / "processed.parquet"
    if not parquet.exists():
        return [], []
    df = pd.read_parquet(parquet)
    seasons = sorted(df["season"].astype(str).unique(), key=lambda s: (s[:4], len(s)))
    sub = df[df["season"].astype(str).isin(seasons[-n_seasons:])].sort_values("Date")
    cs, eg = [], []
    for r in sub.itertuples(index=False):
        try:
            pred = predict_from_row(pd.Series(r._asdict()), code, home=r.HomeTeam, away=r.AwayTeam)
        except Exception:
            continue
        sb = pred.get("score_breakdown")
        if not sb or pd.isna(r.FTHG) or pd.isna(r.FTAG):
            continue
        hg, ag = int(r.FTHG), int(r.FTAG)
        for i, row in enumerate(sb["grid"]):
            for j, p in enumerate(row):
                cs.append((p, hg == i and ag == j))
        cs.append((sb["other"], hg > BREAKDOWN_MAX_GOALS or ag > BREAKDOWN_MAX_GOALS))
        total = hg + ag
        for e in sb["exact_goals"]:
            hit = total > EXACT_GOALS_MAX if e["goals"].endswith("+") else total == int(e["goals"])
            eg.append((e["p"], hit))
    return cs, eg


def calibration(pairs: list, buckets: list) -> pd.DataFrame:
    p = np.array([x[0] for x in pairs], dtype=float)
    y = np.array([x[1] for x in pairs], dtype=float)
    rows = []
    for lo, hi in buckets:
        m = (p >= lo) & (p < hi)
        n = int(m.sum())
        if not n:
            continue
        pred, act = float(p[m].mean()), float(y[m].mean())
        rows.append({"bucket": f"{lo*100:.0f}-{min(hi, 1)*100:.0f}%", "n": n,
                     "pred": round(pred, 4), "actual": round(act, 4),
                     "ratio": round(act / pred, 3) if pred else None})
    return pd.DataFrame(rows)


def verdict(cal: pd.DataFrame) -> tuple[bool, list[str]]:
    bad = [
        f"{r.bucket}: predicted {r.pred:.1%}, landed {r.actual:.1%} (n={r.n})"
        for r in cal.itertuples()
        if r.n >= MIN_N and r.actual < r.pred * (1 - MAX_OVER)
    ]
    return (not bad, bad)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--leagues", default=None)
    ap.add_argument("--seasons", type=int, default=2)
    args = ap.parse_args()
    codes = args.leagues.split(",") if args.leagues else all_codes()
    cs_all, eg_all, fixtures = [], [], 0
    for code in codes:
        cs, eg = _league_rows(code, args.seasons)
        fixtures += len(eg) // (EXACT_GOALS_MAX + 2)
        cs_all += cs
        eg_all += eg
        print(f"{LEAGUES.get(code, {}).get('name', code)} ({code}): {len(eg) // (EXACT_GOALS_MAX + 2)} fixtures", flush=True)
    print(f"\nFixtures scored: {fixtures:,}\n")
    for name, pairs, buckets in (("Correct score", cs_all, CS_BUCKETS),
                                 ("Exact total goals", eg_all, EG_BUCKETS)):
        cal = calibration(pairs, buckets)
        ok, bad = verdict(cal)
        print(f"### {name}  ({len(pairs):,} predictions)")
        print(cal.to_string(index=False))
        print("VERDICT:", "fit to sell" if ok else "WITHHOLD", *(["\n  " + b for b in bad] if bad else []), "\n")


if __name__ == "__main__":
    main()
