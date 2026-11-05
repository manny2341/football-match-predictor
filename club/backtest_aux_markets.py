"""
Leak-free audit for every market surfaced by the prediction engine.

Runs the last 2 held-out seasons of each league through the stored pre-match
feature rows and compares the emitted probabilities to the historical actuals
in processed.parquet (FTR, FTHG/FTAG, HTHG/HTAG, HC/AC, HY/AY). It must never
use the latest team snapshot for a past fixture.

For each market we report:
  - N     : matches scored
  - Brier : mean squared error between predicted prob and 0/1 outcome
  - Bucket calibration: pred prob vs actual rate in each of five 20%-wide bins

Interpretation:
  - Brier of 0.25 = uninformative (always predicting 50%)
  - Brier of 0.20 = decent (near bookmaker baseline for 1X2)
  - A market is well-calibrated if `mean pred` in a bucket ≈ `hit rate`
    e.g. predictions of 60-70% should hit ~65% of the time
"""
from __future__ import annotations

import argparse
from pathlib import Path
from typing import Callable

import numpy as np
import pandas as pd

from club.leagues import LEAGUES, all_codes, league_data_dir
from club.predict import predict_from_row

ROOT = Path(__file__).resolve().parent


# ---------------------------------------------------------------------------
# Market definitions
# ---------------------------------------------------------------------------
# Each entry:
#   prob_fn(pred_dict) -> float | None  — extract the market prob (None = market not offered for this fixture)
#   outcome_fn(row)    -> bool | None   — resolve the actual outcome (None = market unscored, e.g. DNB with a draw)
Prob = Callable[[dict], "float | None"]
Outcome = Callable[[pd.Series], "bool | None"]


def _safe_get(d: dict, k: str) -> "float | None":
    v = d.get(k)
    return None if v is None else float(v)


def _nz(v):
    """Return None if the value is missing / NaN so the market skips scoring."""
    if v is None:
        return None
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        return None
    return v


def _ht_h(r):
    a, b = _nz(r.get("HTHG")), _nz(r.get("HTAG"))
    return None if a is None or b is None else a > b


def _ht_d(r):
    a, b = _nz(r.get("HTHG")), _nz(r.get("HTAG"))
    return None if a is None or b is None else a == b


def _ht_a(r):
    a, b = _nz(r.get("HTHG")), _nz(r.get("HTAG"))
    return None if a is None or b is None else a < b


def _corners_over(line):
    def _f(r):
        h, a = _nz(r.get("HC")), _nz(r.get("AC"))
        if h is None or a is None:
            return None
        return (h + a) > line
    return _f


def _cards_over(line):
    def _f(r):
        h, a = _nz(r.get("HY")), _nz(r.get("AY"))
        if h is None or a is None:
            return None
        return (h + a) > line
    return _f


MARKETS: dict[str, tuple[Prob, Outcome, str]] = {
    # market label                (prob_fn, outcome_fn, family for grouping)
    "1X2 Home":       (lambda p: p["p_home"],   lambda r: r["FTR"] == "H", "1X2"),
    "1X2 Draw":       (lambda p: p["p_draw"],   lambda r: r["FTR"] == "D", "1X2"),
    "1X2 Away":       (lambda p: p["p_away"],   lambda r: r["FTR"] == "A", "1X2"),
    "DNB Home":       (lambda p: _safe_get(p, "dnb_home"),
                       lambda r: None if r["FTR"] == "D" else r["FTR"] == "H", "DNB"),
    "DNB Away":       (lambda p: _safe_get(p, "dnb_away"),
                       lambda r: None if r["FTR"] == "D" else r["FTR"] == "A", "DNB"),
    "BTTS Yes":       (lambda p: p["btts_yes"],
                       lambda r: r["FTHG"] >= 1 and r["FTAG"] >= 1, "BTTS"),
    "Over 1.5":       (lambda p: p["over_1_5"], lambda r: (r["FTHG"] + r["FTAG"]) > 1, "Totals"),
    "Over 2.5":       (lambda p: p["over_2_5"], lambda r: (r["FTHG"] + r["FTAG"]) > 2, "Totals"),
    "Over 3.5":       (lambda p: p["over_3_5"], lambda r: (r["FTHG"] + r["FTAG"]) > 3, "Totals"),
    "HT Home lead":   (lambda p: p["ht_home"], _ht_h, "HT"),
    "HT Draw":        (lambda p: p["ht_draw"], _ht_d, "HT"),
    "HT Away lead":   (lambda p: p["ht_away"], _ht_a, "HT"),
    "Corners O 8.5":  (lambda p: _safe_get(p, "corners_over_8_5"),  _corners_over(8),  "Corners"),
    "Corners O 9.5":  (lambda p: _safe_get(p, "corners_over_9_5"),  _corners_over(9),  "Corners"),
    "Corners O 10.5": (lambda p: _safe_get(p, "corners_over_10_5"), _corners_over(10), "Corners"),
    "Cards O 3.5":    (lambda p: _safe_get(p, "cards_over_3_5"),    _cards_over(3),    "Cards"),
    "Cards O 4.5":    (lambda p: _safe_get(p, "cards_over_4_5"),    _cards_over(4),    "Cards"),
}


# ---- Result-and-goals combinations and team goals ---------------------------
# Every one settles on the full-time score alone, so it is gradable in every
# league the model covers.
def _res(r) -> str:
    return {"H": "home", "D": "draw", "A": "away"}[r["FTR"]]


_GOAL_TEST = {
    "gg":        lambda r: r["FTHG"] >= 1 and r["FTAG"] >= 1,
    "ng":        lambda r: r["FTHG"] == 0 or r["FTAG"] == 0,
    "over_1_5":  lambda r: r["FTHG"] + r["FTAG"] > 1,
    "over_2_5":  lambda r: r["FTHG"] + r["FTAG"] > 2,
    "under_2_5": lambda r: r["FTHG"] + r["FTAG"] <= 2,
    "under_3_5": lambda r: r["FTHG"] + r["FTAG"] <= 3,
}
_RES_CODE = {"home": "1", "draw": "X", "away": "2"}
_DC_RESULTS = {"1x": ("home", "draw"), "x2": ("draw", "away"), "12": ("home", "away")}


def _combo_market(key: str, test) -> tuple:
    return (lambda p, k=key: _safe_get(p, k), test, "Combos")


for _r in ("home", "draw", "away"):
    for _c, _t in _GOAL_TEST.items():
        MARKETS[f"{_RES_CODE[_r]} & {_c}"] = _combo_market(
            f"{_r}_and_{_c}", lambda r, rr=_r, t=_t: _res(r) == rr and t(r))
# Includes the combinations club.predict computes but withholds from the API
# (COMBO_WITHHELD), so every run re-tests whether they have earned a place.
for _d, _pair in _DC_RESULTS.items():
    for _c in ("over_1_5", "over_2_5", "under_3_5", "gg"):
        MARKETS[f"{_d.upper()} & {_c}"] = _combo_market(
            f"dc_{_d}_and_{_c}", lambda r, pr=_pair, t=_GOAL_TEST[_c]: _res(r) in pr and t(r))
for _b in ("gg", "ng"):
    for _c in ("over_2_5", "under_2_5"):
        MARKETS[f"{_b.upper()} & {_c}"] = _combo_market(
            f"{_b}_and_{_c}", lambda r, b=_GOAL_TEST[_b], t=_GOAL_TEST[_c]: b(r) and t(r))
for _side, _col in (("home", "FTHG"), ("away", "FTAG")):
    for _line in (0.5, 1.5, 2.5):
        _k = str(_line).replace(".", "_")
        MARKETS[f"{_side.title()} over {_line}"] = (
            lambda p, k=f"{_side}_over_{_k}": _safe_get(p, k),
            lambda r, col=_col, ln=_line: r[col] > ln, "Team goals")

BUCKETS = [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.01)]


# ---------------------------------------------------------------------------
# Backtest
# ---------------------------------------------------------------------------
def _score_league(code: str, n_seasons: int) -> pd.DataFrame:
    parquet = league_data_dir(code, ROOT) / "processed.parquet"
    if not parquet.exists():
        return pd.DataFrame()
    df = pd.read_parquet(parquet)
    # Take the last N seasons — same slice used at train time as the test set
    seasons_sorted = sorted(df["season"].astype(str).unique(),
                            key=lambda s: (s[:4], len(s)))
    test_seasons = seasons_sorted[-n_seasons:]
    sub = (df[df["season"].astype(str).isin(test_seasons)]
           .sort_values("Date")
           .copy())

    rows = []
    for r in sub.itertuples(index=False):
        try:
            # Historical scoring must use the feature row that existed before
            # this kickoff. predict_match() reads each team's latest snapshot,
            # which has already absorbed the result and every match after it.
            # The trained model itself excludes these test seasons; pairing it
            # with the stored, shifted feature row keeps this audit out-of-time.
            pred = predict_from_row(
                pd.Series(r._asdict()),
                code,
                home=r.HomeTeam,
                away=r.AwayTeam,
            )
        except Exception:
            continue
        row_dict = {"HomeTeam": r.HomeTeam, "AwayTeam": r.AwayTeam,
                    "FTR": r.FTR, "FTHG": r.FTHG, "FTAG": r.FTAG,
                    "HTHG": getattr(r, "HTHG", np.nan),
                    "HTAG": getattr(r, "HTAG", np.nan),
                    "HC":   getattr(r, "HC",   np.nan),
                    "AC":   getattr(r, "AC",   np.nan),
                    "HY":   getattr(r, "HY",   np.nan),
                    "AY":   getattr(r, "AY",   np.nan)}
        row_series = row_dict   # dict access (r.get) is what the outcome_fns expect
        entry = {
            "league": code,
            "date": str(getattr(r, "Date", ""))[:10],
            "home": r.HomeTeam,
            "away": r.AwayTeam,
        }
        for market, (prob_fn, outcome_fn, _fam) in MARKETS.items():
            try:
                p = prob_fn(pred)
                y = outcome_fn(row_series)
            except Exception:
                p, y = None, None
            entry[f"{market}__p"] = p
            entry[f"{market}__y"] = None if y is None else bool(y)
        rows.append(entry)
    return pd.DataFrame(rows)


def _summarise(all_scores: pd.DataFrame) -> pd.DataFrame:
    out_rows = []
    for market in MARKETS:
        pcol, ycol = f"{market}__p", f"{market}__y"
        sub = all_scores[[pcol, ycol]].dropna()
        # Some markets return None for probability (aux not trained) or None
        # for outcome (DNB scored on a draw is refunded). Drop those rows.
        sub = sub[sub[ycol].apply(lambda x: x is not None)]
        n = len(sub)
        if n == 0:
            out_rows.append({"market": market, "n": 0})
            continue
        p = sub[pcol].astype(float).values
        y = sub[ycol].astype(int).values
        brier = float(np.mean((p - y) ** 2))
        # Baseline Brier for "always predict base rate" reference
        base = float(np.mean(y))
        base_brier = float(np.mean((base - y) ** 2))
        out_rows.append({
            "market": market,
            "n": n,
            "brier": round(brier, 4),
            "base_brier": round(base_brier, 4),
            "skill": round(1 - brier / base_brier, 3) if base_brier > 0 else 0.0,
            "mean_pred": round(float(np.mean(p)), 3),
            "hit_rate": round(base, 3),
        })
    return pd.DataFrame(out_rows).set_index("market")


def _calibration(all_scores: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for market in MARKETS:
        pcol, ycol = f"{market}__p", f"{market}__y"
        sub = all_scores[[pcol, ycol]].dropna()
        sub = sub[sub[ycol].apply(lambda x: x is not None)]
        if sub.empty:
            continue
        p = sub[pcol].astype(float).values
        y = sub[ycol].astype(int).values
        for lo, hi in BUCKETS:
            mask = (p >= lo) & (p < hi)
            n = int(mask.sum())
            if n == 0:
                continue
            rows.append({
                "market":   market,
                "bucket":   f"{int(lo*100)}-{int(hi*100)}%",
                "n":        n,
                "pred_avg": round(float(p[mask].mean()), 3),
                "actual":   round(float(y[mask].mean()), 3),
                "gap":      round(float(y[mask].mean() - p[mask].mean()), 3),
            })
    return pd.DataFrame(rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--leagues", default=None, help="comma-separated codes; default all")
    ap.add_argument("--seasons", type=int, default=2, help="last N seasons per league")
    ap.add_argument("--out", default=None, help="optional CSV directory to write raw + summary")
    args = ap.parse_args()

    codes = args.leagues.split(",") if args.leagues else all_codes()

    all_scores = []
    for code in codes:
        info = LEAGUES.get(code, {"name": code, "flag": ""})
        print(f"\n{info['flag']} {info['name']} ({code}) …", end=" ", flush=True)
        try:
            scored = _score_league(code, args.seasons)
        except Exception as e:
            print(f"skipped ({e})")
            continue
        print(f"{len(scored):,} matches scored")
        all_scores.append(scored)

    if not all_scores:
        print("No matches scored — check that models are trained.")
        return

    df = pd.concat(all_scores, ignore_index=True)
    print(f"\n{'='*70}\nTotal matches across leagues: {len(df):,}\n{'='*70}\n")

    summary = _summarise(df)
    print("\n### Per-market accuracy summary")
    print("skill > 0 means better than always guessing the base rate.\n")
    print(summary.to_string())

    calib = _calibration(df)
    print("\n\n### Calibration (predicted vs actual, bucketed)")
    print("gap > 0 = market underconfident; gap < 0 = overconfident.\n")
    # Only print rows with n >= 20 to filter noise
    filtered = calib[calib["n"] >= 20]
    print(filtered.to_string(index=False))

    if args.out:
        outdir = Path(args.out)
        outdir.mkdir(parents=True, exist_ok=True)
        df.to_csv(outdir / "raw_scores.csv", index=False)
        summary.to_csv(outdir / "summary.csv")
        calib.to_csv(outdir / "calibration.csv", index=False)
        print(f"\nSaved raw + summary + calibration CSVs to {outdir}/")


if __name__ == "__main__":
    main()
