"""
Optuna hyperparam sweep for the two ensemble classifiers.

Objective: minimise val-set log-loss (probability quality) — the metric the
downstream Monte Carlo simulator actually cares about.

Writes worldcup/models/best_params.json; train.py picks it up automatically.

Typical run:  python -m worldcup.tune --trials 40 --which both
"""
from __future__ import annotations

import argparse
import json
import warnings
from pathlib import Path

import lightgbm as lgb
import numpy as np
import optuna
import pandas as pd
from sklearn.metrics import log_loss
import xgboost as xgb

from worldcup.train import (
    FEATURE_COLS,
    make_sample_weights,
)

warnings.filterwarnings("ignore")
optuna.logging.set_verbosity(optuna.logging.WARNING)

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data" / "processed.parquet"
MODELS = ROOT / "models"
BEST_PATH = MODELS / "best_params.json"


def load_splits() -> tuple[pd.DataFrame, pd.DataFrame]:
    df = pd.read_parquet(DATA)
    train = df[df["date"] < "2019-01-01"].copy()
    val = df[(df["date"] >= "2019-01-01") & (df["date"] < "2023-01-01")].copy()
    return train, val


def objective_xgb(trial: optuna.Trial, train: pd.DataFrame, val: pd.DataFrame) -> float:
    params = {
        "n_estimators": trial.suggest_int("n_estimators", 300, 1200, step=100),
        "max_depth": trial.suggest_int("max_depth", 3, 7),
        "learning_rate": trial.suggest_float("learning_rate", 0.01, 0.1, log=True),
        "subsample": trial.suggest_float("subsample", 0.6, 1.0),
        "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
        "min_child_weight": trial.suggest_int("min_child_weight", 1, 10),
        "reg_alpha": trial.suggest_float("reg_alpha", 1e-8, 1.0, log=True),
        "reg_lambda": trial.suggest_float("reg_lambda", 1e-8, 5.0, log=True),
    }
    w_tr = make_sample_weights(train)
    model = xgb.XGBClassifier(
        **params,
        objective="multi:softprob", num_class=3, eval_metric="mlogloss",
        early_stopping_rounds=40, random_state=42, tree_method="hist",
    )
    model.fit(train[FEATURE_COLS], train["target"], sample_weight=w_tr,
              eval_set=[(val[FEATURE_COLS], val["target"])], verbose=False)
    probs = model.predict_proba(val[FEATURE_COLS])
    return log_loss(val["target"], probs, labels=[0, 1, 2])


def objective_lgb(trial: optuna.Trial, train: pd.DataFrame, val: pd.DataFrame) -> float:
    params = {
        "n_estimators": trial.suggest_int("n_estimators", 300, 1200, step=100),
        "num_leaves": trial.suggest_int("num_leaves", 15, 127),
        "learning_rate": trial.suggest_float("learning_rate", 0.01, 0.1, log=True),
        "feature_fraction": trial.suggest_float("feature_fraction", 0.6, 1.0),
        "bagging_fraction": trial.suggest_float("bagging_fraction", 0.6, 1.0),
        "bagging_freq": trial.suggest_int("bagging_freq", 1, 8),
        "min_child_samples": trial.suggest_int("min_child_samples", 5, 100),
        "reg_alpha": trial.suggest_float("reg_alpha", 1e-8, 1.0, log=True),
        "reg_lambda": trial.suggest_float("reg_lambda", 1e-8, 5.0, log=True),
    }
    w_tr = make_sample_weights(train)
    model = lgb.LGBMClassifier(
        **params, objective="multiclass", num_class=3,
        random_state=42, n_jobs=-1, verbose=-1,
    )
    model.fit(
        train[FEATURE_COLS], train["target"], sample_weight=w_tr,
        eval_set=[(val[FEATURE_COLS], val["target"])],
        callbacks=[lgb.early_stopping(40, verbose=False)],
    )
    probs = model.predict_proba(val[FEATURE_COLS])
    return log_loss(val["target"], probs, labels=[0, 1, 2])


def run(which: str, n_trials: int, seed: int = 42) -> dict:
    train, val = load_splits()
    print(f"→ Loaded train={len(train):,}  val={len(val):,}")
    print(f"→ Sweeping {which} for {n_trials} trials each…")

    best: dict = {}
    if which in ("xgb", "both"):
        study = optuna.create_study(direction="minimize",
                                    sampler=optuna.samplers.TPESampler(seed=seed))
        study.optimize(lambda t: objective_xgb(t, train, val), n_trials=n_trials)
        best["xgb"] = study.best_params
        print(f"  XGB best log-loss: {study.best_value:.4f}")

    if which in ("lgb", "both"):
        study = optuna.create_study(direction="minimize",
                                    sampler=optuna.samplers.TPESampler(seed=seed))
        study.optimize(lambda t: objective_lgb(t, train, val), n_trials=n_trials)
        best["lgb"] = study.best_params
        print(f"  LGB best log-loss: {study.best_value:.4f}")

    BEST_PATH.write_text(json.dumps(best, indent=2))
    print(f"\n→ Saved {BEST_PATH.name}")
    return best


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--trials", type=int, default=40)
    p.add_argument("--which", choices=["xgb", "lgb", "both"], default="both")
    args = p.parse_args()
    run(args.which, args.trials)


if __name__ == "__main__":
    main()
