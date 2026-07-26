"""
Single-match prediction API used by simulate.py and app.py.

Loads model.joblib once, then exposes:
  predict_match(home, away, neutral=True) → dict with:
     - Classifier: p_home, p_draw, p_away
     - Poisson:    lambda_home, lambda_away
     - Markets derived from Poisson (see build_markets):
         · most_likely_score, top_scores
         · btts_yes / btts_no
         · over_2_5 / under_2_5, over_3_5 / under_3_5, over_1_5 / under_1_5
         · draw_at_90                (Σ P(home=k)*P(away=k))
         · clean_sheet_home / clean_sheet_away
         · win_home / not_win_home   (from classifier)
         · win_away / not_win_away
         · margin_1 / margin_2 / margin_3plus  (winner-margin buckets)
         · first_half_result         (P(H/D/A) with halved lambdas)
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy.stats import poisson

ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / "models" / "model.joblib"

MAX_GOALS = 8  # grid size for Poisson-derived markets


@lru_cache(maxsize=1)
def load_artifacts() -> dict:
    if not MODEL_PATH.exists():
        raise FileNotFoundError(
            f"Model not found at {MODEL_PATH}. Run: python -m worldcup.train"
        )
    return joblib.load(MODEL_PATH)


HOME_LOG_BOOST = float(np.log(1.15))  # keep in sync with build_features.py


def _row(home: str, away: str, neutral: bool, is_major: bool = True) -> pd.DataFrame:
    a = load_artifacts()
    elo = a["elo_latest"]
    att = a.get("att_latest", {})
    dfn = a.get("def_latest", {})
    form = a["form_latest"]

    if home not in elo or away not in elo:
        raise KeyError(f"Unknown team(s): {home if home not in elo else away}")

    h, w = form[home], form[away]
    home_att = att.get(home, np.log(1.4))
    away_att = att.get(away, np.log(1.4))
    home_def = dfn.get(home, np.log(1.4))
    away_def = dfn.get(away, np.log(1.4))
    boost = 0.0 if neutral else HOME_LOG_BOOST
    exp_home = float(np.exp(home_att + away_def + boost))
    exp_away = float(np.exp(away_att + home_def))

    r = {
        # Elo
        "home_elo": elo[home],
        "away_elo": elo[away],
        "elo_diff": elo[home] - elo[away],
        # Attack/defence Poisson ratings + expected goals
        "home_att": home_att, "away_att": away_att,
        "home_def": home_def, "away_def": away_def,
        "att_diff": home_att - away_att,
        "def_diff": home_def - away_def,
        "exp_goals_home": exp_home,
        "exp_goals_away": exp_away,
        # Rolling form
        "home_gf_last5": h["gf5"], "home_ga_last5": h["ga5"], "home_pts_last5": h["pts5"],
        "away_gf_last5": w["gf5"], "away_ga_last5": w["ga5"], "away_pts_last5": w["pts5"],
        "home_gf_last10": h["gf10"], "home_ga_last10": h["ga10"], "home_pts_last10": h["pts10"],
        "away_gf_last10": w["gf10"], "away_ga_last10": w["ga10"], "away_pts_last10": w["pts10"],
        # Rest
        "home_days_rest": 4.0, "away_days_rest": 4.0, "rest_diff": 0.0,
        # Form derivative + streaks + fatigue
        "home_form_deriv": h.get("form_deriv", 0.0),
        "away_form_deriv": w.get("form_deriv", 0.0),
        "form_deriv_diff": h.get("form_deriv", 0.0) - w.get("form_deriv", 0.0),
        "home_streak_unbeaten": h.get("streak_unbeaten", 0),
        "away_streak_unbeaten": w.get("streak_unbeaten", 0),
        "streak_unbeaten_diff": h.get("streak_unbeaten", 0) - w.get("streak_unbeaten", 0),
        "home_streak_wins": h.get("streak_wins", 0),
        "away_streak_wins": w.get("streak_wins", 0),
        "home_matches_30d": h.get("matches_30d", 0),
        "away_matches_30d": w.get("matches_30d", 0),
        "matches_30d_diff": h.get("matches_30d", 0) - w.get("matches_30d", 0),
        # Differentials + context
        "form_diff_pts5": h["pts5"] - w["pts5"],
        "form_diff_gf5": h["gf5"] - w["gf5"],
        "form_diff_ga5": h["ga5"] - w["ga5"],
        "h2h_home_pts": 1.5,
        "is_neutral": int(neutral),
        "is_major": int(is_major),
    }
    return pd.DataFrame([r])[a["feature_cols"]]


def _score_grid(lam_h: float, lam_a: float) -> np.ndarray:
    """Joint PMF grid P(home_goals=i, away_goals=j) up to MAX_GOALS."""
    goals = np.arange(MAX_GOALS + 1)
    return np.outer(poisson.pmf(goals, lam_h), poisson.pmf(goals, lam_a))


def build_markets(lam_h: float, lam_a: float) -> dict:
    """All Poisson-derived markets from a single (λ_home, λ_away) pair."""
    grid = _score_grid(lam_h, lam_a)
    total = grid.sum()  # ~1 minus tail beyond MAX_GOALS

    # Score grid — top-5 correct scores and the modal one
    flat = [(int(i), int(j), float(grid[i, j])) for i in range(MAX_GOALS + 1)
            for j in range(MAX_GOALS + 1)]
    flat.sort(key=lambda x: x[2], reverse=True)
    top_scores = [{"h": h, "a": a, "p": p} for h, a, p in flat[:5]]
    mode_h, mode_a, _ = flat[0]

    # Draw at 90 minutes (all i==j cells)
    p_draw90 = float(np.trace(grid))

    # BTTS
    p_home_scores = 1.0 - poisson.pmf(0, lam_h)
    p_away_scores = 1.0 - poisson.pmf(0, lam_a)
    p_btts_yes = float(p_home_scores * p_away_scores)
    p_btts_no = float(1.0 - p_btts_yes)

    # Totals
    idx_h, idx_a = np.indices(grid.shape)
    goals_sum = idx_h + idx_a
    def total_prob(op) -> float:
        return float(grid[op(goals_sum)].sum())
    p_over_1_5 = total_prob(lambda s: s > 1)
    p_over_2_5 = total_prob(lambda s: s > 2)
    p_over_3_5 = total_prob(lambda s: s > 3)

    # Clean sheets
    p_cs_home = float(poisson.pmf(0, lam_a))
    p_cs_away = float(poisson.pmf(0, lam_h))

    # Winning margins (from home's perspective)
    diff = idx_h - idx_a
    p_home_by_1 = float(grid[diff == 1].sum())
    p_home_by_2 = float(grid[diff == 2].sum())
    p_home_by_3plus = float(grid[diff >= 3].sum())
    p_away_by_1 = float(grid[diff == -1].sum())
    p_away_by_2 = float(grid[diff == -2].sum())
    p_away_by_3plus = float(grid[diff <= -3].sum())

    # First half — halve the lambdas
    grid_ht = _score_grid(lam_h / 2, lam_a / 2)
    ht_h = float(np.tril(grid_ht, -1).sum())
    ht_d = float(np.trace(grid_ht))
    ht_a = float(np.triu(grid_ht, 1).sum())

    return {
        "most_likely_score": (mode_h, mode_a),
        "top_scores": top_scores,
        "draw_at_90": p_draw90,
        "btts_yes": p_btts_yes,
        "btts_no": p_btts_no,
        "over_1_5": p_over_1_5, "under_1_5": 1.0 - p_over_1_5,
        "over_2_5": p_over_2_5, "under_2_5": 1.0 - p_over_2_5,
        "over_3_5": p_over_3_5, "under_3_5": 1.0 - p_over_3_5,
        "clean_sheet_home": p_cs_home,
        "clean_sheet_away": p_cs_away,
        "home_margin_1": p_home_by_1,
        "home_margin_2": p_home_by_2,
        "home_margin_3plus": p_home_by_3plus,
        "away_margin_1": p_away_by_1,
        "away_margin_2": p_away_by_2,
        "away_margin_3plus": p_away_by_3plus,
        "ht_home": ht_h, "ht_draw": ht_d, "ht_away": ht_a,
        "_grid_total": float(total),
    }


def to_odds(p: float, margin: float = 0.0) -> float:
    """
    Convert probability → decimal (fractional-inverse) odds Pinnacle-style.
    `margin` adds bookmaker overround (0.0 = fair odds).
    """
    p = max(1e-6, min(1 - 1e-6, p))
    return round((1.0 / p) * (1 + margin), 2)


def _classifier_probs(
    artifacts: dict, X: pd.DataFrame, use_draw_boost: bool = False,
) -> np.ndarray:
    """
    Blend ensemble models. Optionally apply the tuned draw boost (raises draw
    recall from ~2% to ~32%, at the cost of ~2pp accuracy). Off by default.
    """
    ens = artifacts.get("ensemble")
    if ens is None:
        return artifacts["classifier"].predict_proba(X)[0]
    probs = np.zeros(3)
    total_w = 0.0
    for model, w in zip(ens["models"], ens["weights"]):
        probs += w * model.predict_proba(X)[0]
        total_w += w
    probs /= max(total_w, 1e-9)
    k = ens.get("optimal_draw_boost", 1.0) if use_draw_boost else ens.get("draw_boost", 1.0)
    if k != 1.0:
        probs[1] *= k
        probs = probs / probs.sum()
    return probs


def predict_match(home: str, away: str, neutral: bool = True,
                  use_draw_boost: bool = False) -> dict:
    a = load_artifacts()
    X = _row(home, away, neutral=neutral)

    probs = _classifier_probs(a, X, use_draw_boost=use_draw_boost)
    lam_h = float(max(0.05, a["poisson_home"].predict(X)[0]))
    lam_a = float(max(0.05, a["poisson_away"].predict(X)[0]))

    p_home, p_draw, p_away = float(probs[0]), float(probs[1]), float(probs[2])
    markets = build_markets(lam_h, lam_a)

    return {
        "home": home,
        "away": away,
        "p_home": p_home,
        "p_draw": p_draw,
        "p_away": p_away,
        "lambda_home": lam_h,
        "lambda_away": lam_a,
        # 1X2 derived: win vs not-win
        "win_home": p_home,
        "not_win_home": 1.0 - p_home,
        "win_away": p_away,
        "not_win_away": 1.0 - p_away,
        **markets,
    }


if __name__ == "__main__":
    from pprint import pprint
    for h, a in [("Argentina", "France"), ("Brazil", "England"), ("Spain", "Portugal")]:
        r = predict_match(h, a, neutral=True)
        s = r["most_likely_score"]
        print(f"\n{h} vs {a}")
        print(f"  1X2      H {r['p_home']:.1%} ({to_odds(r['p_home'])})  "
              f"D {r['p_draw']:.1%} ({to_odds(r['p_draw'])})  "
              f"A {r['p_away']:.1%} ({to_odds(r['p_away'])})")
        print(f"  BTTS     Yes {r['btts_yes']:.1%} ({to_odds(r['btts_yes'])})   "
              f"No {r['btts_no']:.1%} ({to_odds(r['btts_no'])})")
        print(f"  O/U 2.5  Over {r['over_2_5']:.1%} ({to_odds(r['over_2_5'])})   "
              f"Under {r['under_2_5']:.1%} ({to_odds(r['under_2_5'])})")
        print(f"  Draw@90  {r['draw_at_90']:.1%} ({to_odds(r['draw_at_90'])})")
        print(f"  CS       {h} {r['clean_sheet_home']:.1%}   {a} {r['clean_sheet_away']:.1%}")
        print(f"  Score    {s[0]}-{s[1]}")
