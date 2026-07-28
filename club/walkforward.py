"""
Walk-forward backtest harness + closing-line baseline.

Why this exists
---------------
`club/train.py` uses a single chronological split (train = older seasons, val =
one season, test = last two). That is time-ordered — not shuffled — so it was
never the "random split on time-series" bug. But it measures one arbitrary
cut of history, and it retrains nothing as time advances, so it cannot tell you
whether the model would have been profitable *as it was actually used*.

This harness rolls forward instead: for each fold, train strictly on matches
before the fold's start date, predict the fold, move on. Nothing the model sees
during training happened after the match it is predicting.

The benchmark is NOT the previous model
---------------------------------------
A model can beat its own predecessor and still lose money. The only benchmark
that matters is the market: the closing line is the sharpest widely-available
estimate of a match's true probabilities, and beating it is what separates edge
from noise. Every fold is therefore scored against the closing-line-implied
probabilities (`close_h/d/a`, Pinnacle where available) on the same rows.

    python -m club.walkforward --league E0
    python -m club.walkforward --league ARG --folds 6
    python -m club.walkforward                      # every league with data
"""
from __future__ import annotations

import argparse
import warnings
from pathlib import Path

import numpy as np
import pandas as pd

from club.leagues import all_codes, league_data_dir, league_info

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parent
CLOSE_COLS = ["close_h", "close_d", "close_a"]


def devig(odds: np.ndarray) -> np.ndarray:
    """Decimal odds -> normalised probabilities (proportional overround removal)."""
    inv = 1.0 / odds
    return inv / inv.sum(axis=1, keepdims=True)


def brier_multi(probs: np.ndarray, y: np.ndarray) -> float:
    """Multiclass Brier: mean squared error against the one-hot outcome."""
    onehot = np.zeros_like(probs)
    onehot[np.arange(len(y)), y] = 1.0
    return float(((probs - onehot) ** 2).sum(axis=1).mean())


def log_loss_safe(probs: np.ndarray, y: np.ndarray) -> float:
    p = np.clip(probs[np.arange(len(y)), y], 1e-15, 1.0)
    return float(-np.log(p).mean())


def fit_predict(train: pd.DataFrame, test: pd.DataFrame, feature_cols: list[str]):
    """Train one fold. Kept deliberately close to train.py's model so the
    harness measures the pipeline, not a different algorithm."""
    from xgboost import XGBClassifier

    X_tr = train[feature_cols]
    y_tr = train["target"].values
    model = XGBClassifier(
        n_estimators=400, max_depth=4, learning_rate=0.05,
        subsample=0.9, colsample_bytree=0.9, reg_lambda=1.0,
        objective="multi:softprob", num_class=3, eval_metric="mlogloss",
        random_state=42, tree_method="hist", n_jobs=-1,
    )
    model.fit(X_tr, y_tr, verbose=False)
    return model.predict_proba(test[feature_cols])


def walk_forward(code: str, n_folds: int = 5, min_train: int = 800) -> dict | None:
    """Roll forward through one league's history.

    Folds are equal-sized contiguous blocks of the most recent matches. Fold k
    trains on everything before it — never on itself or anything later.
    """
    parquet = league_data_dir(code, ROOT) / "processed.parquet"
    if not parquet.exists():
        return None
    df = pd.read_parquet(parquet).sort_values("Date").reset_index(drop=True)
    if len(df) < min_train + 200:
        return None

    from club.train import FEATURE_COLS
    feature_cols = [c for c in FEATURE_COLS if c in df.columns]

    usable = len(df) - min_train
    fold_size = usable // n_folds
    if fold_size < 50:
        return None

    rows = []
    for k in range(n_folds):
        start = min_train + k * fold_size
        end = start + fold_size if k < n_folds - 1 else len(df)
        train, test = df.iloc[:start], df.iloc[start:end]
        if train.empty or test.empty:
            continue
        probs = fit_predict(train, test, feature_cols)
        y = test["target"].values

        # Closing-line baseline on exactly the same rows. Only rows where the
        # market actually priced the match can be compared like-for-like.
        has_close = test[CLOSE_COLS].notna().all(axis=1).values
        rec = {
            "fold": k + 1,
            "train_n": len(train),
            "test_n": len(test),
            "from": str(test["Date"].min())[:10],
            "to": str(test["Date"].max())[:10],
            "model_brier": brier_multi(probs, y),
            "model_logloss": log_loss_safe(probs, y),
            "model_acc": float((probs.argmax(axis=1) == y).mean()),
            "n_priced": int(has_close.sum()),
        }
        if has_close.any():
            close_p = devig(test.loc[has_close, CLOSE_COLS].values.astype(float))
            y_c = y[has_close]
            p_m = probs[has_close]
            rec.update({
                "close_brier": brier_multi(close_p, y_c),
                "close_logloss": log_loss_safe(close_p, y_c),
                "close_acc": float((close_p.argmax(axis=1) == y_c).mean()),
                "model_brier_priced": brier_multi(p_m, y_c),
                "model_logloss_priced": log_loss_safe(p_m, y_c),
            })
        rows.append(rec)

    if not rows:
        return None
    return {"league": code, "folds": rows}


def summarise(res: dict) -> dict:
    f = pd.DataFrame(res["folds"])
    out = {
        "league": res["league"],
        "folds": len(f),
        "test_n": int(f["test_n"].sum()),
        "model_brier": float(f["model_brier"].mean()),
        "model_logloss": float(f["model_logloss"].mean()),
        "model_acc": float(f["model_acc"].mean()),
    }
    if "close_brier" in f.columns and f["close_brier"].notna().any():
        out.update({
            "close_brier": float(f["close_brier"].mean()),
            "close_logloss": float(f["close_logloss"].mean()),
            "close_acc": float(f["close_acc"].mean()),
            "model_brier_priced": float(f["model_brier_priced"].mean()),
            "model_logloss_priced": float(f["model_logloss_priced"].mean()),
        })
        # Negative = model beats the closing line. This is the number that
        # decides whether any modelling change was worth shipping.
        out["brier_vs_close"] = out["model_brier_priced"] - out["close_brier"]
        out["logloss_vs_close"] = out["model_logloss_priced"] - out["close_logloss"]
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", default=None, help="League code; default = all")
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--min-train", type=int, default=800)
    args = ap.parse_args()

    codes = [args.league] if args.league else all_codes()
    summaries = []
    for code in codes:
        try:
            res = walk_forward(code, n_folds=args.folds, min_train=args.min_train)
        except Exception as e:
            print(f"  ! {code}: {e}")
            continue
        if res is None:
            continue
        s = summarise(res)
        summaries.append(s)
        info = league_info(code)
        beat = s.get("brier_vs_close")
        verdict = "-" if beat is None else ("BEATS close" if beat < 0 else "loses to close")
        print(f"{info['flag']} {code:<5} folds={s['folds']} n={s['test_n']:>5,}  "
              f"Brier {s['model_brier']:.4f}"
              + (f" vs close {s['close_brier']:.4f}  Δ {beat:+.4f}  {verdict}"
                 if beat is not None else ""))

    if not summaries:
        print("no leagues produced a walk-forward result")
        return

    d = pd.DataFrame(summaries)
    print("\n" + "=" * 72)
    print(f"WALK-FORWARD SUMMARY — {len(d)} leagues, {int(d['test_n'].sum()):,} out-of-sample matches")
    print("=" * 72)
    print(f"  model Brier   {d['model_brier'].mean():.4f}")
    print(f"  model logloss {d['model_logloss'].mean():.4f}")
    print(f"  model acc     {d['model_acc'].mean():.3f}")
    if "brier_vs_close" in d.columns and d["brier_vs_close"].notna().any():
        dd = d.dropna(subset=["brier_vs_close"])
        print(f"\n  CLOSING-LINE BASELINE ({len(dd)} leagues with priced rows)")
        print(f"  close Brier   {dd['close_brier'].mean():.4f}")
        print(f"  close logloss {dd['close_logloss'].mean():.4f}")
        print(f"  close acc     {dd['close_acc'].mean():.3f}")
        print(f"\n  Δ Brier   (model − close): {dd['brier_vs_close'].mean():+.4f}")
        print(f"  Δ logloss (model − close): {dd['logloss_vs_close'].mean():+.4f}")
        n_beat = int((dd["brier_vs_close"] < 0).sum())
        print(f"  leagues beating the closing line: {n_beat}/{len(dd)}")
        print("\n  Negative Δ = model beats the market. Positive = it does not.")
        print("  This is the benchmark for every future change — not the old model.")


if __name__ == "__main__":
    main()
