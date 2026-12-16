"""
Train the XGBoost + LightGBM ensemble + Poisson pair for one league.

  python -m club.train --league E0     # Premier League (default)
  python -m club.train --league SP1    # La Liga
  python -m club.train                 # trains ALL leagues sequentially
"""
from __future__ import annotations

import argparse
import json
import warnings
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, classification_report, f1_score, log_loss, mean_absolute_error
import xgboost as xgb

from club.build_features import TEAM_STATE_FILE
from club.leagues import all_codes, league_data_dir, league_info, league_models_dir

warnings.filterwarnings("ignore", category=UserWarning)

ROOT = Path(__file__).resolve().parent

FEATURE_COLS = [
    "home_elo", "away_elo", "elo_diff",
    "market_elo_diff",
    "home_att", "away_att", "home_def", "away_def",
    "att_diff", "def_diff", "exp_goals_home", "exp_goals_away",
    "home_gf_last5", "home_ga_last5", "home_pts_last5",
    "away_gf_last5", "away_ga_last5", "away_pts_last5",
    "home_gf_last10", "home_ga_last10", "home_pts_last10",
    "away_gf_last10", "away_ga_last10", "away_pts_last10",
    # xG proxy — massive predictive value ("who's creating chances")
    "home_xg_last5", "home_xga_last5", "home_xg_last10", "home_xga_last10",
    "away_xg_last5", "away_xga_last5", "away_xg_last10", "away_xga_last10",
    "xg_diff5", "xga_diff5", "xg_net5",
    "home_sot_last5", "home_sot_opp_last5",
    "away_sot_last5", "away_sot_opp_last5",
    "home_days_rest", "away_days_rest", "rest_diff",
    "home_form_deriv", "away_form_deriv", "form_deriv_diff",
    "home_streak_unbeaten", "away_streak_unbeaten", "streak_unbeaten_diff",
    "home_streak_wins", "away_streak_wins",
    "home_matches_21d", "away_matches_21d", "matches_21d_diff",
    "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
    # h2h_home_pts removed 2026-11-19: dropping it improved held-out log loss
    # on two holdouts (-0.0010, -0.0012; CIs below zero), and the live path
    # only ever fed it a 1.5 constant. reports/model-inputs-trial-2026-11-19.md
]
BOOK_COLS = ["b365_p_home", "b365_p_draw", "b365_p_away"]

# Auxiliary Poisson targets. Train regressors when the columns exist
# (European leagues have them; MLS/BRA/etc. don't). Predictions surface as
# HT result / HT-FT / Corners O-U / Cards O-U markets in the pool.
AUX_POISSON_TARGETS = {
    "poisson_ht_home":    "HTHG",
    "poisson_ht_away":    "HTAG",
    "poisson_corners_h":  "HC",
    "poisson_corners_a":  "AC",
    "poisson_cards_h":    "HY",
    "poisson_cards_a":    "AY",
}

RECENCY_HALF_LIFE_YEARS = 4.0
LATEST_DATE = pd.Timestamp.now()

DEFAULT_XGB = {"n_estimators": 800, "max_depth": 4, "learning_rate": 0.04,
               "subsample": 0.85, "colsample_bytree": 0.85, "min_child_weight": 3,
               "reg_alpha": 0.0, "reg_lambda": 1.0}
DEFAULT_LGB = {"n_estimators": 800, "num_leaves": 31, "learning_rate": 0.04,
               "feature_fraction": 0.85, "bagging_fraction": 0.85, "bagging_freq": 4,
               "min_child_samples": 20, "reg_alpha": 0.0, "reg_lambda": 1.0}


def _recency(df):
    years = (LATEST_DATE - df["Date"]).dt.days / 365.25
    return (0.5 ** (years / RECENCY_HALF_LIFE_YEARS)).clip(lower=0.05).values


def make_sample_weights(df):
    return _recency(df)


def load_tuned_params(models_dir: Path) -> tuple[dict, dict]:
    xgb_p, lgb_p = dict(DEFAULT_XGB), dict(DEFAULT_LGB)
    best = models_dir / "best_params.json"
    if best.exists():
        blob = json.loads(best.read_text())
        xgb_p.update(blob.get("xgb", {}))
        lgb_p.update(blob.get("lgb", {}))
        print(f"  Loaded tuned params from {best.name}")
    else:
        print("  Using default hyperparams")
    return xgb_p, lgb_p


def train_xgb(X_tr, y_tr, w_tr, X_v, y_v, params):
    m = xgb.XGBClassifier(**params, objective="multi:softprob", num_class=3,
                          eval_metric="mlogloss", early_stopping_rounds=50,
                          random_state=42, tree_method="hist")
    m.fit(X_tr, y_tr, sample_weight=w_tr, eval_set=[(X_v, y_v)], verbose=False)
    return m


def train_lgb(X_tr, y_tr, w_tr, X_v, y_v, params):
    m = lgb.LGBMClassifier(**params, objective="multiclass", num_class=3,
                           random_state=42, n_jobs=-1, verbose=-1)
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


def train_poisson(train, val, w_tr, feature_cols=None):
    cols = feature_cols or FEATURE_COLS
    kwargs = dict(n_estimators=500, max_depth=4, learning_rate=0.04,
                  subsample=0.85, colsample_bytree=0.85, min_child_weight=3,
                  objective="count:poisson", eval_metric="poisson-nloglik",
                  early_stopping_rounds=40, random_state=42, tree_method="hist")
    home = xgb.XGBRegressor(**kwargs)
    home.fit(train[cols], train["FTHG"], sample_weight=w_tr,
             eval_set=[(val[cols], val["FTHG"])], verbose=False)
    away = xgb.XGBRegressor(**kwargs)
    away.fit(train[cols], train["FTAG"], sample_weight=w_tr,
             eval_set=[(val[cols], val["FTAG"])], verbose=False)
    return home, away


def fit_dixon_coles_rho(lam_h, lam_a, x, y,
                        grid=np.linspace(-0.20, 0.05, 26)) -> float:
    """Fit the Dixon–Coles low-score dependency rho by maximising the DC
    log-likelihood of observed scorelines given the Poisson goal expectations.
    Only the four low-score cells depend on rho, so a 1-D grid search is ample.
    Stored on the artifact and read back by `predict._assemble_prediction`."""
    from scipy.stats import poisson as _pois
    lam_h = np.clip(np.asarray(lam_h, dtype=float), 0.05, None)
    lam_a = np.clip(np.asarray(lam_a, dtype=float), 0.05, None)
    x = np.asarray(x); y = np.asarray(y)
    base = _pois.logpmf(x, lam_h) + _pois.logpmf(y, lam_a)  # rho-independent
    best_rho, best_ll = 0.0, -np.inf
    for rho in grid:
        tau = np.ones_like(lam_h)
        m00 = (x == 0) & (y == 0); tau[m00] = 1.0 - lam_h[m00] * lam_a[m00] * rho
        m01 = (x == 0) & (y == 1); tau[m01] = 1.0 + lam_h[m01] * rho
        m10 = (x == 1) & (y == 0); tau[m10] = 1.0 + lam_a[m10] * rho
        m11 = (x == 1) & (y == 1); tau[m11] = 1.0 - rho
        if np.any(tau <= 0):
            continue
        ll = float(np.sum(base + np.log(tau)))
        if ll > best_ll:
            best_ll, best_rho = ll, float(rho)
    return best_rho


def eval_probs(probs, y):
    preds = probs.argmax(axis=1)
    return {
        "accuracy": float(accuracy_score(y, preds)),
        "log_loss": float(log_loss(y, probs, labels=[0, 1, 2])),
        "f1_macro": float(f1_score(y, preds, average="macro")),
    }


def bookmaker_metrics(test):
    sub = test.dropna(subset=BOOK_COLS)
    if sub.empty:
        return {"note": "no B365 in test"}
    probs = sub[BOOK_COLS].values
    return {**eval_probs(probs, sub["target"].values), "n": int(len(sub))}


def _last_row_snapshot(df: pd.DataFrame) -> tuple[dict, dict, dict, dict]:
    """Fallback snapshot: each team's values from its last training row.

    Those are PRE-match values, so this omits every team's most recent
    result. Used only when build_features has not written the team state."""
    elo_latest, att_latest, def_latest = {}, {}, {}
    form_latest: dict = {}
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
            "xg5":   getattr(row, "home_xg_last5",   float(row.home_gf_last5)),
            "xga5":  getattr(row, "home_xga_last5",  float(row.home_ga_last5)),
            "xg10":  getattr(row, "home_xg_last10",  float(row.home_gf_last10)),
            "xga10": getattr(row, "home_xga_last10", float(row.home_ga_last10)),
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
            "xg5":   getattr(row, "away_xg_last5",   float(row.away_gf_last5)),
            "xga5":  getattr(row, "away_xga_last5",  float(row.away_ga_last5)),
            "xg10":  getattr(row, "away_xg_last10",  float(row.away_gf_last10)),
            "xga10": getattr(row, "away_xga_last10", float(row.away_ga_last10)),
            "form_deriv": row.away_form_deriv,
            "streak_unbeaten": row.away_streak_unbeaten,
            "streak_wins": row.away_streak_wins,
            "matches_21d": row.away_matches_21d,
        }
    return elo_latest, att_latest, def_latest, form_latest


def team_snapshot(df: pd.DataFrame, data_dir: Path) -> tuple[dict, dict, dict, dict]:
    """Elo, attack, defence and form going into each team's next match.

    Read from the team state build_features writes beside processed.parquet
    (next_match_state), limited to the teams in the training frame so the
    model's known-team list is unchanged."""
    path = data_dir / TEAM_STATE_FILE
    teams = set(df["HomeTeam"]) | set(df["AwayTeam"])
    built_through = str(pd.Timestamp(df["Date"].max()).date())
    state = None
    if path.exists():
        with open(path) as fh:
            state = json.load(fh)
        if state.get("last_date") != built_through:
            print(f"  ! {TEAM_STATE_FILE} runs to {state.get('last_date')} but the "
                  f"training data to {built_through}; not using it")
            state = None
    else:
        print(f"  ! {TEAM_STATE_FILE} missing; run build_features")
    if state is None:
        print("  ! team snapshot falls back to each team's last pre-match row "
              "(omits its latest result)")
        return _last_row_snapshot(df)

    missing = sorted(t for t in teams if t not in state["elo"] or t not in state["form"])
    if missing:
        print(f"  ! {len(missing)} team(s) not in {TEAM_STATE_FILE}; "
              f"using their last pre-match row: {', '.join(missing[:5])}")
        fallback = _last_row_snapshot(df)
    out: tuple[dict, dict, dict, dict] = ({}, {}, {}, {})
    for t in sorted(teams):
        if t in missing:
            for i in range(4):
                out[i][t] = fallback[i][t]
            continue
        out[0][t] = state["elo"][t]
        out[1][t] = state["att"][t]
        out[2][t] = state["def"][t]
        out[3][t] = state["form"][t]
    return out


def train_league(code: str) -> bool:
    info = league_info(code)
    data_dir = league_data_dir(code, ROOT)
    models_dir = league_models_dir(code, ROOT)
    models_dir.mkdir(parents=True, exist_ok=True)

    processed = data_dir / "processed.parquet"
    if not processed.exists():
        print(f"  ! {processed.name} missing — run build_features first.")
        return

    print(f"\n=== {info['flag']} {info['name']} ({code}) ===")
    df = pd.read_parquet(processed)
    print(f"  {len(df):,} matches  ·  {df['Date'].min().date()} → {df['Date'].max().date()}")

    # Split by ordering the seasons that ACTUALLY exist chronologically, then
    # taking the last one as test, the previous one as val, everything earlier
    # as train. Works for any format ("2023-2024", "2023/2024", "2024") and
    # for leagues like ARG whose season labels switched format mid-history.
    def _season_sort_key(s: str) -> tuple[int, int]:
        # First 4 chars are always the start year; tie-break by suffix so that
        # e.g. "2024/2025" sorts after "2024" (Apertura vs full-year overlap).
        head = s[:4]
        try:
            y = int(head)
        except ValueError:
            y = 0
        return (y, len(s))

    seasons_sorted = sorted(df["season"].astype(str).unique(), key=_season_sort_key)
    if len(seasons_sorted) < 4:
        print(f"  ! Only {len(seasons_sorted)} season(s) — can't do train/val/test split")
        return False
    test_seasons  = seasons_sorted[-2:]          # last 2 seasons = test (current + prior)
    val_seasons   = seasons_sorted[-3:-2]        # 3rd from newest = val
    train_seasons = seasons_sorted[:-3]          # everything earlier = train
    train = df[df["season"].astype(str).isin(train_seasons)].copy()
    val   = df[df["season"].astype(str).isin(val_seasons)].copy()
    test  = df[df["season"].astype(str).isin(test_seasons)].copy()
    print(f"  seasons: train {train_seasons[0]}..{train_seasons[-1]}  "
          f"val {val_seasons[0]}  test {test_seasons[0]}..{test_seasons[-1]}")
    print(f"  train={len(train):,}  val={len(val):,}  test={len(test):,}")

    w_tr = make_sample_weights(train)
    xgb_params, lgb_params = load_tuned_params(models_dir)

    # Some leagues (MLS) come from a data source without shots-on-target stats,
    # so their processed.parquet has fewer columns. Trim FEATURE_COLS to what's
    # actually present — the model then trains on that reduced set. `predict.py`
    # reads `feature_cols` back from the saved artifact so inference matches.
    feature_cols = [c for c in FEATURE_COLS if c in df.columns]
    missing = [c for c in FEATURE_COLS if c not in df.columns]
    if missing:
        print(f"  ⚠ skipping {len(missing)} missing feature(s): {missing}")

    X_tr, y_tr = train[feature_cols], train["target"].values
    X_v, y_v = val[feature_cols], val["target"].values
    X_te, y_te = test[feature_cols], test["target"].values

    book = bookmaker_metrics(test)
    if "accuracy" in book:
        print(f"  Book: Acc {book['accuracy']:.3f}  LogLoss {book['log_loss']:.3f}")

    xgb_clf = train_xgb(X_tr, y_tr, w_tr, X_v, y_v, xgb_params)
    lgb_clf = train_lgb(X_tr, y_tr, w_tr, X_v, y_v, lgb_params)
    p_xgb_te = xgb_clf.predict_proba(X_te)
    p_lgb_te = lgb_clf.predict_proba(X_te)
    p_xgb_v = xgb_clf.predict_proba(X_v)
    p_lgb_v = lgb_clf.predict_proba(X_v)
    m_xgb = eval_probs(p_xgb_te, y_te)
    m_lgb = eval_probs(p_lgb_te, y_te)
    w_xgb = find_blend_weight(p_xgb_v, p_lgb_v, y_v)
    p_blend_te = blend_probs(p_xgb_te, p_lgb_te, w_xgb)
    m_blend = eval_probs(p_blend_te, y_te)
    p_blend_v = blend_probs(p_xgb_v, p_lgb_v, w_xgb)
    optimal_boost = find_draw_boost(p_blend_v, y_v)
    print(f"  XGB   Acc {m_xgb['accuracy']:.3f}  LogLoss {m_xgb['log_loss']:.3f}")
    print(f"  LGB   Acc {m_lgb['accuracy']:.3f}  LogLoss {m_lgb['log_loss']:.3f}")
    print(f"  Blend Acc {m_blend['accuracy']:.3f}  LogLoss {m_blend['log_loss']:.3f}  "
          f"(XGB {w_xgb:.2f}) · optional draw boost {optimal_boost:.2f}")

    poisson_home, poisson_away = train_poisson(train, val, w_tr, feature_cols=feature_cols)
    m_poisson = {
        "mae_home_goals": float(mean_absolute_error(test["FTHG"], poisson_home.predict(X_te))),
        "mae_away_goals": float(mean_absolute_error(test["FTAG"], poisson_away.predict(X_te))),
    }
    print(f"  Poisson MAE home {m_poisson['mae_home_goals']:.2f} / away {m_poisson['mae_away_goals']:.2f}")

    # ---- Dixon–Coles rho (fit on train, applied to the FT score grid) ----
    dc_rho = fit_dixon_coles_rho(
        poisson_home.predict(X_tr), poisson_away.predict(X_tr),
        train["FTHG"].values, train["FTAG"].values,
    )
    print(f"  Dixon–Coles rho {dc_rho:+.3f}")

    # ---- Auxiliary Poisson regressors — HT goals, corners, cards ----
    # These enable the HT result / HT-FT / Corners O-U / Cards O-U markets.
    # Only trainable on leagues whose raw data source includes the columns
    # (European leagues via football-data.co.uk). MLS/BRA/etc. get skipped.
    aux_models: dict = {}
    aux_metrics: dict = {}
    for name, target_col in AUX_POISSON_TARGETS.items():
        if target_col not in df.columns or df[target_col].isna().all():
            continue
        try:
            train_c = train.dropna(subset=[target_col])
            val_c   = val.dropna(subset=[target_col])
            if len(train_c) < 200 or len(val_c) < 20:
                continue
            w_tr_c = make_sample_weights(train_c)
            aux_model = xgb.XGBRegressor(
                n_estimators=400, max_depth=4, learning_rate=0.05,
                subsample=0.85, colsample_bytree=0.85, min_child_weight=3,
                objective="count:poisson", eval_metric="poisson-nloglik",
                early_stopping_rounds=30, random_state=42, tree_method="hist",
            )
            aux_model.fit(
                train_c[feature_cols], train_c[target_col].astype(float),
                sample_weight=w_tr_c,
                eval_set=[(val_c[feature_cols], val_c[target_col].astype(float))],
                verbose=False,
            )
            aux_models[name] = aux_model
            test_c = test.dropna(subset=[target_col])
            if len(test_c) > 0:
                mae = float(mean_absolute_error(
                    test_c[target_col].astype(float),
                    aux_model.predict(test_c[feature_cols]),
                ))
                aux_metrics[name] = {"mae": mae}
                print(f"  Aux {name:20} MAE {mae:.2f}")
        except Exception as e:
            print(f"  ! aux {name} failed: {e}")

    # ---- Probability calibration (temperature scaling) ----
    # XGBoost / LightGBM outputs are often over-confident. Isotonic per-class
    # overfits small val sets (tried it — every league regressed test log-loss
    # by +0.05 to +0.64). Temperature scaling is one scalar T that reshapes
    # confidence via  p_new = softmax(log(p)/T), so T>1 flattens over-confident
    # peaks and T<1 sharpens under-confident ones. Fits on val by minimising
    # log-loss over a 1-D grid, guarded by a val-loss improvement check.
    calibrator = None
    if len(val) >= 100:
        try:
            log_p_v = np.log(np.clip(p_blend_v, 1e-9, 1.0))
            log_p_te = np.log(np.clip(p_blend_te, 1e-9, 1.0))

            def _apply_T(log_p, T):
                z = log_p / T
                z -= z.max(axis=1, keepdims=True)
                e = np.exp(z)
                return e / e.sum(axis=1, keepdims=True)

            best_T, best_ll = 1.0, log_loss(y_v, p_blend_v, labels=[0, 1, 2])
            for T in np.linspace(0.5, 3.0, 51):
                ll = log_loss(y_v, _apply_T(log_p_v, T), labels=[0, 1, 2])
                if ll < best_ll:
                    best_ll, best_T = float(ll), float(T)

            # Keep/discard is decided on VAL only.
            #
            # This previously read test log-loss to decide whether to ship the
            # calibrator ("doesn't regress test log-loss by more than 1%").
            # Fitting T on val and then selecting on test is model-selection
            # leakage: the test set stops being a clean holdout and every
            # reported test metric is optimistically biased. The choice of
            # temperature scaling over isotonic was made the same way.
            #
            # The val improvement is the honest criterion, with a small margin
            # so we don't ship a calibrator for a rounding-error gain. Test
            # numbers are still printed — but only ever as a report, never as
            # an input to the decision.
            val_gain = log_loss(y_v, p_blend_v, labels=[0, 1, 2]) - best_ll
            if abs(best_T - 1.0) > 1e-6 and val_gain > max(1e-4, 0.001 * best_ll):
                calibrator = {"temperature": best_T}
                m_cal = eval_probs(_apply_T(log_p_te, best_T), y_te)
                print(f"  Calibrated T={best_T:.2f}  (val log-loss {val_gain:+.4f})  "
                      f"→ test Acc {m_cal['accuracy']:.3f} LogLoss {m_cal['log_loss']:.3f} "
                      f"[reported only, not used to decide]")
            else:
                print(f"  Calibration skipped — best T={best_T:.2f} gains only "
                      f"{val_gain:+.4f} log-loss on val")
        except Exception as e:
            print(f"  ! calibration failed: {e}")
            calibrator = None

    # Team-state snapshot
    elo_latest, att_latest, def_latest, form_latest = team_snapshot(df, data_dir)

    artifacts = {
        "ensemble": {"models": [xgb_clf, lgb_clf], "weights": [w_xgb, 1 - w_xgb],
                     "draw_boost": 1.0, "optimal_draw_boost": optimal_boost},
        "classifier": xgb_clf,
        "poisson_home": poisson_home, "poisson_away": poisson_away,
        "aux_poisson": aux_models,   # HT / corners / cards regressors (may be empty for non-European leagues)
        "calibrator": calibrator,    # isotonic per-class calibrator (or None if val set too small)
        "dixon_coles_rho": dc_rho,   # low-score dependency correction for the FT score grid
        "feature_cols": feature_cols,
        "elo_latest": elo_latest, "att_latest": att_latest, "def_latest": def_latest,
        "form_latest": form_latest,
        "teams": sorted(elo_latest.keys()),
        "league_code": code, "league_name": info["name"],
        # Deterministic provenance for the guarded learning loop. This is a
        # data cutoff, not wall-clock time, so rebuilding identical input does
        # not create a meaningless binary artifact change.
        "training_data_cutoff": df["Date"].max().isoformat(),
        "training_rows": int(len(df)),
    }
    joblib.dump(artifacts, models_dir / "model.joblib")

    metrics = {
        "league_code": code, "league_name": info["name"],
        "bookmaker_baseline": book,
        "xgb": m_xgb, "lgb": m_lgb, "blend": m_blend,
        "poisson": m_poisson,
        "aux_poisson": aux_metrics,
        "blend_weight_xgb": w_xgb,
        "optimal_draw_boost": optimal_boost,
        "dixon_coles_rho": dc_rho,
        "calibrated": bool(calibrator),
        "test_seasons": sorted(test["season"].unique().tolist()),
        "test_n": int(len(test)),
        "training_data_cutoff": df["Date"].max().isoformat(),
        "training_rows": int(len(df)),
    }
    (models_dir / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"  → saved {models_dir.relative_to(ROOT)}/model.joblib ({len(elo_latest)} teams)")
    return True


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--league", default=None)
    p.add_argument(
        "--strict",
        action="store_true",
        help="exit non-zero if any requested league fails or cannot be trained",
    )
    args = p.parse_args()
    codes = [args.league] if args.league else all_codes()
    failures: list[str] = []
    for c in codes:
        try:
            if not train_league(c):
                failures.append(c)
        except Exception as e:
            print(f"  ! {c}: {e}")
            failures.append(c)
    if failures and args.strict:
        print(f"\nTraining failed for {len(failures)} league(s): {', '.join(failures)}")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
