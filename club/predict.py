"""
League-aware match prediction API.

  from club.predict import predict_match
  r = predict_match("Man City", "Arsenal", league="E0")

Set the league via env var or the `league=` kwarg. Falls back to E0.
"""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy.stats import poisson

from club.build_features import (
    CROSS_LEAGUE_ADJUST,
    CROSS_LEAGUE_ATT_ADJUST,
    CROSS_LEAGUE_DEF_ADJUST,
    load_global_priors,
)
from club.leagues import DEFAULT_LEAGUE, league_info, league_models_dir

ROOT = Path(__file__).resolve().parent

MAX_GOALS = 8
HOME_LOG_BOOST = float(np.log(1.15))

# Dixon–Coles low-score dependency correction. Independent Poissons
# systematically under-price 0-0 / 1-1 and over-price 1-0 / 0-1, which biases
# every derived market (BTTS, Over/Under, Correct Score, draws). rho < 0 shifts
# mass onto the two low draws. Per-league rho is fit at train time and stored on
# the artifact as `dixon_coles_rho`; this constant is the fallback for older
# artifacts that predate the fit.
DEFAULT_DC_RHO = -0.10


def _resolve_league(league: str | None) -> str:
    return league or os.environ.get("CLUB_LEAGUE") or DEFAULT_LEAGUE


@lru_cache(maxsize=8)
def load_artifacts(league: str = DEFAULT_LEAGUE) -> dict:
    path = league_models_dir(league, ROOT) / "model.joblib"
    if not path.exists():
        raise FileNotFoundError(
            f"{path} — run: python -m club.train --league {league}"
        )
    return joblib.load(path)


def _market_elo_diff_from_odds(book_odds: tuple[float, float, float] | None,
                                elo_diff_fallback: float) -> float:
    """If we have live 1X2 odds for a fixture, invert the Elo formula against
    the market's 2-way normalized probabilities. Otherwise fall back to our
    own Elo diff (model treats it as "no market signal, trust Elo")."""
    if not book_odds:
        return float(elo_diff_fallback)
    try:
        h_odds, _, a_odds = book_odds
        if h_odds <= 0 or a_odds <= 0:
            return float(elo_diff_fallback)
        inv_h, inv_a = 1.0 / h_odds, 1.0 / a_odds
        denom = inv_h + inv_a
        if denom <= 0:
            return float(elo_diff_fallback)
        p_h_two_way = max(0.02, min(0.98, inv_h / denom))
        return 65.0 + 400.0 * np.log10(p_h_two_way / (1.0 - p_h_two_way))
    except (TypeError, ValueError, ZeroDivisionError):
        return float(elo_diff_fallback)


def borrow_team_state(team: str, target_league: str) -> dict | None:
    """Team state for a club with no matches in `target_league`, sourced from a
    league it HAS played in and shifted for the division gap.

    The cold-start case: a promoted side on opening day has no rating in the
    competition it's about to play in, so the fixture could not be priced at
    all. Its record one division down is a weak but real signal, and much
    better than refusing to answer.

    Returns None when the club is genuinely new to us, or when we have no
    calibrated shift between the two divisions — an unadjusted rating from a
    different standard of football would be worse than admitting we can't say.
    """
    registry = load_global_priors()
    entries = registry.get(team) or {}
    for src in sorted(entries, key=lambda k: -float(entries[k])):
        if src == target_league:
            continue
        key = (src, target_league)
        if key not in CROSS_LEAGUE_ADJUST:
            continue
        try:
            sa = load_artifacts(src)
        except Exception:
            continue
        if team not in sa.get("elo_latest", {}) or team not in sa.get("form_latest", {}):
            continue
        return {
            "elo":  float(sa["elo_latest"][team]) + CROSS_LEAGUE_ADJUST[key],
            "att":  float(sa["att_latest"][team]) + CROSS_LEAGUE_ATT_ADJUST.get(key, 0.0),
            "def":  float(sa["def_latest"][team]) + CROSS_LEAGUE_DEF_ADJUST.get(key, 0.0),
            # Form is deliberately NOT carried over. A promoted club's recent
            # record is a winning one earned against weaker opposition, and
            # importing it rated Coventry's form above Chelsea's — which made
            # Arsenal likelier to beat Chelsea than a promoted side. We have no
            # evidence about their form at this level, so the honest input is
            # the league's average, leaving the division-adjusted Elo, attack
            # and defence to carry the signal.
            "form": _league_average_form(target_league),
            "source_league": src,
        }
    return None


@lru_cache(maxsize=32)
def _league_average_form(league: str) -> dict:
    """Mean of every rated team's form in `league`, with streaks zeroed.

    The no-information prior for a club yet to play in this competition.
    """
    forms = list((load_artifacts(league).get("form_latest") or {}).values())
    if not forms:
        return {"gf5": 1.3, "ga5": 1.3, "pts5": 1.3, "gf10": 1.3, "ga10": 1.3, "pts10": 1.3}
    keys = set().union(*(f.keys() for f in forms))
    avg = {}
    for k in keys:
        if k in ("streak_unbeaten", "streak_wins"):
            avg[k] = 0          # no run to speak of at this level
            continue
        vals = [float(f[k]) for f in forms if k in f and f[k] is not None]
        avg[k] = sum(vals) / len(vals) if vals else 0.0
    return avg


def _row(home: str, away: str, league: str,
         book_odds: tuple[float, float, float] | None = None) -> pd.DataFrame:
    a = load_artifacts(league)
    elo = dict(a["elo_latest"]); att = dict(a["att_latest"])
    dfn = dict(a["def_latest"]); form = dict(a["form_latest"])

    # Fill any cold-start side from a lower division before giving up.
    provisional: list[str] = []
    sources: dict[str, str] = {}
    for t in (home, away):
        if t in elo:
            continue
        st = borrow_team_state(t, league)
        if st is None:
            continue
        elo[t], att[t], dfn[t], form[t] = st["elo"], st["att"], st["def"], st["form"]
        provisional.append(t)
        sources[t] = st["source_league"]

    if home not in elo or away not in elo:
        raise KeyError(f"[{league}] Unknown team(s): {home if home not in elo else away}")
    h, w = form[home], form[away]
    home_att = att[home]; away_att = att[away]
    home_def = dfn[home]; away_def = dfn[away]
    exp_h = float(np.exp(home_att + away_def + HOME_LOG_BOOST))
    exp_a = float(np.exp(away_att + home_def))
    elo_diff = elo[home] - elo[away]
    r = {
        "home_elo": elo[home], "away_elo": elo[away],
        "elo_diff": elo_diff,
        "market_elo_diff": _market_elo_diff_from_odds(book_odds, elo_diff),
        "home_att": home_att, "away_att": away_att,
        "home_def": home_def, "away_def": away_def,
        "att_diff": home_att - away_att, "def_diff": home_def - away_def,
        "exp_goals_home": exp_h, "exp_goals_away": exp_a,
        "home_gf_last5": h["gf5"], "home_ga_last5": h["ga5"], "home_pts_last5": h["pts5"],
        "away_gf_last5": w["gf5"], "away_ga_last5": w["ga5"], "away_pts_last5": w["pts5"],
        "home_gf_last10": h["gf10"], "home_ga_last10": h["ga10"], "home_pts_last10": h["pts10"],
        "away_gf_last10": w["gf10"], "away_ga_last10": w["ga10"], "away_pts_last10": w["pts10"],
        "home_sot_last5": h.get("sot5", 4.0),
        "home_sot_opp_last5": h.get("sot_opp5", 4.0),
        "away_sot_last5": w.get("sot5", 4.0),
        "away_sot_opp_last5": w.get("sot_opp5", 4.0),
        # xG proxy state — falls back to raw goals if the team's league doesn't
        # carry shot data (MLS/BRA/etc). Training set the same defaults.
        "home_xg_last5":   h.get("xg5",   h["gf5"]),
        "home_xga_last5":  h.get("xga5",  h["ga5"]),
        "home_xg_last10":  h.get("xg10",  h["gf10"]),
        "home_xga_last10": h.get("xga10", h["ga10"]),
        "away_xg_last5":   w.get("xg5",   w["gf5"]),
        "away_xga_last5":  w.get("xga5",  w["ga5"]),
        "away_xg_last10":  w.get("xg10",  w["gf10"]),
        "away_xga_last10": w.get("xga10", w["ga10"]),
        "xg_diff5":  h.get("xg5",   h["gf5"]) - w.get("xg5",  w["gf5"]),
        "xga_diff5": h.get("xga5",  h["ga5"]) - w.get("xga5", w["ga5"]),
        "xg_net5":   (h.get("xg5",  h["gf5"]) - h.get("xga5", h["ga5"]))
                     - (w.get("xg5", w["gf5"]) - w.get("xga5", w["ga5"])),
        "home_days_rest": 4.0, "away_days_rest": 4.0, "rest_diff": 0.0,
        "home_form_deriv": h.get("form_deriv", 0.0),
        "away_form_deriv": w.get("form_deriv", 0.0),
        "form_deriv_diff": h.get("form_deriv", 0.0) - w.get("form_deriv", 0.0),
        "home_streak_unbeaten": h.get("streak_unbeaten", 0),
        "away_streak_unbeaten": w.get("streak_unbeaten", 0),
        "streak_unbeaten_diff": h.get("streak_unbeaten", 0) - w.get("streak_unbeaten", 0),
        "home_streak_wins": h.get("streak_wins", 0),
        "away_streak_wins": w.get("streak_wins", 0),
        "home_matches_21d": h.get("matches_21d", 0),
        "away_matches_21d": w.get("matches_21d", 0),
        "matches_21d_diff": h.get("matches_21d", 0) - w.get("matches_21d", 0),
        "form_diff_pts5": h["pts5"] - w["pts5"],
        "form_diff_gf5": h["gf5"] - w["gf5"],
        "form_diff_ga5": h["ga5"] - w["ga5"],
        "h2h_home_pts": 1.5,
    }
    X = pd.DataFrame([r])[a["feature_cols"]]
    # Ride along on the frame so _assemble_prediction can label the result
    # without changing every signature between here and there.
    X.attrs["provisional_teams"] = provisional
    X.attrs["provisional_sources"] = sources
    return X


def _score_grid(lam_h: float, lam_a: float, rho: float = 0.0) -> np.ndarray:
    """Joint scoreline probability matrix ``grid[i, j] = P(home=i, away=j)``.

    With ``rho != 0`` the Dixon–Coles (1997) tau correction is applied to the
    four low-score cells and the grid is renormalised, capturing the goal
    dependency that independent Poissons miss."""
    goals = np.arange(MAX_GOALS + 1)
    grid = np.outer(poisson.pmf(goals, lam_h), poisson.pmf(goals, lam_a))
    if rho:
        grid[0, 0] *= 1.0 - lam_h * lam_a * rho
        grid[0, 1] *= 1.0 + lam_h * rho
        grid[1, 0] *= 1.0 + lam_a * rho
        grid[1, 1] *= 1.0 - rho
        grid = np.clip(grid, 0.0, None)
        s = grid.sum()
        if s > 0:
            grid /= s
    return grid


#: Goals per side shown in the Diamond scoreline grid. Scores beyond it are
#: rare enough to share one "any other score" cell.
BREAKDOWN_MAX_GOALS = 5
#: Exact total goals 0..5 are shown one by one, then "6 or more".
EXACT_GOALS_MAX = 5


def build_score_breakdown(lam_h: float, lam_a: float, rho: float = 0.0) -> dict:
    """Diamond correct-score breakdown, from the SAME grid as top_scores.

    Using build_markets' Dixon-Coles grid (not a second model) means the
    Diamond view can never contradict the five scorelines everyone sees.
    Every figure is a cell sum of that grid:
      grid        6x6 probabilities, home goals 0-5 down, away goals 0-5 across
      other       any score with a side above 5
      top         ten most likely scorelines with fair odds (1/p)
      exact_goals total goals 0..5 and "6+"
    Fair odds are the model's price, not a bookmaker's.
    """
    g = _score_grid(lam_h, lam_a, rho=rho)
    n = BREAKDOWN_MAX_GOALS + 1
    cells = [[float(g[i, j]) for j in range(n)] for i in range(n)]
    shown = sum(sum(row) for row in cells)
    flat = sorted(
        ((i, j, float(g[i, j])) for i in range(g.shape[0]) for j in range(g.shape[1])),
        key=lambda x: x[2], reverse=True,
    )
    idx_h, idx_a = np.indices(g.shape)
    total = idx_h + idx_a
    exact = [{"goals": str(k), "p": float(g[total == k].sum())} for k in range(EXACT_GOALS_MAX + 1)]
    # The tails are the remainder, not a grid sum: the grid stops at
    # MAX_GOALS a side, so for a lopsided match (2.8 v 0.4 expected goals)
    # summing it drops ~0.25% that belongs to "6+" and "any other score".
    exact.append({"goals": f"{EXACT_GOALS_MAX + 1}+",
                  "p": max(0.0, 1.0 - sum(e["p"] for e in exact))})
    return {
        "grid": cells,
        "other": max(0.0, 1.0 - shown),
        "top": [{"h": i, "a": j, "p": p, "fair_odds": to_odds(p)} for i, j, p in flat[:10]],
        "exact_goals": [{**e, "fair_odds": to_odds(e["p"])} for e in exact],
    }


def _ht_result_from_lambdas(lam_ht_h: float, lam_ht_a: float) -> tuple[float, float, float]:
    """Half-time 1X2 probs from HT-goal Poisson lambdas."""
    grid = _score_grid(lam_ht_h, lam_ht_a)
    h = float(np.tril(grid, -1).sum())
    d = float(np.trace(grid))
    a = float(np.triu(grid, 1).sum())
    return h, d, a


def _totals_over_under(lam_total: float, lines: tuple[float, ...]) -> dict:
    """P(count > line) for a single Poisson with mean = lam_total.
    Uses upper-tail of the CDF: P(K > n) = 1 - P(K <= n)."""
    out = {}
    for line in lines:
        n = int(np.floor(line))  # e.g. 8.5 → 8, so P(K > 8) = P(K >= 9)
        p_over = float(1.0 - poisson.cdf(n, lam_total))
        out[line] = max(0.0, min(1.0, p_over))
    return out


def build_markets(lam_h: float, lam_a: float,
                  ht_lambdas: tuple[float, float] | None = None,
                  corners_lambdas: tuple[float, float] | None = None,
                  cards_lambdas: tuple[float, float] | None = None,
                  rho: float = 0.0) -> dict:
    # Full-time scoreline grid carries the Dixon–Coles correction; HT/corners/
    # cards stay on plain Poisson (rho is calibrated for FT low scores only).
    grid = _score_grid(lam_h, lam_a, rho=rho)
    flat = [(int(i), int(j), float(grid[i, j])) for i in range(MAX_GOALS + 1)
            for j in range(MAX_GOALS + 1)]
    flat.sort(key=lambda x: x[2], reverse=True)
    top_scores = [{"h": h, "a": a, "p": p} for h, a, p in flat[:5]]
    mode_h, mode_a, _ = flat[0]

    p_draw90 = float(np.trace(grid))
    p_btts_yes = float((1 - poisson.pmf(0, lam_h)) * (1 - poisson.pmf(0, lam_a)))

    idx_h, idx_a = np.indices(grid.shape)
    goals_sum = idx_h + idx_a
    def tp(op): return float(grid[op(goals_sum)].sum())
    p_o15, p_o25, p_o35 = tp(lambda s: s > 1), tp(lambda s: s > 2), tp(lambda s: s > 3)

    p_cs_home = float(poisson.pmf(0, lam_a))
    p_cs_away = float(poisson.pmf(0, lam_h))
    diff = idx_h - idx_a
    p_h1 = float(grid[diff == 1].sum()); p_h2 = float(grid[diff == 2].sum())
    p_h3p = float(grid[diff >= 3].sum()); p_a1 = float(grid[diff == -1].sum())
    p_a2 = float(grid[diff == -2].sum()); p_a3p = float(grid[diff <= -3].sum())

    # HT lambdas — prefer the trained aux Poisson; else fall back to lam/2.
    #
    # The fallback is a guess: "half the goals arrive by half-time" ignores
    # that second halves are higher-scoring. It is fine as a displayed
    # estimate, but a league reaches it precisely because its data source has
    # no HTHG/HTAG column — which is also why such a pick can never be graded.
    # `ht_modelled` says which of the two produced these numbers so callers can
    # refuse to publish a pick they could not settle.
    ht_modelled = ht_lambdas is not None
    if ht_modelled:
        ht_lh, ht_la = ht_lambdas
    else:
        ht_lh, ht_la = lam_h / 2, lam_a / 2
    ht_h, ht_d, ht_a = _ht_result_from_lambdas(ht_lh, ht_la)

    out = {
        "most_likely_score": (mode_h, mode_a),
        "top_scores": top_scores,
        "draw_at_90": p_draw90,
        "btts_yes": p_btts_yes, "btts_no": 1 - p_btts_yes,
        "over_1_5": p_o15, "under_1_5": 1 - p_o15,
        "over_2_5": p_o25, "under_2_5": 1 - p_o25,
        "over_3_5": p_o35, "under_3_5": 1 - p_o35,
        "clean_sheet_home": p_cs_home, "clean_sheet_away": p_cs_away,
        "home_margin_1": p_h1, "home_margin_2": p_h2, "home_margin_3plus": p_h3p,
        "away_margin_1": p_a1, "away_margin_2": p_a2, "away_margin_3plus": p_a3p,
        "ht_home": ht_h, "ht_draw": ht_d, "ht_away": ht_a,
        "ht_modelled": bool(ht_modelled),
        "lambda_ht_home": float(ht_lh), "lambda_ht_away": float(ht_la),
    }

    # Corners O/U — needs both home + away lambdas from aux Poisson
    if corners_lambdas is not None:
        c_h, c_a = corners_lambdas
        c_total = float(max(0.05, c_h + c_a))
        ou = _totals_over_under(c_total, (8.5, 9.5, 10.5))
        out["lambda_corners_total"] = c_total
        out["corners_over_8_5"]  = ou[8.5];  out["corners_under_8_5"]  = 1 - ou[8.5]
        out["corners_over_9_5"]  = ou[9.5];  out["corners_under_9_5"]  = 1 - ou[9.5]
        out["corners_over_10_5"] = ou[10.5]; out["corners_under_10_5"] = 1 - ou[10.5]

    # Cards O/U
    if cards_lambdas is not None:
        y_h, y_a = cards_lambdas
        y_total = float(max(0.05, y_h + y_a))
        ou = _totals_over_under(y_total, (3.5, 4.5))
        out["lambda_cards_total"] = y_total
        out["cards_over_3_5"] = ou[3.5]; out["cards_under_3_5"] = 1 - ou[3.5]
        out["cards_over_4_5"] = ou[4.5]; out["cards_under_4_5"] = 1 - ou[4.5]

    return out


# ---------------------------------------------------------------------------
# Combination markets and team goals
# ---------------------------------------------------------------------------
# "1 & GG", "1X & Over 1.5", "Home Over 1.5": the bets Nigerian slips are
# built from. A punter who stacks "Home win" and "Over 1.5" from one match as
# two accumulator legs multiplies them as if they were independent; they are
# not (a home win usually means the home side scored). One combination priced
# from a single scoreline grid gives the true chance of both.
#
# Only combinations that passed a held-out calibration audit are offered.
# `python -m club.backtest_aux_markets` over 16,425 fixtures from the last two
# seasons of every league (Nov 2026) withheld any market that overstated its
# chance by 4 points or more in a bucket of 300+ fixtures:
#   12 & Under 3.5   predicted 62%, happened 50%  (601 fixtures)
#   1X & Under 3.5   predicted 63%, happened 59%  (2,095)
#   NG & Under 2.5   predicted 45%, happened 40%  (6,559)
# They are still computed, so the audit can re-test them, but they are not in
# COMBO_MARKET_KEYS, which is what the API sends. Everything in it came within
# 4 points in every such bucket.
COMBO_GOAL_CONDITIONS = ("gg", "ng", "over_1_5", "over_2_5", "under_2_5", "under_3_5")
COMBO_DC = {"1x": ("home", "draw"), "x2": ("draw", "away"), "12": ("home", "away")}
COMBO_DC_CONDITIONS = ("over_1_5", "over_2_5", "under_3_5", "gg")
COMBO_BTTS_TOTALS = ("gg_and_over_2_5", "gg_and_under_2_5", "ng_and_over_2_5", "ng_and_under_2_5")
COMBO_WITHHELD = frozenset({
    "dc_1x_and_under_3_5", "dc_x2_and_under_3_5", "dc_12_and_under_3_5",
    "ng_and_over_2_5", "ng_and_under_2_5",
})
TEAM_GOAL_LINES = (0.5, 1.5, 2.5)

COMBO_MARKET_KEYS: tuple[str, ...] = tuple(k for k in (
    *(f"{r}_and_{c}" for r in ("home", "draw", "away") for c in COMBO_GOAL_CONDITIONS),
    *(f"dc_{d}_and_{c}" for d in COMBO_DC for c in COMBO_DC_CONDITIONS),
    *COMBO_BTTS_TOTALS,
    *(f"{side}_{ou}_{str(line).replace('.', '_')}"
      for side in ("home", "away") for line in TEAM_GOAL_LINES for ou in ("over", "under")),
) if k not in COMBO_WITHHELD)


def build_combo_markets(lam_h: float, lam_a: float, rho: float,
                        p_home: float, p_draw: float, p_away: float,
                        shown: dict) -> dict:
    """Result-and-goals combinations and per-team goal lines.

    A combination involving the result is the model's own 1X2 probability
    times the scoreline grid's chance of the goals condition *given* that
    result. Taking the result straight from the grid instead would let
    "Home & Over 1.5" disagree with the "Home win" figure printed above it,
    because the 1X2 comes from the calibrated classifier and the grid from
    the Poisson goals model. Every combination is then capped at the lower of
    the two figures it combines as `shown` on the same page, so no
    combination can ever read as more likely than one of its own parts.

    Team goals use the plain Poisson marginal, the same source as the clean
    sheet figures (Home Over 0.5 = 1 - Away clean sheet).
    """
    grid = _score_grid(lam_h, lam_a, rho=rho)
    grid = grid / grid.sum()
    ih, ia = np.indices(grid.shape)
    total = ih + ia
    goals = {
        "gg": (ih >= 1) & (ia >= 1), "ng": (ih == 0) | (ia == 0),
        "over_1_5": total > 1, "over_2_5": total > 2,
        "under_2_5": total <= 2, "under_3_5": total <= 3,
    }
    shown_goal = {
        "gg": shown["btts_yes"], "ng": shown["btts_no"],
        "over_1_5": shown["over_1_5"], "over_2_5": shown["over_2_5"],
        "under_2_5": shown["under_2_5"], "under_3_5": shown["under_3_5"],
    }
    results = {"home": (ih > ia, p_home), "draw": (ih == ia, p_draw), "away": (ih < ia, p_away)}

    out: dict[str, float] = {}
    for r, (mask, p_r) in results.items():
        p_grid_r = float(grid[mask].sum())
        for c in COMBO_GOAL_CONDITIONS:
            cond = float(grid[mask & goals[c]].sum()) / p_grid_r if p_grid_r > 0 else 0.0
            out[f"{r}_and_{c}"] = min(p_r * cond, p_r, shown_goal[c])

    for d, (r1, r2) in COMBO_DC.items():
        p_dc = results[r1][1] + results[r2][1]
        for c in COMBO_DC_CONDITIONS:
            both = out[f"{r1}_and_{c}"] + out[f"{r2}_and_{c}"]
            out[f"dc_{d}_and_{c}"] = min(both, p_dc, shown_goal[c])

    for key in COMBO_BTTS_TOTALS:
        b, t = key.split("_and_")
        out[key] = min(float(grid[goals[b] & goals[t]].sum()), shown_goal[b], shown_goal[t])

    for side, lam in (("home", lam_h), ("away", lam_a)):
        for line in TEAM_GOAL_LINES:
            key = str(line).replace(".", "_")
            over = float(1 - poisson.cdf(int(line), lam))
            out[f"{side}_over_{key}"] = over
            out[f"{side}_under_{key}"] = 1 - over

    return {k: float(max(0.0, min(1.0, v))) for k, v in out.items()}


def to_odds(p: float, margin: float = 0.0) -> float:
    p = max(1e-6, min(1 - 1e-6, p))
    return round((1.0 / p) * (1 + margin), 2)


def _apply_calibrator(calibrator: dict | None, probs: np.ndarray) -> np.ndarray:
    """Apply temperature scaling to a probability vector: p_new = softmax(log(p)/T).
    T is fit at train time by minimising val log-loss. T>1 flattens overconfident
    peaks, T<1 sharpens. Legacy artifacts with `per_class` isotonic maps are
    ignored (they were shown to regress test log-loss)."""
    if not calibrator:
        return probs
    T = calibrator.get("temperature")
    if T is None or abs(T - 1.0) < 1e-6:
        return probs
    z = np.log(np.clip(probs, 1e-9, 1.0)) / T
    z -= z.max()
    e = np.exp(z)
    return e / e.sum()


def _classifier_probs(a: dict, X: pd.DataFrame, use_draw_boost: bool) -> np.ndarray:
    ens = a.get("ensemble")
    if ens is None:
        probs = a["classifier"].predict_proba(X)[0]
    else:
        probs = np.zeros(3); total_w = 0.0
        for m, w in zip(ens["models"], ens["weights"]):
            probs += w * m.predict_proba(X)[0]; total_w += w
        probs /= max(total_w, 1e-9)
        k = ens.get("optimal_draw_boost", 1.0) if use_draw_boost else ens.get("draw_boost", 1.0)
        if k != 1.0:
            probs[1] *= k
            probs = probs / probs.sum()
    return _apply_calibrator(a.get("calibrator"), probs)


def _aux_lambda(aux: dict, name: str, X: pd.DataFrame, floor: float = 0.05) -> float | None:
    m = aux.get(name)
    if m is None:
        return None
    try:
        return float(max(floor, m.predict(X)[0]))
    except Exception:
        return None


def _assemble_prediction(a: dict, X: pd.DataFrame, home: str, away: str,
                         lg: str, use_draw_boost: bool) -> dict:
    """Shared prediction core. `X` is a single-row feature frame ordered to
    `a["feature_cols"]`; callers build it either from the latest team snapshot
    (`predict_match`) or from a stored pre-match parquet row (`predict_from_row`).
    Keeping the two entry points on one code path guarantees a leak-free
    backtest scores fixtures with exactly the model that serves them live."""
    probs = _classifier_probs(a, X, use_draw_boost=use_draw_boost)
    lam_h = float(max(0.05, a["poisson_home"].predict(X)[0]))
    lam_a = float(max(0.05, a["poisson_away"].predict(X)[0]))
    p_home, p_draw, p_away = float(probs[0]), float(probs[1]), float(probs[2])

    aux = a.get("aux_poisson") or {}
    ht_h = _aux_lambda(aux, "poisson_ht_home", X)
    ht_a = _aux_lambda(aux, "poisson_ht_away", X)
    c_h  = _aux_lambda(aux, "poisson_corners_h", X, floor=0.1)
    c_a  = _aux_lambda(aux, "poisson_corners_a", X, floor=0.1)
    y_h  = _aux_lambda(aux, "poisson_cards_h", X, floor=0.05)
    y_a  = _aux_lambda(aux, "poisson_cards_a", X, floor=0.05)
    ht_lambdas      = (ht_h, ht_a) if ht_h is not None and ht_a is not None else None
    corners_lambdas = (c_h,  c_a)  if c_h  is not None and c_a  is not None else None
    cards_lambdas   = (y_h,  y_a)  if y_h  is not None and y_a  is not None else None

    rho = float(a.get("dixon_coles_rho", DEFAULT_DC_RHO))
    markets = build_markets(lam_h, lam_a,
                            ht_lambdas=ht_lambdas,
                            corners_lambdas=corners_lambdas,
                            cards_lambdas=cards_lambdas,
                            rho=rho)
    markets.update(build_combo_markets(lam_h, lam_a, rho, p_home, p_draw, p_away, markets))
    markets["score_breakdown"] = build_score_breakdown(lam_h, lam_a, rho)

    # Draw No Bet — bet refunded on draw, so probs renormalise over H/A only
    denom_dnb = max(1e-9, p_home + p_away)
    p_dnb_home = p_home / denom_dnb
    p_dnb_away = p_away / denom_dnb

    return {
        "home": home, "away": away, "league": lg,
        "p_home": p_home, "p_draw": p_draw, "p_away": p_away,
        "lambda_home": lam_h, "lambda_away": lam_a,
        "win_home": p_home, "not_win_home": 1 - p_home,
        "win_away": p_away, "not_win_away": 1 - p_away,
        # Draw No Bet
        "dnb_home": p_dnb_home, "dnb_away": p_dnb_away,
        # Asian Handicap ±0.5 (mathematically = 1X2 / Double Chance)
        "ah_home_minus_0_5": p_home,           # home -0.5 → home must win
        "ah_home_plus_0_5":  p_home + p_draw,  # home +0.5 → home wins or draws
        "ah_away_minus_0_5": p_away,
        "ah_away_plus_0_5":  p_away + p_draw,
        # Calibration / aux-model presence (useful for downstream sanity checks)
        "calibrated": bool(a.get("calibrator")),
        # Non-empty when a side had no matches in this competition and was
        # priced from a lower division. Consumers must surface this: the
        # numbers look identical to a grounded prediction and are not.
        "provisional_teams": list(X.attrs.get("provisional_teams") or []),
        "provisional_sources": dict(X.attrs.get("provisional_sources") or {}),
        "aux_markets": {
            "ht": ht_lambdas is not None,
            "corners": corners_lambdas is not None,
            "cards": cards_lambdas is not None,
        },
        **markets,
    }


def predict_match(home: str, away: str, league: str | None = None,
                  use_draw_boost: bool = False,
                  book_odds: tuple[float, float, float] | None = None) -> dict:
    """Predict a single match from the latest cached team state. If `book_odds`
    (H, D, A) are supplied, the market-implied Elo diff is fed to the model —
    much better calibration for cold-start teams and helps spot upset markets.

    NOTE: uses the end-of-history team snapshot, so this is the correct entry
    point for *future* fixtures only. To score a historical fixture without
    leaking its own result into the team state, use `predict_from_row`."""
    lg = _resolve_league(league)
    a = load_artifacts(lg)
    X = _row(home, away, lg, book_odds=book_odds)
    return _assemble_prediction(a, X, home, away, lg, use_draw_boost)


def predict_from_row(row, league: str, use_draw_boost: bool = False,
                     home: str | None = None, away: str | None = None) -> dict:
    """Leak-free prediction from a stored, pre-match feature row.

    `row` is a mapping / pandas Series carrying every column in the artifact's
    `feature_cols` (i.e. a row of the league's `processed.parquet`). Those
    features were computed with `shift(1)` rolling windows and pre-match Elo, so
    scoring a past fixture this way uses ONLY information available before
    kickoff — unlike `predict_match`, whose snapshot already absorbed the
    result. This is what the pick backtest must use for an honest track record."""
    return predict_from_row_with_artifacts(
        row,
        load_artifacts(league),
        league,
        use_draw_boost=use_draw_boost,
        home=home,
        away=away,
    )


def predict_from_row_with_artifacts(
    row,
    artifacts: dict,
    league: str,
    use_draw_boost: bool = False,
    home: str | None = None,
    away: str | None = None,
) -> dict:
    """Score a stored pre-match row with an explicitly supplied model.

    Production uses :func:`predict_from_row`, which loads the current champion.
    The learning gate supplies champion and candidate artifacts explicitly so
    both are evaluated on the exact same out-of-time fixtures without swapping
    model directories or changing the live prediction cache.
    """
    feature_cols = artifacts["feature_cols"]
    X = pd.DataFrame([{c: row[c] for c in feature_cols}])[feature_cols]
    h = home if home is not None else row.get("HomeTeam", "Home")
    aw = away if away is not None else row.get("AwayTeam", "Away")
    return _assemble_prediction(artifacts, X, h, aw, league, use_draw_boost)


if __name__ == "__main__":
    import sys
    lg = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_LEAGUE
    info = league_info(lg)
    a = load_artifacts(lg)
    print(f"{info['flag']} {info['name']} — {len(a['teams'])} teams cached")
    for h, aw in [(a["teams"][0], a["teams"][1]), (a["teams"][-2], a["teams"][-1])]:
        r = predict_match(h, aw, league=lg)
        s = r["most_likely_score"]
        print(f"  {h[:15]:15} vs {aw[:15]:15}  H {r['p_home']:.0%} D {r['p_draw']:.0%} "
              f"A {r['p_away']:.0%}  BTTS {r['btts_yes']:.0%}  O2.5 {r['over_2_5']:.0%}  "
              f"score {s[0]}-{s[1]}")
