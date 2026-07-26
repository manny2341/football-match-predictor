"""
Train the Premier League prediction ensemble.

Same architecture as worldcup.train (XGBoost + LightGBM ensemble, sample
weighting, Optuna params if available, post-hoc draw-boost calibration).

Split by season:
  train ≤ 2022-2023  ·  val = 2023-2024  ·  test ≥ 2024-2025
Also compares against the Bet365 closing-odds baseline.
"""
from __future__ import annotations

import json
import warnings
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, classification_report, f1_score, log_loss, mean_absolute_error
import xgboost as xgb

warnings.filterwarnings("ignore", category=UserWarning)

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data" / "processed.parquet"
MODELS = ROOT / "models"
BEST_PARAMS = MODELS / "best_params.json"
MODELS.mkdir(exist_ok=True)

FEATURE_COLS = [
    # Elo
    "home_elo", "away_elo", "elo_diff",
    # Attack / defence
    "home_att", "away_att", "home_def", "away_def",
    "att_diff", "def_diff", "exp_goals_home", "exp_goals_away",
    # Rolling form
    "home_gf_last5", "home_ga_last5", "home_pts_last5",
    "away_gf_last5", "away_ga_last5", "away_pts_last5",
    "home_gf_last10", "home_ga_last10", "home_pts_last10",
    "away_gf_last10", "away_ga_last10", "away_pts_last10",
    # xG proxy
    "home_sot_last5", "home_sot_opp_last5",
    "away_sot_last5", "away_sot_opp_last5",
    # Rest + fatigue + momentum
    "home_days_rest", "away_days_rest", "rest_diff",
    "home_form_deriv", "away_form_deriv", "form_deriv_diff",
    "home_streak_unbeaten", "away_streak_unbeaten", "streak_unbeaten_diff",
    "home_streak_wins", "away_streak_wins",
    "home_matches_21d", "away_matches_21d", "matches_21d_diff",
    # Differentials
    "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
    # H2H
    "h2h_home_pts",
]

# Bet365 features can leak into the model (they're literally bookmaker odds).
# Keep them for the baseline comparison, but exclude from FEATURE_COLS above so
# the model is judged on real signal, not by "regressing to bookmaker odds".
BOOK_COLS = ["b365_p_home", "b365_p_draw", "b365_p_away"]

RECENCY_HALF_LIFE_YEARS = 4.0
LATEST_DATE = pd.Timestamp.now()

DEFAULT_XGB = {
    "n_estimators": 800, "max_depth": 4, "learning_rate": 0.04,
    "subsample": 0.85, "colsample_bytree": 0.85, "min_child_weight": 3,
    "reg_alpha": 0.0, "reg_lambda": 1.0,
}
DEFAULT_LGB = {
    "n_estimators": 800, "num_leaves": 31, "learning_rate": 0.04,
    "feature_fraction": 0.85, "bagging_fraction": 0.85, "bagging_freq": 4,
    "min_child_samples": 20, "reg_alpha": 0.0, "reg_lambda": 1.0,
}


def _recency(df: pd.DataFrame) -> np.ndarray:
    years_ago = (LATEST_DATE - df["Date"]).dt.days / 365.25
    return (0.5 ** (years_ago / RECENCY_HALF_LIFE_YEARS)).clip(lower=0.05).values


def make_sample_weights(df: pd.DataFrame) -> np.ndarray:
    return _recency(df)


def load_tuned_params() -> tuple[dict, dict]:
    xgb_p, lgb_p = dict(DEFAULT_XGB), dict(DEFAULT_LGB)
    if BEST_PARAMS.exists():
        blob = json.loads(BEST_PARAMS.read_text())
        xgb_p.update(blob.get("xgb", {}))
        lgb_p.update(blob.get("lgb", {}))
        print(f"  Loaded tuned params from {BEST_PARAMS.name}")
    else:
        print("  Using default hyperparams (run epl.tune to Optuna-search)")
    return xgb_p, lgb_p


def train_xgb(X_tr, y_tr, w_tr, X_v, y_v, params) -> xgb.XGBClassifier:
    m = xgb.XGBClassifier(
        **params, objective="multi:softprob", num_class=3, eval_metric="mlogloss",
        early_stopping_rounds=50, random_state=42, tree_method="hist",
    )
    m.fit(X_tr, y_tr, sample_weight=w_tr, eval_set=[(X_v, y_v)], verbose=False)
    return m


def train_lgb(X_tr, y_tr, w_tr, X_v, y_v, params) -> lgb.LGBMClassifier:
    m = lgb.LGBMClassifier(
        **params, objective="multiclass", num_class=3,
        random_state=42, n_jobs=-1, verbose=-1,
    )
    m.fit(X_tr, y_tr, sample_weight=w_tr,
          eval_set=[(X_v, y_v)],
          callbacks=[lgb.early_stopping(50, verbose=False)])
    return m


def blend_probs(p1, p2, w):
    return w * p1 + (1 - w) * p2


def find_blend_weight(pa, pb, y):
    best_w, best_ll = 0.5, float("inf")
    for w in np.linspace(0, 1, 21):
        ll = log_loss(y, blend_probs(pa, pb, w), labels=[0, 1, 2])
        if ll < best_ll:
            best_ll, best_w = ll, float(w)
    return best_w


def find_draw_boost(probs, y):
    from sklearn.metrics import f1_score as _f1
    best_k, best_s = 1.0, -1.0
    for k in np.linspace(1, 3, 41):
        boosted = probs.copy()
        boosted[:, 1] *= k
        boosted = boosted / boosted.sum(axis=1, keepdims=True)
        preds = boosted.argmax(axis=1)
        s = accuracy_score(y, preds) + 0.5 * _f1(y, preds, labels=[1], average="macro")
        if s > best_s:
            best_s, best_k = s, float(k)
    return best_k


def train_poisson(train, val, w_tr) -> tuple[xgb.XGBRegressor, xgb.XGBRegressor]:
    kwargs = dict(
        n_estimators=500, max_depth=4, learning_rate=0.04,
        subsample=0.85, colsample_bytree=0.85, min_child_weight=3,
        objective="count:poisson", eval_metric="poisson-nloglik",
        early_stopping_rounds=40, random_state=42, tree_method="hist",
    )
    home = xgb.XGBRegressor(**kwargs)
    home.fit(train[FEATURE_COLS], train["FTHG"], sample_weight=w_tr,
             eval_set=[(val[FEATURE_COLS], val["FTHG"])], verbose=False)
    away = xgb.XGBRegressor(**kwargs)
    away.fit(train[FEATURE_COLS], train["FTAG"], sample_weight=w_tr,
             eval_set=[(val[FEATURE_COLS], val["FTAG"])], verbose=False)
    return home, away


def eval_probs(probs, y):
    preds = probs.argmax(axis=1)
    return {
        "accuracy": float(accuracy_score(y, preds)),
        "log_loss": float(log_loss(y, probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y, preds, average="macro")),
    }


def bookmaker_metrics(test: pd.DataFrame) -> dict:
    sub = test.dropna(subset=BOOK_COLS)
    if sub.empty:
        return {"note": "no B365 odds available in test"}
    probs = sub[BOOK_COLS].values
    preds = probs.argmax(axis=1)
    y = sub["target"].values
    return {
        "n": int(len(sub)),
        "accuracy": float(accuracy_score(y, preds)),
        "log_loss": float(log_loss(y, probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y, preds, average="macro")),
    }


def main() -> None:
    print("→ Loading processed EPL dataset…")
    df = pd.read_parquet(DATA)
    print(f"  {len(df):,} matches  ·  {df['Date'].min().date()} → {df['Date'].max().date()}")

    train = df[df["season"] <= "2022-2023"].copy()
    val = df[df["season"] == "2023-2024"].copy()
    test = df[df["season"] >= "2024-2025"].copy()
    print(f"  train={len(train):,}  val={len(val):,}  test={len(test):,}")

    X_tr, y_tr = train[FEATURE_COLS], train["target"].values
    X_v, y_v = val[FEATURE_COLS], val["target"].values
    X_te, y_te = test[FEATURE_COLS], test["target"].values

    print("\n→ Building sample weights (recency)…")
    w_tr = make_sample_weights(train)
    print(f"  weight range: {w_tr.min():.3f} – {w_tr.max():.3f}  ·  half-life: {RECENCY_HALF_LIFE_YEARS}y")

    print("\n→ Loading hyperparameters…")
    xgb_params, lgb_params = load_tuned_params()

    # 0. Bookmaker baseline
    print("\n=== Bookmaker baseline (Bet365 closing odds) ===")
    book = bookmaker_metrics(test)
    if "accuracy" in book:
        print(f"  Acc {book['accuracy']:.3f}  ·  LogLoss {book['log_loss']:.3f}  "
              f"·  F1 {book['f1_macro']:.3f}  ·  n={book['n']}")

    # 1. XGBoost
    print("\n=== XGBoost (weighted, early stopping) ===")
    xgb_clf = train_xgb(X_tr, y_tr, w_tr, X_v, y_v, xgb_params)
    p_xgb_te = xgb_clf.predict_proba(X_te)
    m_xgb = eval_probs(p_xgb_te, y_te)
    print(f"  Acc {m_xgb['accuracy']:.3f}  ·  LogLoss {m_xgb['log_loss']:.3f}  "
          f"·  F1 {m_xgb['f1_macro']:.3f}")

    # 2. LightGBM
    print("\n=== LightGBM (weighted, early stopping) ===")
    lgb_clf = train_lgb(X_tr, y_tr, w_tr, X_v, y_v, lgb_params)
    p_lgb_te = lgb_clf.predict_proba(X_te)
    m_lgb = eval_probs(p_lgb_te, y_te)
    print(f"  Acc {m_lgb['accuracy']:.3f}  ·  LogLoss {m_lgb['log_loss']:.3f}  "
          f"·  F1 {m_lgb['f1_macro']:.3f}")

    # 3. Blend
    p_xgb_v = xgb_clf.predict_proba(X_v)
    p_lgb_v = lgb_clf.predict_proba(X_v)
    w_xgb = find_blend_weight(p_xgb_v, p_lgb_v, y_v)
    p_blend_te = blend_probs(p_xgb_te, p_lgb_te, w_xgb)
    m_blend = eval_probs(p_blend_te, y_te)
    print(f"\n=== Ensemble blend  →  XGB {w_xgb:.2f}  ·  LGB {1 - w_xgb:.2f} ===")
    print(f"  Acc {m_blend['accuracy']:.3f}  ·  LogLoss {m_blend['log_loss']:.3f}  "
          f"·  F1 {m_blend['f1_macro']:.3f}")

    # 4. Optional draw-boost (informational)
    p_blend_v = blend_probs(p_xgb_v, p_lgb_v, w_xgb)
    optimal_boost = find_draw_boost(p_blend_v, y_v)
    print(f"\n  Optional draw-boost (val joint acc + 0.5·draw-F1): P(D) × {optimal_boost:.2f}")
    print(f"  Shipping with draw_boost=1.0 — toggle at inference.")

    print("\n=== Classification report (blend, no boost) ===")
    print(classification_report(y_te, p_blend_te.argmax(axis=1),
                                target_names=["Home", "Draw", "Away"]))

    # 5. Poisson
    print("=== Poisson regressors (XGBoost count:poisson) ===")
    poisson_home, poisson_away = train_poisson(train, val, w_tr)
    m_poisson = {
        "mae_home_goals": float(mean_absolute_error(test["FTHG"], poisson_home.predict(X_te))),
        "mae_away_goals": float(mean_absolute_error(test["FTAG"], poisson_away.predict(X_te))),
    }
    print(f"  MAE home goals: {m_poisson['mae_home_goals']:.3f}  ·  "
          f"MAE away goals: {m_poisson['mae_away_goals']:.3f}")

    # 6. Snapshot latest team state
    elo_latest: dict[str, float] = {}
    att_latest: dict[str, float] = {}
    def_latest: dict[str, float] = {}
    form_latest: dict[str, dict] = {}
    for row in df.sort_values("Date").itertuples(index=False):
        elo_latest[row.HomeTeam] = row.home_elo
        elo_latest[row.AwayTeam] = row.away_elo
        att_latest[row.HomeTeam] = row.home_att
        att_latest[row.AwayTeam] = row.away_att
        def_latest[row.HomeTeam] = row.home_def
        def_latest[row.AwayTeam] = row.away_def
        form_latest[row.HomeTeam] = {
            "gf5": row.home_gf_last5, "ga5": row.home_ga_last5, "pts5": row.home_pts_last5,
            "gf10": row.home_gf_last10, "ga10": row.home_ga_last10, "pts10": row.home_pts_last10,
            "sot5": getattr(row, "home_sot_last5", 4.0),
            "sot_opp5": getattr(row, "home_sot_opp_last5", 4.0),
            "form_deriv": row.home_form_deriv,
            "streak_unbeaten": row.home_streak_unbeaten,
            "streak_wins": row.home_streak_wins,
            "matches_21d": row.home_matches_21d,
        }
        form_latest[row.AwayTeam] = {
            "gf5": row.away_gf_last5, "ga5": row.away_ga_last5, "pts5": row.away_pts_last5,
            "gf10": row.away_gf_last10, "ga10": row.away_ga_last10, "pts10": row.away_pts_last10,
            "sot5": getattr(row, "away_sot_last5", 4.0),
            "sot_opp5": getattr(row, "away_sot_opp_last5", 4.0),
            "form_deriv": row.away_form_deriv,
            "streak_unbeaten": row.away_streak_unbeaten,
            "streak_wins": row.away_streak_wins,
            "matches_21d": row.away_matches_21d,
        }

    artifacts = {
        "ensemble": {
            "models": [xgb_clf, lgb_clf],
            "weights": [w_xgb, 1 - w_xgb],
            "draw_boost": 1.0,
            "optimal_draw_boost": optimal_boost,
        },
        "classifier": xgb_clf,   # back-compat
        "poisson_home": poisson_home,
        "poisson_away": poisson_away,
        "feature_cols": FEATURE_COLS,
        "elo_latest": elo_latest,
        "att_latest": att_latest,
        "def_latest": def_latest,
        "form_latest": form_latest,
        "teams": sorted(elo_latest.keys()),
    }
    joblib.dump(artifacts, MODELS / "model.joblib")

    metrics = {
        "bookmaker_baseline": book,
        "xgb": m_xgb,
        "lgb": m_lgb,
        "blend": m_blend,
        "poisson": m_poisson,
        "blend_weight_xgb": w_xgb,
        "optimal_draw_boost": optimal_boost,
        "test_seasons": ["2024-2025", "2025-2026"],
        "test_n": int(len(test)),
    }
    (MODELS / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"\n→ Saved model.joblib and metrics.json ({len(elo_latest)} teams cached)")


if __name__ == "__main__":
    main()
