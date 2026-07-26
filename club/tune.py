"""
Optuna hyperparam sweep for one (or all) leagues.

  python -m club.tune --league SP1 --trials 30
  python -m club.tune                            # all leagues, 20 trials each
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

from club.leagues import all_codes, league_data_dir, league_info, league_models_dir
from club.train import FEATURE_COLS, make_sample_weights

warnings.filterwarnings("ignore")
optuna.logging.set_verbosity(optuna.logging.WARNING)

ROOT = Path(__file__).resolve().parent


def load_splits(code: str):
    df = pd.read_parquet(league_data_dir(code, ROOT) / "processed.parquet")
    train = df[df["season"] <= "2022-2023"].copy()
    val = df[df["season"] == "2023-2024"].copy()
    return train, val


def _objective_xgb(trial, train, val):
    p = {
        "n_estimators": trial.suggest_int("n_estimators", 300, 1200, step=100),
        "max_depth": trial.suggest_int("max_depth", 3, 7),
        "learning_rate": trial.suggest_float("learning_rate", 0.01, 0.1, log=True),
        "subsample": trial.suggest_float("subsample", 0.6, 1.0),
        "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
        "min_child_weight": trial.suggest_int("min_child_weight", 1, 10),
        "reg_alpha": trial.suggest_float("reg_alpha", 1e-8, 1.0, log=True),
        "reg_lambda": trial.suggest_float("reg_lambda", 1e-8, 5.0, log=True),
    }
    w = make_sample_weights(train)
    m = xgb.XGBClassifier(**p, objective="multi:softprob", num_class=3,
                          eval_metric="mlogloss", early_stopping_rounds=40,
                          random_state=42, tree_method="hist")
    m.fit(train[FEATURE_COLS], train["target"], sample_weight=w,
          eval_set=[(val[FEATURE_COLS], val["target"])], verbose=False)
    return log_loss(val["target"], m.predict_proba(val[FEATURE_COLS]), labels=[0, 1, 2])


def _objective_lgb(trial, train, val):
    p = {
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
    w = make_sample_weights(train)
    m = lgb.LGBMClassifier(**p, objective="multiclass", num_class=3,
                           random_state=42, n_jobs=-1, verbose=-1)
    m.fit(train[FEATURE_COLS], train["target"], sample_weight=w,
          eval_set=[(val[FEATURE_COLS], val["target"])],
          callbacks=[lgb.early_stopping(40, verbose=False)])
    return log_loss(val["target"], m.predict_proba(val[FEATURE_COLS]), labels=[0, 1, 2])


def tune_league(code: str, n_trials: int, seed: int = 42) -> dict:
    info = league_info(code)
    print(f"\n=== {info['flag']} {info['name']} ({code}) — Optuna ×{n_trials} ===")
    try:
        train, val = load_splits(code)
    except FileNotFoundError:
        print(f"  ! processed.parquet missing — run build_features first.")
        return {}
    print(f"  train={len(train):,}  val={len(val):,}")

    best: dict = {}
    for which, obj in (("xgb", _objective_xgb), ("lgb", _objective_lgb)):
        study = optuna.create_study(direction="minimize",
                                    sampler=optuna.samplers.TPESampler(seed=seed))
        study.optimize(lambda t, o=obj: o(t, train, val), n_trials=n_trials)
        best[which] = study.best_params
        print(f"  {which.upper()} best val log-loss: {study.best_value:.4f}")

    models_dir = league_models_dir(code, ROOT)
    models_dir.mkdir(parents=True, exist_ok=True)
    (models_dir / "best_params.json").write_text(json.dumps(best, indent=2))
    print(f"  → saved best_params.json")
    return best


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--league", default=None)
    p.add_argument("--trials", type=int, default=20)
    args = p.parse_args()
    codes = [args.league] if args.league else all_codes()
    for c in codes:
        tune_league(c, args.trials)


if __name__ == "__main__":
    main()
