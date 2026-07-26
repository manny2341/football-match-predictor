"""
Train the World Cup prediction ensemble (PR 2 upgrade):

  · Sample weighting
      – recency: exp(-λ · years_ago), λ=0.15 → half-life ~4.6y
      – class balance: draws up-weighted to fix the 2% recall problem
  · Classifier ensemble
      – XGBoost (multi:softprob) + LightGBM (multiclass)
      – blend weight tuned on val log-loss
  · Draw-boost calibration
      – multiplicative P(Draw) boost tuned on val accuracy
  · Poisson goal regressors
      – XGBoost count:poisson, one per side
  · Optuna hyperparams
      – if models/best_params.json exists, use it; else use hand-picked defaults

Time-based split (matches the parent EPL project's convention):
  train ≤ 2018 · val 2019–2022 · test ≥ 2023

Outputs (worldcup/models/):
  model.joblib       — dict of ensemble, Poisson pair, boost, feature list, team state
  metrics.json       — accuracy / log-loss / F1 / MAE + per-model + ensemble breakdowns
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
    # Attack/defence Poisson ratings + expected goals
    "home_att", "away_att", "home_def", "away_def",
    "att_diff", "def_diff", "exp_goals_home", "exp_goals_away",
    # Rolling form
    "home_gf_last5", "home_ga_last5", "home_pts_last5",
    "away_gf_last5", "away_ga_last5", "away_pts_last5",
    "home_gf_last10", "home_ga_last10", "home_pts_last10",
    "away_gf_last10", "away_ga_last10", "away_pts_last10",
    # Rest
    "home_days_rest", "away_days_rest", "rest_diff",
    # Form derivative + streaks + fatigue
    "home_form_deriv", "away_form_deriv", "form_deriv_diff",
    "home_streak_unbeaten", "away_streak_unbeaten", "streak_unbeaten_diff",
    "home_streak_wins", "away_streak_wins",
    "home_matches_30d", "away_matches_30d", "matches_30d_diff",
    # Differentials + context
    "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
    "h2h_home_pts", "is_neutral", "is_major",
]

# Recency weighting: match half-life in years.
RECENCY_HALF_LIFE_YEARS = 4.6
DRAW_UPWEIGHT = 1.0  # keep training probs well-calibrated; balance via post-hoc boost
LATEST_DATE = pd.Timestamp.now()


def _recency(df: pd.DataFrame) -> np.ndarray:
    years_ago = (LATEST_DATE - df["date"]).dt.days / 365.25
    return (0.5 ** (years_ago / RECENCY_HALF_LIFE_YEARS)).clip(lower=0.05).values


def make_sample_weights(df: pd.DataFrame) -> np.ndarray:
    """Classifier weights = recency × class-balance."""
    class_w = np.where(df["target"] == 1, DRAW_UPWEIGHT, 1.0)
    return _recency(df) * class_w


def make_regressor_weights(df: pd.DataFrame) -> np.ndarray:
    """Poisson (goal-count) weights = recency ONLY. Class balance is meaningless here."""
    return _recency(df)


# --- Hyperparameters ----------------------------------------------------------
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


def load_tuned_params() -> tuple[dict, dict]:
    """Load Optuna's best params (falls back to defaults)."""
    xgb_p, lgb_p = dict(DEFAULT_XGB), dict(DEFAULT_LGB)
    if BEST_PARAMS.exists():
        blob = json.loads(BEST_PARAMS.read_text())
        xgb_p.update(blob.get("xgb", {}))
        lgb_p.update(blob.get("lgb", {}))
        print(f"  Loaded tuned params from {BEST_PARAMS.name}")
    else:
        print("  Using default hyperparams (run tune.py to Optuna-search)")
    return xgb_p, lgb_p


# --- Classifiers --------------------------------------------------------------
def train_xgb(X_tr, y_tr, w_tr, X_v, y_v, params: dict) -> xgb.XGBClassifier:
    model = xgb.XGBClassifier(
        **params,
        objective="multi:softprob",
        num_class=3,
        eval_metric="mlogloss",
        early_stopping_rounds=50,
        random_state=42,
        tree_method="hist",
    )
    model.fit(X_tr, y_tr, sample_weight=w_tr, eval_set=[(X_v, y_v)], verbose=False)
    return model


def train_lgb(X_tr, y_tr, w_tr, X_v, y_v, params: dict) -> lgb.LGBMClassifier:
    model = lgb.LGBMClassifier(
        **params,
        objective="multiclass",
        num_class=3,
        random_state=42,
        n_jobs=-1,
        verbose=-1,
    )
    model.fit(
        X_tr, y_tr, sample_weight=w_tr,
        eval_set=[(X_v, y_v)],
        callbacks=[lgb.early_stopping(50, verbose=False)],
    )
    return model


def blend_probs(p1: np.ndarray, p2: np.ndarray, w: float) -> np.ndarray:
    return w * p1 + (1 - w) * p2


def find_blend_weight(p_a, p_b, y_true) -> float:
    """Grid-search XGBoost weight ∈ [0, 1] minimising log-loss on val."""
    best_w, best_ll = 0.5, float("inf")
    for w in np.linspace(0.0, 1.0, 21):
        ll = log_loss(y_true, blend_probs(p_a, p_b, w), labels=[0, 1, 2])
        if ll < best_ll:
            best_ll, best_w = ll, float(w)
    return best_w


def find_draw_boost(probs: np.ndarray, y_true: np.ndarray) -> float:
    """
    Grid-search P(Draw) multiplier ∈ [1, 3] maximising a *joint* score:
        val accuracy + 0.5 · val draw F1.
    Pure accuracy maximisation nearly always yields k=1 (never predict draw);
    joint objective forces the classifier to recover draws with a small
    accuracy cost.
    """
    from sklearn.metrics import f1_score as _f1
    best_k, best_s = 1.0, -1.0
    for k in np.linspace(1.0, 3.0, 41):
        boosted = probs.copy()
        boosted[:, 1] *= k
        boosted = boosted / boosted.sum(axis=1, keepdims=True)
        preds = boosted.argmax(axis=1)
        acc = accuracy_score(y_true, preds)
        draw_f1 = _f1(y_true, preds, labels=[1], average="macro")
        s = acc + 0.5 * draw_f1
        if s > best_s:
            best_s, best_k = s, float(k)
    return best_k


def apply_draw_boost(probs: np.ndarray, k: float) -> np.ndarray:
    boosted = probs.copy()
    boosted[:, 1] *= k
    return boosted / boosted.sum(axis=1, keepdims=True)


# --- Poisson goal regressors --------------------------------------------------
def train_poisson(train, val, w_tr) -> tuple[xgb.XGBRegressor, xgb.XGBRegressor]:
    kwargs = dict(
        n_estimators=500, max_depth=4, learning_rate=0.04,
        subsample=0.85, colsample_bytree=0.85, min_child_weight=3,
        objective="count:poisson", eval_metric="poisson-nloglik",
        early_stopping_rounds=40, random_state=42, tree_method="hist",
    )
    home = xgb.XGBRegressor(**kwargs)
    home.fit(train[FEATURE_COLS], train["home_score"], sample_weight=w_tr,
             eval_set=[(val[FEATURE_COLS], val["home_score"])], verbose=False)
    away = xgb.XGBRegressor(**kwargs)
    away.fit(train[FEATURE_COLS], train["away_score"], sample_weight=w_tr,
             eval_set=[(val[FEATURE_COLS], val["away_score"])], verbose=False)
    return home, away


def eval_probs(probs: np.ndarray, y: np.ndarray) -> dict:
    preds = probs.argmax(axis=1)
    return {
        "accuracy": float(accuracy_score(y, preds)),
        "log_loss": float(log_loss(y, probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y, preds, average="macro")),
    }


# --- Main ---------------------------------------------------------------------
def main() -> None:
    print("→ Loading processed international dataset…")
    df = pd.read_parquet(DATA)
    print(f"  {len(df):,} matches  ·  {df['date'].min().date()} → {df['date'].max().date()}")

    train = df[df["date"] < "2019-01-01"].copy()
    val = df[(df["date"] >= "2019-01-01") & (df["date"] < "2023-01-01")].copy()
    test = df[df["date"] >= "2023-01-01"].copy()
    print(f"  train={len(train):,}  val={len(val):,}  test={len(test):,}")

    X_tr, y_tr = train[FEATURE_COLS], train["target"].values
    X_v, y_v = val[FEATURE_COLS], val["target"].values
    X_te, y_te = test[FEATURE_COLS], test["target"].values

    print("\n→ Building sample weights…")
    w_tr = make_sample_weights(train)          # classifiers
    w_tr_reg = make_regressor_weights(train)   # Poisson (recency only)
    print(f"  classifier weights: {w_tr.min():.3f} – {w_tr.max():.3f}  "
          f"·  draw up-weight: {DRAW_UPWEIGHT}× · half-life: {RECENCY_HALF_LIFE_YEARS}y")
    print(f"  regressor weights : {w_tr_reg.min():.3f} – {w_tr_reg.max():.3f}  (recency only)")

    print("\n→ Loading hyperparameters…")
    xgb_params, lgb_params = load_tuned_params()

    # 1. XGBoost --------------------------------------------------------------
    print("\n=== XGBoost (weighted, early stopping) ===")
    xgb_clf = train_xgb(X_tr, y_tr, w_tr, X_v, y_v, xgb_params)
    p_xgb_te = xgb_clf.predict_proba(X_te)
    m_xgb = eval_probs(p_xgb_te, y_te)
    print(f"  Acc {m_xgb['accuracy']:.3f}  ·  LogLoss {m_xgb['log_loss']:.3f}  "
          f"·  F1 {m_xgb['f1_macro']:.3f}")

    # 2. LightGBM -------------------------------------------------------------
    print("\n=== LightGBM (weighted, early stopping) ===")
    lgb_clf = train_lgb(X_tr, y_tr, w_tr, X_v, y_v, lgb_params)
    p_lgb_te = lgb_clf.predict_proba(X_te)
    m_lgb = eval_probs(p_lgb_te, y_te)
    print(f"  Acc {m_lgb['accuracy']:.3f}  ·  LogLoss {m_lgb['log_loss']:.3f}  "
          f"·  F1 {m_lgb['f1_macro']:.3f}")

    # 3. Blend weight tuned on VAL -------------------------------------------
    p_xgb_v = xgb_clf.predict_proba(X_v)
    p_lgb_v = lgb_clf.predict_proba(X_v)
    w_xgb = find_blend_weight(p_xgb_v, p_lgb_v, y_v)
    print(f"\n=== Ensemble blend  →  XGB {w_xgb:.2f}  ·  LGB {1 - w_xgb:.2f} ===")

    p_blend_te = blend_probs(p_xgb_te, p_lgb_te, w_xgb)
    m_blend = eval_probs(p_blend_te, y_te)
    print(f"  Acc {m_blend['accuracy']:.3f}  ·  LogLoss {m_blend['log_loss']:.3f}  "
          f"·  F1 {m_blend['f1_macro']:.3f}")

    # 4. Draw-boost tuned on VAL ---------------------------------------------
    # We compute the boost (for reference / optional use) but ship draw_boost=1.0
    # because enabling it degrades headline accuracy by ~2pp. Toggle at inference
    # time via predict_match(..., use_draw_boost=True) if you want draw recall.
    p_blend_v = blend_probs(p_xgb_v, p_lgb_v, w_xgb)
    optimal_boost = find_draw_boost(p_blend_v, y_v)
    p_boosted_te = apply_draw_boost(p_blend_te, optimal_boost)
    m_boosted = eval_probs(p_boosted_te, y_te)
    print(f"\n=== Draw-boost calibration (informational) ===")
    print(f"  Optimal boost (val joint acc + 0.5·draw-F1): P(D) × {optimal_boost:.2f}")
    print(f"  With boost   → Acc {m_boosted['accuracy']:.3f}  LogLoss {m_boosted['log_loss']:.3f}  "
          f"F1 {m_boosted['f1_macro']:.3f}")
    print(f"  Shipping with draw_boost=1.0 (raw probs) — toggle via predict API.")
    print("\n=== Classification report (blend, no boost) ===")
    print(classification_report(y_te, p_blend_te.argmax(axis=1),
                                target_names=["Home", "Draw", "Away"]))

    draw_boost = 1.0  # ship the model with boost disabled

    # 5. Poisson --------------------------------------------------------------
    print("=== Poisson regressors (XGBoost count:poisson) ===")
    poisson_home, poisson_away = train_poisson(train, val, w_tr_reg)
    home_pred = poisson_home.predict(X_te)
    away_pred = poisson_away.predict(X_te)
    m_poisson = {
        "mae_home_goals": float(mean_absolute_error(test["home_score"], home_pred)),
        "mae_away_goals": float(mean_absolute_error(test["away_score"], away_pred)),
    }
    print(f"  MAE home goals: {m_poisson['mae_home_goals']:.3f}  ·  "
          f"MAE away goals: {m_poisson['mae_away_goals']:.3f}")

    # 6. Snapshot latest team state ------------------------------------------
    elo_latest: dict[str, float] = {}
    att_latest: dict[str, float] = {}
    def_latest: dict[str, float] = {}
    form_latest: dict[str, dict[str, float]] = {}
    for row in df.sort_values("date").itertuples(index=False):
        elo_latest[row.home_team] = row.home_elo
        elo_latest[row.away_team] = row.away_elo
        att_latest[row.home_team] = row.home_att
        att_latest[row.away_team] = row.away_att
        def_latest[row.home_team] = row.home_def
        def_latest[row.away_team] = row.away_def
        form_latest[row.home_team] = {
            "gf5": row.home_gf_last5, "ga5": row.home_ga_last5, "pts5": row.home_pts_last5,
            "gf10": row.home_gf_last10, "ga10": row.home_ga_last10, "pts10": row.home_pts_last10,
            "form_deriv": row.home_form_deriv,
            "streak_unbeaten": row.home_streak_unbeaten,
            "streak_wins": row.home_streak_wins,
            "matches_30d": row.home_matches_30d,
        }
        form_latest[row.away_team] = {
            "gf5": row.away_gf_last5, "ga5": row.away_ga_last5, "pts5": row.away_pts_last5,
            "gf10": row.away_gf_last10, "ga10": row.away_ga_last10, "pts10": row.away_pts_last10,
            "form_deriv": row.away_form_deriv,
            "streak_unbeaten": row.away_streak_unbeaten,
            "streak_wins": row.away_streak_wins,
            "matches_30d": row.away_matches_30d,
        }

    # --- Save artifacts -----------------------------------------------------
    artifacts = {
        "ensemble": {
            "models": [xgb_clf, lgb_clf],
            "weights": [w_xgb, 1 - w_xgb],
            "draw_boost": draw_boost,
            "optimal_draw_boost": optimal_boost,  # for the toggle
        },
        # Back-compat: some callers still expect .classifier
        "classifier": xgb_clf,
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
        "xgb": m_xgb,
        "lgb": m_lgb,
        "blend": m_blend,
        "blend_draw_boosted": m_boosted,
        "poisson": m_poisson,
        "blend_weight_xgb": w_xgb,
        "draw_boost": draw_boost,
        "test_from": "2023-01-01",
        "test_n": int(len(test)),
    }
    (MODELS / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"\n→ Saved model.joblib and metrics.json ({len(elo_latest)} teams cached)")


if __name__ == "__main__":
    main()
