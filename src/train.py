"""
Train logistic regression baseline + calibrated XGBoost classifier.
Compare both against a bookmaker-odds baseline (Bet365 closing).

Outputs:
  models/model.joblib  — best model + feature list + team stats
  models/metrics.json  — accuracy / log loss / F1 for all three
"""
from __future__ import annotations

import json
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.frozen import FrozenEstimator
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score, log_loss
from sklearn.preprocessing import StandardScaler
import xgboost as xgb

warnings.filterwarnings("ignore", category=UserWarning)

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "processed.parquet"
MODELS = ROOT / "models"
MODELS.mkdir(exist_ok=True)


# Bookmaker baseline -----------------------------------------------------------
def odds_to_probs(odds_h, odds_d, odds_a) -> np.ndarray:
    """De-vig bookmaker odds → probabilities (proportional method)."""
    inv = np.column_stack([1 / odds_h, 1 / odds_d, 1 / odds_a])
    return inv / inv.sum(axis=1, keepdims=True)


def bookmaker_metrics(test: pd.DataFrame) -> dict:
    sub = test.dropna(subset=["B365H", "B365D", "B365A"])
    probs = odds_to_probs(sub["B365H"].values, sub["B365D"].values, sub["B365A"].values)
    preds = probs.argmax(axis=1)
    y = sub["target"].values
    return {
        "n": len(sub),
        "accuracy": float(accuracy_score(y, preds)),
        "log_loss": float(log_loss(y, probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y, preds, average="macro")),
    }


# Main -------------------------------------------------------------------------
def main() -> None:
    print("→ Loading processed dataset…")
    df = pd.read_parquet(DATA)
    print(f"  {len(df):,} matches, {df['season'].nunique()} seasons")

    # Time-based split: train ≤ 2021-22, val = 2022-23, test = 2023-24
    train = df[df["season"] <= "2021-2022"]
    val = df[df["season"] == "2022-2023"]
    test = df[df["season"] == "2023-2024"]
    print(f"  train={len(train):,}  val={len(val):,}  test={len(test):,}")

    feature_cols = [
        "home_elo", "away_elo", "elo_diff",
        "home_gf_last5", "home_ga_last5", "home_pts_last5",
        "away_gf_last5", "away_ga_last5", "away_pts_last5",
        "home_gf_last10", "home_ga_last10", "home_pts_last10",
        "away_gf_last10", "away_ga_last10", "away_pts_last10",
        "home_days_rest", "away_days_rest", "rest_diff",
        "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
        "h2h_home_pts",
    ]

    X_tr, y_tr = train[feature_cols], train["target"]
    X_v, y_v = val[feature_cols], val["target"]
    X_te, y_te = test[feature_cols], test["target"]

    # 0. Bookmaker baseline ---------------------------------------------------
    print("\n=== Bookmaker baseline (Bet365 closing odds) ===")
    book = bookmaker_metrics(test)
    print(f"  Accuracy: {book['accuracy']:.3f}  ·  LogLoss: {book['log_loss']:.3f}  "
          f"·  F1: {book['f1_macro']:.3f}")

    # 1. Logistic Regression baseline -----------------------------------------
    print("\n=== Logistic Regression ===")
    scaler = StandardScaler()
    X_tr_s = scaler.fit_transform(X_tr)
    X_te_s = scaler.transform(X_te)

    lr = LogisticRegression(max_iter=1000, C=0.5,
                            class_weight="balanced", solver="lbfgs")
    lr.fit(X_tr_s, y_tr)
    lr_probs = lr.predict_proba(X_te_s)
    lr_preds = lr_probs.argmax(axis=1)
    lr_metrics = {
        "accuracy": float(accuracy_score(y_te, lr_preds)),
        "log_loss": float(log_loss(y_te, lr_probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y_te, lr_preds, average="macro")),
    }
    print(f"  Accuracy: {lr_metrics['accuracy']:.3f}  ·  "
          f"LogLoss: {lr_metrics['log_loss']:.3f}  ·  F1: {lr_metrics['f1_macro']:.3f}")

    # 2. XGBoost (early stopping on val) --------------------------------------
    print("\n=== XGBoost (with early stopping) ===")
    base_xgb = xgb.XGBClassifier(
        n_estimators=600,
        max_depth=4,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        min_child_weight=3,
        objective="multi:softprob",
        num_class=3,
        eval_metric="mlogloss",
        early_stopping_rounds=40,
        random_state=42,
        tree_method="hist",
    )
    base_xgb.fit(X_tr, y_tr, eval_set=[(X_v, y_v)], verbose=False)
    print(f"  Best iteration: {base_xgb.best_iteration}")

    xgb_probs = base_xgb.predict_proba(X_te)
    xgb_preds = xgb_probs.argmax(axis=1)
    xgb_metrics = {
        "accuracy": float(accuracy_score(y_te, xgb_preds)),
        "log_loss": float(log_loss(y_te, xgb_probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y_te, xgb_preds, average="macro")),
    }
    print(f"  Accuracy: {xgb_metrics['accuracy']:.3f}  ·  "
          f"LogLoss: {xgb_metrics['log_loss']:.3f}  ·  F1: {xgb_metrics['f1_macro']:.3f}")

    # 3. Calibrated XGBoost ---------------------------------------------------
    print("\n=== Calibrated XGBoost (isotonic, on val set) ===")
    # Fit on train (the base xgb is already fit), then calibrate on val.
    calibrated = CalibratedClassifierCV(FrozenEstimator(base_xgb), method="isotonic")
    calibrated.fit(X_v, y_v)
    cal_probs = calibrated.predict_proba(X_te)
    cal_preds = cal_probs.argmax(axis=1)
    cal_metrics = {
        "accuracy": float(accuracy_score(y_te, cal_preds)),
        "log_loss": float(log_loss(y_te, cal_probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y_te, cal_preds, average="macro")),
    }
    print(f"  Accuracy: {cal_metrics['accuracy']:.3f}  ·  "
          f"LogLoss: {cal_metrics['log_loss']:.3f}  ·  F1: {cal_metrics['f1_macro']:.3f}")

    print("\n=== Final classification report (calibrated XGBoost) ===")
    print(classification_report(y_te, cal_preds, target_names=["Home", "Draw", "Away"]))

    # Pick winner by log loss (probability quality)
    candidates = {
        "logistic_regression": (lr_metrics["log_loss"], lr),
        "xgboost": (xgb_metrics["log_loss"], base_xgb),
        "calibrated_xgboost": (cal_metrics["log_loss"], calibrated),
    }
    best_name = min(candidates, key=lambda k: candidates[k][0])
    best_model = candidates[best_name][1]
    print(f"\n→ Best by log loss: {best_name}")

    # ---- Save artifacts -----------------------------------------------------
    # Snapshot final per-team rolling state for live inference
    full = pd.read_parquet(DATA)
    last_state = (
        full.sort_values("Date")
            .groupby("HomeTeam")
            .tail(1)
            [["HomeTeam", "home_elo", "home_gf_last5", "home_ga_last5",
              "home_pts_last5", "home_gf_last10", "home_ga_last10",
              "home_pts_last10"]]
            .rename(columns={"HomeTeam": "team"})
    )
    # Plus update Elo with the LAST match for each team
    # (use the most recent row each team appears in, home or away)
    elo_latest: dict[str, float] = {}
    for _, row in full.sort_values("Date").iterrows():
        elo_latest[row["HomeTeam"]] = row["home_elo"]
        elo_latest[row["AwayTeam"]] = row["away_elo"]

    artifacts = {
        "model": best_model,
        "model_name": best_name,
        "feature_cols": feature_cols,
        "elo_latest": elo_latest,
        "team_form": last_state.set_index("team").to_dict("index"),
        "teams": sorted(set(full["HomeTeam"]) | set(full["AwayTeam"])),
        "scaler": None,  # XGBoost doesn't need scaling
    }
    joblib.dump(artifacts, MODELS / "model.joblib")

    metrics = {
        "bookmaker_baseline": book,
        "logistic_regression": lr_metrics,
        "xgboost": xgb_metrics,
        "calibrated_xgboost": cal_metrics,
        "best_model": best_name,
        "test_season": "2023-2024",
        "test_n": int(len(test)),
    }
    (MODELS / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"\n→ Saved model.joblib and metrics.json")


if __name__ == "__main__":
    main()
