"""
Time-ordered holdout trial of candidate model inputs.

  python -m club.feature_trials --out reports/feature_trials_2026-11
  python -m club.feature_trials --leagues E0,SP1 --out /tmp/x

Written for the 19 Nov 2026 tester feedback (rest days and fixture congestion,
coach changes, playing style, corners). It never writes a model artefact. It
retrains the 1X2 ensemble, the goals Poisson pair and the corners regressors
IN MEMORY, with the same split, hyperparameters, early stopping and
temperature-scaling rule as `club.train`, once per variant, and scores every
variant on the same held-out rows.

Split (identical to club.train): seasons ordered by start year; the last two
are TEST, the third-newest is VAL (early stopping, blend weight, temperature,
dispersion), everything older is TRAIN. Every input feature is a shift(1)
rolling value or a pre-match rating, so a test row carries only information
available before its kickoff.

The ship rule was fixed before any result was seen:

  1X2 / goals candidate ships only if, pooled over all leagues,
    - the paired, date-clustered bootstrap 95% CI of delta log loss is wholly < 0,
    - delta Brier <= 0,
    - expected calibration error does not rise by more than 0.002, and
    - the improvement is larger than the seed-noise floor (baseline retrained
      with a different random seed against baseline).

  Corners O/U is released only if, pooled, for each of O8.5 / O9.5 / O10.5
    - Brier skill against the holdout base rate (the bar club.backtest_aux_markets
      uses) is > 0 with the bootstrap 95% CI lower bound > 0, and
    - no 10%-wide probability bin with n >= 200 is overconfident by more than
      3 percentage points (predicted minus actual).
"""
from __future__ import annotations

import argparse
import json
import time
import warnings
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
import xgboost as xgb
from scipy.special import gammaln
from scipy.stats import nbinom, poisson
from sklearn.metrics import log_loss

from club.leagues import all_codes
from club.predict import _score_grid
from club.train import (
    DEFAULT_LGB,
    DEFAULT_XGB,
    FEATURE_COLS,
    blend_probs,
    find_blend_weight,
    fit_dixon_coles_rho,
    make_sample_weights,
)

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parent

REST_COLS = ["home_days_rest", "away_days_rest", "rest_diff",
             "home_matches_21d", "away_matches_21d", "matches_21d_diff"]
CONGESTION_14D = ["home_matches_14d", "away_matches_14d", "matches_14d_diff"]
CORNER_STYLE = [
    "home_corners_last5", "home_corners_opp_last5",
    "away_corners_last5", "away_corners_opp_last5",
    "home_corners_last10", "home_corners_opp_last10",
    "away_corners_last10", "away_corners_opp_last10",
    "corners_exp_home", "corners_exp_away", "corners_exp_total",
]
CORNER_LINES = (8.5, 9.5, 10.5)
# What club.predict._row feeds the live model for every fixture today.
LIVE_CONSTANTS = {"home_days_rest": 4.0, "away_days_rest": 4.0, "rest_diff": 0.0,
                  "h2h_home_pts": 1.5}


# ---------------------------------------------------------------------------
# Data
# ---------------------------------------------------------------------------
def _season_key(s: str) -> tuple[int, int]:
    try:
        return (int(s[:4]), len(s))
    except ValueError:
        return (0, len(s))


def _team_log(df: pd.DataFrame) -> pd.DataFrame:
    """One row per (team, match), in kickoff order, for rolling features."""
    cols = ["Date", "HomeTeam", "AwayTeam"]
    has_c = "HC" in df.columns
    h = df[cols + (["HC", "AC"] if has_c else [])].copy()
    h["team"], h["side"] = h["HomeTeam"], "home"
    a = df[cols + (["HC", "AC"] if has_c else [])].copy()
    a["team"], a["side"] = a["AwayTeam"], "away"
    if has_c:
        h["corn"], h["corn_opp"] = h["HC"], h["AC"]
        a["corn"], a["corn_opp"] = a["AC"], a["HC"]
    h["row"] = df.index
    a["row"] = df.index
    log = pd.concat([h, a], ignore_index=True)
    return log.sort_values(["team", "Date", "row"], kind="stable").reset_index(drop=True)


def add_candidate_features(df: pd.DataFrame) -> pd.DataFrame:
    """Adds the 14-day congestion count and the corner-style rolling features.
    Every value uses strictly earlier matches only (shift(1) / prior dates)."""
    df = df.sort_values("Date", kind="stable").reset_index(drop=True)
    log = _team_log(df)
    g = log.groupby("team", group_keys=False)

    def _count_prior(dates: pd.Series, days: int) -> pd.Series:
        d = dates.values.astype("datetime64[D]")
        lo = np.searchsorted(d, d - np.timedelta64(days, "D"), side="left")
        here = np.searchsorted(d, d, side="left")      # matches strictly before today
        return pd.Series(here - lo, index=dates.index)

    log["matches_14d"] = g["Date"].apply(lambda s: _count_prior(s, 14))
    if "corn" in log.columns:
        for n in (10,):
            log[f"corners_last{n}"] = g["corn"].apply(
                lambda s: s.shift(1).rolling(n, min_periods=1).mean())
            log[f"corners_opp_last{n}"] = g["corn_opp"].apply(
                lambda s: s.shift(1).rolling(n, min_periods=1).mean())

    for side in ("home", "away"):
        part = log[log["side"] == side].set_index("row")
        df[f"{side}_matches_14d"] = part["matches_14d"].reindex(df.index).values
        if "corn" in log.columns:
            for c in ("corners_last10", "corners_opp_last10"):
                df[f"{side}_{c}"] = part[c].reindex(df.index).values
    df["matches_14d_diff"] = df["home_matches_14d"] - df["away_matches_14d"]
    if "HC" in df.columns:
        df["league_corners_recent"] = _league_level(df, 150)
    if "home_corners_last5" in df.columns:
        df["corners_exp_home"] = (df["home_corners_last5"] + df["away_corners_opp_last5"]) / 2
        df["corners_exp_away"] = (df["away_corners_last5"] + df["home_corners_opp_last5"]) / 2
        df["corners_exp_total"] = df["corners_exp_home"] + df["corners_exp_away"]
    return df


def _league_level(df: pd.DataFrame, window: int) -> np.ndarray:
    """Mean total corners over the last `window` league matches played on an
    EARLIER date (same-day results are not known at kickoff)."""
    tot = (df["HC"] + df["AC"]).to_numpy(dtype=float)
    ok = ~np.isnan(tot)
    cs = np.concatenate([[0.0], np.cumsum(np.where(ok, tot, 0.0))])
    cn = np.concatenate([[0], np.cumsum(ok)])
    d = df["Date"].to_numpy()
    first = np.searchsorted(d, d, side="left")          # rows strictly before this date
    out = np.full(len(df), np.nan)
    for i, end in enumerate(first):
        lo = np.searchsorted(cn, cn[end] - window, side="left") if cn[end] > window else 0
        n = cn[end] - cn[lo]
        if n >= 30:
            out[i] = (cs[end] - cs[lo]) / n
    return out


def fit_corners_glm(tr, va):
    """EXPLORATORY (designed after the primary holdout showed a level bias):
    Poisson GLM for total corners on log team corner rates, the league's recent
    corner level and the absolute Elo gap. Log-linear, so it follows level
    drift instead of saturating the way trees do."""
    from sklearn.linear_model import PoissonRegressor

    t = tr.dropna(subset=["HC", "AC", "league_corners_recent"])
    fill = float(t["league_corners_recent"].median())   # training statistic only

    def X(f):
        lvl = f["league_corners_recent"].fillna(fill)
        exp_t = f["corners_exp_total"].fillna(lvl)
        return np.column_stack([np.log(exp_t.clip(lower=3)), np.log(lvl.clip(lower=3)),
                                f["elo_diff"].abs() / 400.0])
    m = PoissonRegressor(alpha=1e-4, max_iter=500)
    m.fit(X(t), (t["HC"] + t["AC"]).to_numpy(), sample_weight=make_sample_weights(t))
    return lambda f: np.clip(m.predict(X(f)), 3.0, None)


def split(df: pd.DataFrame, offset: int = 0):
    """club.train's split. `offset` drops the newest N seasons first, giving an
    earlier holdout for confirming a result that was designed after looking at
    the primary one."""
    seasons = sorted(df["season"].astype(str).unique(), key=_season_key)
    if offset:
        seasons = seasons[:-offset]
        df = df[df["season"].astype(str).isin(seasons)]
    if len(seasons) < 4:
        return None
    s = df["season"].astype(str)
    return (df[s.isin(seasons[:-3])].copy(), df[s.isin(seasons[-3:-2])].copy(),
            df[s.isin(seasons[-2:])].copy(), seasons)


def load_params(models_root: Path, code: str) -> tuple[dict, dict]:
    xp, lp = dict(DEFAULT_XGB), dict(DEFAULT_LGB)
    best = models_root / code / "best_params.json"
    if best.exists():
        blob = json.loads(best.read_text())
        xp.update(blob.get("xgb", {}))
        lp.update(blob.get("lgb", {}))
    return xp, lp


# ---------------------------------------------------------------------------
# Models — same settings as club.train, with the seed exposed for the noise floor
# ---------------------------------------------------------------------------
def _temperature(p_v, y_v):
    """club.train's rule: grid-fit T on val, keep it only if val log loss gains
    more than max(1e-4, 0.1%)."""
    def apply(p, T):
        z = np.log(np.clip(p, 1e-9, 1.0)) / T
        z -= z.max(axis=1, keepdims=True)
        e = np.exp(z)
        return e / e.sum(axis=1, keepdims=True)
    base = log_loss(y_v, p_v, labels=[0, 1, 2])
    best_T, best = 1.0, base
    for T in np.linspace(0.5, 3.0, 51):
        ll = log_loss(y_v, apply(p_v, T), labels=[0, 1, 2])
        if ll < best:
            best, best_T = float(ll), float(T)
    gain = base - best
    if abs(best_T - 1.0) > 1e-6 and gain > max(1e-4, 0.001 * best):
        return lambda p: apply(p, best_T), best_T
    return (lambda p: p), 1.0


def fit_1x2_and_goals(tr, va, te, cols, xp, lp, seed=42):
    w = make_sample_weights(tr)
    X_tr, y_tr = tr[cols], tr["target"].values
    X_v, y_v = va[cols], va["target"].values
    X_te = te[cols]
    mx = xgb.XGBClassifier(**xp, objective="multi:softprob", num_class=3,
                           eval_metric="mlogloss", early_stopping_rounds=50,
                           random_state=seed, tree_method="hist")
    mx.fit(X_tr, y_tr, sample_weight=w, eval_set=[(X_v, y_v)], verbose=False)
    ml = lgb.LGBMClassifier(**lp, objective="multiclass", num_class=3,
                            random_state=seed, n_jobs=-1, verbose=-1)
    ml.fit(X_tr, y_tr, sample_weight=w, eval_set=[(X_v, y_v)],
           callbacks=[lgb.early_stopping(50, verbose=False)])
    wx = find_blend_weight(mx.predict_proba(X_v), ml.predict_proba(X_v), y_v)
    p_v = blend_probs(mx.predict_proba(X_v), ml.predict_proba(X_v), wx)
    cal, T = _temperature(p_v, y_v)

    kw = dict(n_estimators=500, max_depth=4, learning_rate=0.04, subsample=0.85,
              colsample_bytree=0.85, min_child_weight=3, objective="count:poisson",
              eval_metric="poisson-nloglik", early_stopping_rounds=40,
              random_state=seed, tree_method="hist")
    ph = xgb.XGBRegressor(**kw).fit(X_tr, tr["FTHG"], sample_weight=w,
                                    eval_set=[(X_v, va["FTHG"])], verbose=False)
    pa = xgb.XGBRegressor(**kw).fit(X_tr, tr["FTAG"], sample_weight=w,
                                    eval_set=[(X_v, va["FTAG"])], verbose=False)
    rho = fit_dixon_coles_rho(ph.predict(X_tr), pa.predict(X_tr),
                              tr["FTHG"].values, tr["FTAG"].values)

    def predict(frame: pd.DataFrame) -> dict:
        X = frame[cols]
        p = cal(blend_probs(mx.predict_proba(X), ml.predict_proba(X), wx))
        lh = np.clip(ph.predict(X), 0.05, None)
        la = np.clip(pa.predict(X), 0.05, None)
        o25 = np.array([_over25(a, b, rho) for a, b in zip(lh, la)])
        return {"p1x2": p, "o25": o25}

    return predict, {"blend_w_xgb": wx, "temperature": T, "rho": rho}


def _over25(lh, la, rho):
    g = _score_grid(float(lh), float(la), rho=rho)
    i, j = np.indices(g.shape)
    return float(g[(i + j) > 2].sum())


def fit_corners(tr, va, cols, seed=42):
    """The two aux regressors exactly as club.train trains them."""
    out = {}
    for name, col in (("h", "HC"), ("a", "AC")):
        tr_c, va_c = tr.dropna(subset=[col]), va.dropna(subset=[col])
        if len(tr_c) < 200 or len(va_c) < 20:
            return None
        m = xgb.XGBRegressor(n_estimators=400, max_depth=4, learning_rate=0.05,
                             subsample=0.85, colsample_bytree=0.85, min_child_weight=3,
                             objective="count:poisson", eval_metric="poisson-nloglik",
                             early_stopping_rounds=30, random_state=seed, tree_method="hist")
        m.fit(tr_c[cols], tr_c[col].astype(float), sample_weight=make_sample_weights(tr_c),
              eval_set=[(va_c[cols], va_c[col].astype(float))], verbose=False)
        out[name] = m
    return lambda f: (np.clip(out["h"].predict(f[cols]), 0.1, None)
                      + np.clip(out["a"].predict(f[cols]), 0.1, None))


def nb_logpmf(k, mu, alpha):
    """Negative binomial, var = mu + alpha*mu^2 (alpha -> 0 is Poisson)."""
    r = 1.0 / alpha
    return (gammaln(k + r) - gammaln(r) - gammaln(k + 1)
            + r * np.log(r / (r + mu)) + k * np.log(mu / (r + mu)))


def fit_alpha(mu_v, k_v) -> float:
    grid = np.concatenate([[1e-6], np.linspace(0.002, 0.08, 40)])
    ll = [np.sum(nb_logpmf(k_v, mu_v, a)) for a in grid]
    return float(grid[int(np.argmax(ll))])


def corner_over(mu, line, alpha):
    n = int(np.floor(line))
    if alpha <= 1e-5:
        return 1.0 - poisson.cdf(n, mu)
    r = 1.0 / alpha
    return 1.0 - nbinom.cdf(n, r, r / (r + mu))


# ---------------------------------------------------------------------------
# Per league
# ---------------------------------------------------------------------------
def run_league(code, data_root: Path, models_root: Path, offset: int = 0,
               corners_only: bool = False) -> pd.DataFrame | None:
    p = data_root / code / "processed.parquet"
    if not p.exists():
        return None
    df = add_candidate_features(pd.read_parquet(p))
    s = split(df, offset)
    if s is None:
        return None
    tr, va, te, seasons = s
    xp, lp = load_params(models_root, code)
    base_cols = [c for c in FEATURE_COLS if c in df.columns]
    out = te[["Date", "season", "HomeTeam", "AwayTeam", "target", "FTHG", "FTAG"]].copy()
    out["league"] = code
    info = {"league": code, "train": len(tr), "val": len(va), "test": len(te),
            "test_seasons": seasons[-2:]}

    variants = {
        "base": (base_cols, 42),
        "base_seed7": (base_cols, 7),
        "c1_congestion14": (base_cols + CONGESTION_14D, 42),
        "abl_no_rest": ([c for c in base_cols if c not in REST_COLS], 42),
        "abl_no_h2h": ([c for c in base_cols if c != "h2h_home_pts"], 42),
    }
    if corners_only:
        variants = {}
    for name, (cols, seed) in variants.items():
        pred, meta = fit_1x2_and_goals(tr, va, te, cols, xp, lp, seed=seed)
        r = pred(te)
        out[[f"{name}__pH", f"{name}__pD", f"{name}__pA"]] = r["p1x2"]
        out[f"{name}__o25"] = r["o25"]
        info[name] = meta
        if name == "base":
            # The same trained model, fed what club.predict._row feeds it live.
            for tag, consts in (("base_live_rest", {k: v for k, v in LIVE_CONSTANTS.items() if k != "h2h_home_pts"}),
                                ("base_live_h2h", {"h2h_home_pts": 1.5}),
                                ("base_live_all", LIVE_CONSTANTS)):
                te_l = te.copy()
                for k, v in consts.items():
                    if k in te_l.columns:
                        te_l[k] = v
                rl = pred(te_l)
                out[[f"{tag}__pH", f"{tag}__pD", f"{tag}__pA"]] = rl["p1x2"]
                out[f"{tag}__o25"] = rl["o25"]

    # Corners
    has_corners = "HC" in df.columns and te["HC"].notna().sum() >= 50 and "home_corners_last5" in df.columns
    if has_corners:
        out["corners_total"] = te["HC"] + te["AC"]
        va_c = va.dropna(subset=["HC", "AC"])
        for name, cols, seed in (("cbase", base_cols, 42), ("cbase_seed7", base_cols, 7),
                                 ("cstyle", base_cols + CORNER_STYLE, 42)):
            f = fit_corners(tr, va, cols, seed=seed)
            if f is None:
                continue
            mu_te = f(te)
            alpha = fit_alpha(f(va_c), (va_c["HC"] + va_c["AC"]).values)
            out[f"{name}__mu"] = mu_te
            info[f"{name}_alpha"] = alpha
            for line in CORNER_LINES:
                k = str(line).replace(".", "_")
                out[f"{name}_pois__o{k}"] = corner_over(mu_te, line, 0.0)
                out[f"{name}_nb__o{k}"] = corner_over(mu_te, line, alpha)
            out[f"{name}_pois__ll"] = nb_logpmf(out["corners_total"].values, mu_te, 1e-6)
            out[f"{name}_nb__ll"] = nb_logpmf(out["corners_total"].values, mu_te, max(alpha, 1e-6))
        g = fit_corners_glm(tr, va)
        mu_te = g(te)
        alpha = fit_alpha(g(va_c), (va_c["HC"] + va_c["AC"]).values)
        info["cglm_alpha"] = alpha
        out["cglm__mu"] = mu_te
        for line in CORNER_LINES:
            k = str(line).replace(".", "_")
            out[f"cglm_pois__o{k}"] = corner_over(mu_te, line, 0.0)
            out[f"cglm_nb__o{k}"] = corner_over(mu_te, line, alpha)
        out["cglm_pois__ll"] = nb_logpmf(out["corners_total"].values, mu_te, 1e-6)
        out["cglm_nb__ll"] = nb_logpmf(out["corners_total"].values, mu_te, max(alpha, 1e-6))
    out.attrs["info"] = info
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--leagues", default=None)
    ap.add_argument("--data-root", default=str(ROOT / "data"))
    ap.add_argument("--models-root", default=str(ROOT / "models"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--offset", type=int, default=0,
                    help="drop the newest N seasons first (earlier holdout)")
    ap.add_argument("--corners-only", action="store_true")
    a = ap.parse_args()
    codes = a.leagues.split(",") if a.leagues else all_codes()
    outdir = Path(a.out)
    outdir.mkdir(parents=True, exist_ok=True)
    infos = []
    for c in codes:
        t0 = time.time()
        try:
            r = run_league(c, Path(a.data_root), Path(a.models_root), a.offset, a.corners_only)
        except Exception as e:  # report and carry on; the summary lists it
            print(f"{c}: FAILED {e!r}", flush=True)
            infos.append({"league": c, "error": repr(e)})
            continue
        if r is None:
            print(f"{c}: skipped (no data / too few seasons)", flush=True)
            continue
        r.to_parquet(outdir / f"scores_{c}.parquet", index=False)
        infos.append(r.attrs["info"])
        print(f"{c}: {len(r)} test rows in {time.time() - t0:.0f}s", flush=True)
    (outdir / "run_info.json").write_text(json.dumps(infos, indent=1, default=str))




# ---------------------------------------------------------------------------
# Scoring and summary
# ---------------------------------------------------------------------------
ONE_X_TWO = ["base", "base_seed7", "c1_congestion14", "abl_no_rest", "abl_no_h2h",
             "base_live_rest", "base_live_h2h", "base_live_all"]
CORNER_VARIANTS = ["cbase_pois", "cbase_nb", "cbase_seed7_pois", "cstyle_pois", "cstyle_nb",
                   "cglm_pois", "cglm_nb"]
N_BOOT = 2000


def _per_match_1x2(df: pd.DataFrame, v: str) -> pd.DataFrame:
    P = df[[f"{v}__pH", f"{v}__pD", f"{v}__pA"]].to_numpy()
    Y = np.eye(3)[df["target"].astype(int).to_numpy()]
    o25 = df[f"{v}__o25"].to_numpy()
    y25 = ((df["FTHG"] + df["FTAG"]) > 2).astype(float).to_numpy()
    return pd.DataFrame({
        "ll": -np.log(np.clip((P * Y).sum(1), 1e-12, 1)),
        "brier": ((P - Y) ** 2).sum(1),
        "acc": (P.argmax(1) == Y.argmax(1)).astype(float),
        "o25_ll": -(y25 * np.log(np.clip(o25, 1e-12, 1)) + (1 - y25) * np.log(np.clip(1 - o25, 1e-12, 1))),
        "o25_brier": (o25 - y25) ** 2,
    }, index=df.index)


def _ece_1x2(df: pd.DataFrame, v: str) -> tuple[float, pd.DataFrame]:
    p = df[[f"{v}__pH", f"{v}__pD", f"{v}__pA"]].to_numpy().ravel()
    y = np.eye(3)[df["target"].astype(int).to_numpy()].ravel()
    return _bins(p, y)


def _bins(p, y, width=0.1):
    edges = np.arange(0, 1 + 1e-9, width)
    idx = np.clip(np.digitize(p, edges) - 1, 0, len(edges) - 2)
    rows, ece = [], 0.0
    for b in range(len(edges) - 1):
        m = idx == b
        if not m.any():
            continue
        gap = float(p[m].mean() - y[m].mean())
        ece += m.sum() / len(p) * abs(gap)
        rows.append({"bin": f"{edges[b]:.1f}-{edges[b + 1]:.1f}", "n": int(m.sum()),
                     "pred": round(float(p[m].mean()), 3), "actual": round(float(y[m].mean()), 3),
                     "pred_minus_actual": round(gap, 3)})
    return ece, pd.DataFrame(rows)


def _boot(delta: np.ndarray, clusters: np.ndarray, rng) -> tuple[float, float]:
    """95% CI of the mean of `delta`, resampling whole match-dates."""
    codes, inv = np.unique(clusters, return_inverse=True)
    sums = np.bincount(inv, weights=delta)
    cnts = np.bincount(inv)
    k = len(codes)
    draws = rng.integers(0, k, size=(N_BOOT, k))
    means = sums[draws].sum(1) / cnts[draws].sum(1)
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))


def _md(t: pd.DataFrame, index: bool = True) -> str:
    """Markdown table without the optional `tabulate` dependency."""
    t = t.reset_index() if index else t
    fmt = lambda v: f"{v:.4f}" if isinstance(v, (float, np.floating)) else str(v)
    head = "| " + " | ".join(map(str, t.columns)) + " |"
    sep = "|" + "|".join("---" for _ in t.columns) + "|"
    body = ["| " + " | ".join(fmt(v) for v in r) + " |" for r in t.itertuples(index=False)]
    return "\n".join([head, sep, *body])


def summarise(outdir: Path) -> str:
    rng = np.random.default_rng(20261119)
    df = pd.concat([pd.read_parquet(p) for p in sorted(outdir.glob("scores_*.parquet"))],
                   ignore_index=True)
    clusters = df["Date"].astype(str).str[:10].to_numpy()
    lines = [f"Holdout rows: {len(df):,} matches in {df['league'].nunique()} leagues "
             f"({df['Date'].min():%Y-%m-%d} to {df['Date'].max():%Y-%m-%d}).", ""]

    # ---- 1X2 and goals -----------------------------------------------------
    have = [v for v in ONE_X_TWO if f"{v}__pH" in df.columns]
    pm = {v: _per_match_1x2(df, v) for v in have}
    base = pm.get("base")
    rows = []
    for v in (have if base is not None else []):
        m = pm[v]
        ece, _ = _ece_1x2(df, v)
        d = (m["ll"] - base["ll"]).to_numpy()
        lo, hi = _boot(d, clusters, rng) if v != "base" else (0.0, 0.0)
        per_league = (m["ll"] - base["ll"]).groupby(df["league"]).mean()
        rows.append({
            "variant": v, "log_loss": m["ll"].mean(), "brier": m["brier"].mean(),
            "accuracy": m["acc"].mean(), "ece": ece,
            "d_log_loss": d.mean(), "d_ll_ci_lo": lo, "d_ll_ci_hi": hi,
            "d_brier": (m["brier"] - base["brier"]).mean(),
            "leagues_better": int((per_league < 0).sum()),
            "o25_log_loss": m["o25_ll"].mean(), "o25_brier": m["o25_brier"].mean(),
            "d_o25_ll": (m["o25_ll"] - base["o25_ll"]).mean(),
        })
    if rows:
        t1 = pd.DataFrame(rows).set_index("variant")
        t1.to_csv(outdir / "summary_1x2.csv")
        lines += ["## 1X2 and goals (O2.5)", "", _md(t1), ""]
        for v in ("base", "base_live_all", "c1_congestion14"):
            _, cal = _ece_1x2(df, v)
            cal.to_csv(outdir / f"calibration_1x2_{v}.csv", index=False)
        lines += ["### Calibration, 1X2 (all three class probabilities pooled), base",
                  "", _md(_ece_1x2(df, "base")[1], index=False), ""]

    # ---- Corners -----------------------------------------------------------
    c = df.dropna(subset=["corners_total", "cbase__mu"]).copy()
    if len(c):
        cc = c["Date"].astype(str).str[:10].to_numpy()
        rows, cal_rows = [], []
        for line in CORNER_LINES:
            k = str(line).replace(".", "_")
            y = (c["corners_total"] > line).astype(float).to_numpy()
            base_rate = y.mean()
            base_b = (base_rate - y) ** 2
            for v in CORNER_VARIANTS:
                col = f"{v}__o{k}"
                if col not in c.columns:
                    continue
                p = c[col].to_numpy()
                b = (p - y) ** 2
                skill = 1 - b.mean() / base_b.mean()
                # Skill CI: bootstrap the ratio by resampling dates.
                codes, inv = np.unique(cc, return_inverse=True)
                sb, s0, n = (np.bincount(inv, weights=b), np.bincount(inv, weights=base_b),
                             len(codes))
                dr = rng.integers(0, n, size=(N_BOOT, n))
                sk = 1 - sb[dr].sum(1) / s0[dr].sum(1)
                ece, cal = _bins(p, y)
                big = cal[cal["n"] >= 200]
                worst_over = float(big["pred_minus_actual"].max()) if len(big) else float("nan")
                ll_col = f"{v}__ll"
                rows.append({"line": f"O{line}", "variant": v, "n": len(y),
                             "hit_rate": base_rate, "mean_pred": p.mean(), "brier": b.mean(),
                             "base_brier": base_b.mean(), "skill": skill,
                             "skill_ci_lo": float(np.percentile(sk, 2.5)),
                             "skill_ci_hi": float(np.percentile(sk, 97.5)),
                             "ece": ece, "worst_overconf_bin_n200": worst_over,
                             "count_log_lik": float(c[ll_col].mean()) if ll_col in c else np.nan})
                cal.insert(0, "variant", v)
                cal.insert(0, "line", f"O{line}")
                cal_rows.append(cal)
        t2 = pd.DataFrame(rows)
        t2.to_csv(outdir / "summary_corners.csv", index=False)
        pd.concat(cal_rows).to_csv(outdir / "calibration_corners.csv", index=False)
        lines += ["## Corners O/U", "", f"{len(c):,} holdout matches with corner data.", "",
                  _md(t2, index=False), ""]
    text = "\n".join(lines)
    (outdir / "summary.md").write_text(text)
    return text


if __name__ == "__main__":
    import sys
    if len(sys.argv) == 3 and sys.argv[1] == "--summarise":
        print(summarise(Path(sys.argv[2])))
    else:
        main()
