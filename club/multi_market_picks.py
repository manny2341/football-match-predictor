"""
Multi-market pick engine — instead of "who wins?" we surface the STRONGEST
outcome across every market: 1X2, Double Chance, BTTS, Over/Under, Correct
Score, Draw @ 90'.

For every match we get a full prediction dict from club.predict.predict_match
(already includes all these markets). We then extract every viable "selection"
from that match, score each by confidence, and rank ALL (match × selection)
combinations globally.

The result: instead of 10 "Team X to win" picks, users see a mix of
"Over 2.5 goals", "BTTS Yes", "Barcelona or Draw", "Real Madrid to win",
"Correct score 2-1" — whichever markets the model is most confident in.
"""
from __future__ import annotations

import argparse
import os
import threading
import time
from pathlib import Path

import numpy as np
import pandas as pd

from club.leagues import LEAGUES, all_codes, league_data_dir
from club.predict import load_artifacts, predict_from_row, predict_match, to_odds


ROOT = Path(__file__).resolve().parent

# ---------------------------------------------------------------------------
# Market extraction
# ---------------------------------------------------------------------------
# Every dict below describes ONE selectable outcome for a match. `check`
# takes the actual (home_goals, away_goals) and returns True if we won.
# Very low floor so Correct Score picks (5–15% territory, odds 7–20) remain
# available for Aggressive-tier users. Different families have their own
# thresholds inside _extract_markets.
MIN_PROB = 0.04

# Minimum (shrunk) edge for a pick to enter the market-priced pool. 0.0 = the
# model must at least AGREE with the market on the pick's direction; picks the
# model rates below the market price are demoted to the confidence fallback.
# A/B tested on the leak-free backtest window: ranking by edge DESC (chasing
# disagreement) hit 17/40 with -32.5% flat-stake ROI, while market-anchored
# confidence with this agreement filter hit 33/40 at breakeven. A model that
# trails the closing line must never rank by how much it disagrees with it.
MIN_EDGE = 0.0

# How much we trust the model where it disagrees with the de-vigged market.
# Per-league metrics show the closing line beats the blend on log loss in every
# league where odds exist, so the market carries most of the weight:
#   p_eval = MODEL_TRUST · p_model + (1 − MODEL_TRUST) · p_book
# Without this shrinkage, ranking by raw EV surfaces exactly the picks where
# the model is most wrong (e.g. a 10.0-odds longshot the model has at 19% shows
# a fake "+94% EV" — the market knows about the injury list, we don't). Value
# math (edge / EV / Kelly) all use the shrunk probability, and the pool is
# ranked by shrunk edge, not raw EV, so longshots can't dominate on odds alone.
MODEL_TRUST = 0.35


# ---------------------------------------------------------------------------
# Expected value against real bookmaker odds
# ---------------------------------------------------------------------------
def _devig_1x2(dec_h: float, dec_d: float, dec_a: float) -> dict | None:
    """De-vigged 1X2 probabilities from decimal odds (proportional method)."""
    try:
        inv = np.array([1.0 / dec_h, 1.0 / dec_d, 1.0 / dec_a], dtype=float)
    except (TypeError, ZeroDivisionError):
        return None
    if not np.all(np.isfinite(inv)) or inv.sum() <= 0:
        return None
    p = inv / inv.sum()
    return {"H": float(p[0]), "D": float(p[1]), "A": float(p[2])}


def _book_table(row: dict) -> dict:
    """Map a pool row's bookmaker columns to ``{pick_label: (dec_odds|None, book_prob)}``.

    Raw decimal odds (``B365H`` etc.) are preferred so we can compute true EV
    and Kelly. When only de-vigged probabilities survive in the parquet
    (``b365_p_home`` etc., the pre-rebuild schema), ``dec_odds`` is ``None`` and
    we fall back to a pure edge comparison. Derived markets (Double Chance, DNB,
    Asian Handicap ±0.5) are computed exactly from the 1X2 book probabilities."""
    def _g(k):
        v = row.get(k)
        try:
            f = float(v)
            return f if np.isfinite(f) and f > 0 else None
        except (TypeError, ValueError):
            return None

    out: dict[str, tuple[float | None, float]] = {}

    dh, dd, da = _g("B365H"), _g("B365D"), _g("B365A")
    if dh and dd and da:
        dv = _devig_1x2(dh, dd, da)
        if dv:
            out["H"] = (dh, dv["H"]); out["D"] = (dd, dv["D"]); out["A"] = (da, dv["A"])
    elif all(row.get(k) is not None and np.isfinite(row.get(k, np.nan))
             for k in ("b365_p_home", "b365_p_draw", "b365_p_away")):
        # De-vigged probs only (no decimal odds) → edge-based value, no EV units.
        out["H"] = (None, float(row["b365_p_home"]))
        out["D"] = (None, float(row["b365_p_draw"]))
        out["A"] = (None, float(row["b365_p_away"]))

    if {"H", "D", "A"} <= out.keys():
        pH, pD, pA = out["H"][1], out["D"][1], out["A"][1]
        # Derived (odds=None → edge only): Double Chance, Draw No Bet, AH ±0.5.
        out["1X"] = (None, pH + pD); out["X2"] = (None, pD + pA); out["12"] = (None, pH + pA)
        na = pH + pA
        if na > 0:
            out["DNB_H"] = (None, pH / na); out["DNB_A"] = (None, pA / na)
        out["AH_H-0.5"] = (None, pH); out["AH_H+0.5"] = (None, pH + pD)
        out["AH_A-0.5"] = (None, pA); out["AH_A+0.5"] = (None, pA + pD)

    do, du = _g("B365>2.5"), _g("B365<2.5")
    if do and du:
        inv = np.array([1.0 / do, 1.0 / du])
        pv = inv / inv.sum()
        out["O2.5"] = (do, float(pv[0])); out["U2.5"] = (du, float(pv[1]))

    return out


def _value_fields(prob: float, book: tuple[float | None, float] | None) -> dict:
    """Edge / EV / Kelly for one selection given the model prob and book entry.

    The model probability is first shrunk toward the market's de-vigged price
    (see MODEL_TRUST) — all value math runs on the shrunk probability, so a wild
    model-vs-market disagreement only ever claims MODEL_TRUST of itself as edge.
    ``has_market`` gates whether this pick is eligible for the value pool. When
    only de-vigged probabilities are known, EV in units is not identifiable, so
    ``ev``/``kelly`` stay 0.0 and ranking uses ``edge``."""
    if not book:
        return {"has_market": False, "book_odds": None, "book_prob": None,
                "p_eval": None, "edge": 0.0, "ev": 0.0, "kelly": 0.0,
                "value_score": None}
    dec_odds, book_prob = book
    p_eval = float(MODEL_TRUST * prob + (1.0 - MODEL_TRUST) * book_prob)
    edge = float(p_eval - book_prob)
    if dec_odds is not None:
        b = dec_odds - 1.0
        ev = float(p_eval * dec_odds - 1.0)
        kelly = float(max(0.0, (p_eval * b - (1.0 - p_eval)) / b)) if b > 0 else 0.0
    else:
        ev, kelly = 0.0, 0.0
    # value_score = the market-anchored probability, NOT the edge. Ranking by
    # edge/EV chases the model's biggest disagreements with a market that's
    # sharper than us — the A/B result at MIN_EDGE's comment shows that loses.
    # The edge acts as an agreement gate (see rank_multi_market), then picks
    # are surfaced most-likely-first on the blended probability.
    return {"has_market": True, "book_odds": dec_odds, "book_prob": book_prob,
            "p_eval": p_eval, "edge": edge, "ev": ev, "kelly": kelly,
            "value_score": p_eval}


def _extract_markets(pred: dict, home: str, away: str) -> list[dict]:
    """
    Return all viable market selections for this match.
    Each entry: {market, selection, prob, check(fn)}
    """
    out: list[dict] = []

    p_h, p_d, p_a = pred["p_home"], pred["p_draw"], pred["p_away"]
    m = pred                                   # Poisson-derived markets are top-level

    # ---- 1X2 -------------------------------------------------------------
    out.append({
        "market": "1X2", "selection": f"{home} to win", "prob": p_h,
        "pick_team": home, "pick_label": "H",
        "check": lambda h, a: h > a,
    })
    out.append({
        "market": "1X2", "selection": "Draw", "prob": p_d,
        "pick_team": "Draw", "pick_label": "D",
        "check": lambda h, a: h == a,
    })
    out.append({
        "market": "1X2", "selection": f"{away} to win", "prob": p_a,
        "pick_team": away, "pick_label": "A",
        "check": lambda h, a: h < a,
    })

    # ---- Double Chance --------------------------------------------------
    out.append({
        "market": "Double Chance", "selection": f"{home} or Draw",
        "prob": p_h + p_d, "pick_team": home, "pick_label": "1X",
        "check": lambda h, a: h >= a,
    })
    out.append({
        "market": "Double Chance", "selection": f"{away} or Draw",
        "prob": p_a + p_d, "pick_team": away, "pick_label": "X2",
        "check": lambda h, a: h <= a,
    })
    out.append({
        "market": "Double Chance", "selection": f"{home} or {away}",
        "prob": p_h + p_a, "pick_team": "No draw", "pick_label": "12",
        "check": lambda h, a: h != a,
    })

    # ---- Both teams to score --------------------------------------------
    out.append({
        "market": "BTTS", "selection": "Both teams to score",
        "prob": m["btts_yes"], "pick_team": "BTTS Yes", "pick_label": "BTTS_Y",
        "check": lambda h, a: h >= 1 and a >= 1,
    })
    out.append({
        "market": "BTTS", "selection": "No — one clean sheet",
        "prob": m["btts_no"], "pick_team": "BTTS No", "pick_label": "BTTS_N",
        "check": lambda h, a: h == 0 or a == 0,
    })

    # ---- Totals ---------------------------------------------------------
    for line, over_key, under_key in [
        (1.5, "over_1_5", "under_1_5"),
        (2.5, "over_2_5", "under_2_5"),
        (3.5, "over_3_5", "under_3_5"),
    ]:
        out.append({
            "market": f"Over/Under {line}",
            "selection": f"Over {line} goals",
            "prob": m[over_key],
            "pick_team": f"Over {line}", "pick_label": f"O{line}",
            "check": (lambda l: (lambda h, a: (h + a) > l))(line),
        })
        out.append({
            "market": f"Over/Under {line}",
            "selection": f"Under {line} goals",
            "prob": m[under_key],
            "pick_team": f"Under {line}", "pick_label": f"U{line}",
            "check": (lambda l: (lambda h, a: (h + a) < l))(line),
        })

    # ---- Clean sheets ---------------------------------------------------
    out.append({
        "market": "Clean sheet", "selection": f"{home} keep clean sheet",
        "prob": m["clean_sheet_home"], "pick_team": home, "pick_label": "CS_H",
        "check": lambda h, a: a == 0,
    })
    out.append({
        "market": "Clean sheet", "selection": f"{away} keep clean sheet",
        "prob": m["clean_sheet_away"], "pick_team": away, "pick_label": "CS_A",
        "check": lambda h, a: h == 0,
    })

    # ---- Correct score (top 3) ------------------------------------------
    # Long-shot territory — probabilities 5–15%. Kept for Aggressive tier.
    for idx, cs in enumerate((m.get("top_scores") or [])[:3]):
        gh, ga = int(cs["h"]), int(cs["a"])
        out.append({
            "market": "Correct Score",
            "selection": f"Exactly {home} {gh}–{ga} {away}",
            "prob": float(cs["p"]),
            "pick_team": f"{gh}-{ga}", "pick_label": f"CS{idx}",
            "check": (lambda gh_, ga_: (lambda h, a: h == gh_ and a == ga_))(gh, ga),
        })

    # ---- Draw @ 90' as its own selection --------------------------------
    if pred.get("draw_at_90"):
        out.append({
            "market": "Draw @ 90'", "selection": "Match tied after 90 mins",
            "prob": float(pred["draw_at_90"]),
            "pick_team": "Draw @ 90", "pick_label": "D90",
            "check": lambda h, a: h == a,
        })

    # ---- HT result ------------------------------------------------------
    # Backtest scoring uses HT goals if present in the fixture row (set on
    # the pred dict by the pool loader). If missing, check=None so the row
    # scores as unresolved and Aggressive filters skip it.
    # Only when half-time was actually modelled. Without a trained HT Poisson,
    # predict() falls back to "half the full-time goals" — and a league lands
    # on that fallback because its results feed has no HTHG/HTAG column, which
    # is the same reason the pick could never be settled. "Newells Old Boys
    # HT_ht_draw" sat on the record as a loss for that reason: an estimate we
    # published, then had no way to score.
    ht_ok = bool(pred.get("ht_modelled"))
    for lbl, key, side in ([] if not ht_ok else [
        (f"{home} lead at HT", "ht_home", "H"),
        (f"{away} lead at HT", "ht_away", "A"),
        ("Level at HT",         "ht_draw", "D"),
    ]):
        if pred.get(key, 0) >= 0.30:
            out.append({
                "market": "Half-time result", "selection": lbl,
                "prob": float(pred[key]),
                "pick_team": lbl, "pick_label": f"HT_{key}",
                "check": (lambda s: (lambda h, a, _s=s: None))(side),
            })

    # ---- Draw No Bet -----------------------------------------------------
    if "dnb_home" in pred:
        out.append({
            "market": "Draw No Bet",
            "selection": f"{home} DNB (stake back on draw)",
            "prob": float(pred["dnb_home"]),
            "pick_team": home, "pick_label": "DNB_H",
            "check": lambda h, a: None if h == a else h > a,
        })
        out.append({
            "market": "Draw No Bet",
            "selection": f"{away} DNB (stake back on draw)",
            "prob": float(pred["dnb_away"]),
            "pick_team": away, "pick_label": "DNB_A",
            "check": lambda h, a: None if h == a else h < a,
        })

    # ---- Asian Handicap ±0.5 --------------------------------------------
    if "ah_home_plus_0_5" in pred:
        out.append({
            "market": "Asian Handicap",
            "selection": f"{home} -0.5 (must win)",
            "prob": float(pred["ah_home_minus_0_5"]),
            "pick_team": home, "pick_label": "AH_H-0.5",
            "check": lambda h, a: h > a,
        })
        out.append({
            "market": "Asian Handicap",
            "selection": f"{home} +0.5 (win or draw)",
            "prob": float(pred["ah_home_plus_0_5"]),
            "pick_team": home, "pick_label": "AH_H+0.5",
            "check": lambda h, a: h >= a,
        })
        out.append({
            "market": "Asian Handicap",
            "selection": f"{away} -0.5 (must win)",
            "prob": float(pred["ah_away_minus_0_5"]),
            "pick_team": away, "pick_label": "AH_A-0.5",
            "check": lambda h, a: a > h,
        })
        out.append({
            "market": "Asian Handicap",
            "selection": f"{away} +0.5 (win or draw)",
            "prob": float(pred["ah_away_plus_0_5"]),
            "pick_team": away, "pick_label": "AH_A+0.5",
            "check": lambda h, a: a >= h,
        })

    # ---- Corners Over/Under ---------------------------------------------
    # Held back from the ranked pool. Backtest (2 seasons × 7,540 European
    # matches) shows negative Brier skill (-0.005 to -0.011): the aux
    # Poissons are noisier than the base rate, so recommending these picks
    # loses money on average. Predictions are still returned via /predict
    # for paid-tier informational display — only the ranking/rec pathway
    # is suppressed until we improve the underlying regressor.
    # Re-tested 19 Nov 2026 on two time-ordered holdouts (22,846 matches):
    # corner-history inputs and a negative-binomial spread still fail the bar,
    # and an exploratory GLM is overconfident in its most confident Overs
    # (O9.5 at 60-70% by 4.8 pp, O10.5 at 50-60% by 3.3 pp). See
    # reports/model-inputs-trial-2026-11-19.md before trying again.

    # ---- Cards Over/Under ------------------------------------------------
    # Held back from the ranked pool. A leak-free, time-ordered audit of
    # 15,722 held-out fixtures found that 60%+ cards probabilities overstate
    # the result frequency by roughly 5–9 percentage points. The settled
    # production ledger shows the same direction. Keep cards in /predict for
    # informational display, but do not promote them into AI Picks or the
    # accumulator pool until a later holdout validates improved calibration.

    # Filter by minimum probability threshold
    return [x for x in out if x["prob"] >= MIN_PROB]


# ---------------------------------------------------------------------------
# Pool
# ---------------------------------------------------------------------------
def _pool_backtest(n_per_league: int = 8, max_age_days: int = 30) -> list[dict]:
    """Leak-free backtest pool: the last N matches per league (within the
    last `max_age_days` window), carried as FULL parquet rows (pre-match
    feature columns + actual result + bookmaker odds).

    Returning whole rows lets `rank_multi_market` score each fixture with
    `predict_from_row`, which uses only pre-kickoff features — instead of
    `predict_match`, whose team snapshot has already absorbed the result. That
    snapshot leak is what made the old backtest 'track record' look better than
    live performance.

    The `max_age_days` cutoff prevents end-of-season stale rows (e.g. May EPL
    when we're serving in July) from crowding out fresh in-season leagues in
    the global rank. Landing page's 'last matchday' section wants recent
    results, not a 2-month cross-section."""
    rows: list[dict] = []
    cutoff = pd.Timestamp.utcnow().tz_localize(None) - pd.Timedelta(days=max_age_days)
    for code in all_codes():
        parquet = league_data_dir(code, ROOT) / "processed.parquet"
        if not parquet.exists():
            continue
        df = pd.read_parquet(parquet)
        df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
        df = df[df["Date"].notna() & (df["Date"] >= cutoff)]
        df = df.sort_values("Date").tail(n_per_league)
        for rec in df.to_dict("records"):
            rec["league"] = code
            rec["date"] = rec.get("Date")
            rec["home"] = rec.get("HomeTeam")
            rec["away"] = rec.get("AwayTeam")
            rec["actual_FTHG"] = rec.get("FTHG")
            rec["actual_FTAG"] = rec.get("FTAG")
            rec["actual_FTR"] = rec.get("FTR")
            rows.append(rec)
    return rows


def _pool_upcoming(n_per_league: int = 25,
                   horizon_days: int = 30,
                   in_season_cutoff_days: int = 14) -> list[dict]:
    """
    Upcoming pool built from real fixtures where available.

    Priority per league:
      1. fixtures.csv from disk (freshest from `python -m club.fetch_fixtures`).
         Only rows with a future Date AND no FTHG.
      2. If no future fixtures exist for the league, SKIP it.

    Season-awareness gate (added 2026-07):
      A league is only "active" if its NEAREST upcoming fixture is within
      `in_season_cutoff_days` (default 14). Pre-season leagues (EPL 25d out,
      Bundesliga 31d, Serie A 25d, La Liga 18d, Ligue 1 24d) are SKIPPED so
      we never surface matches from leagues whose season hasn't kicked off.
      In-season fill-ins (Brasileirão, Liga MX, Nordics, Argentine, Japanese)
      keep flowing. The gate auto-transitions: once a pre-season league is
      within 14 days of its first match, it enters the pool.
    """
    now = pd.Timestamp.utcnow()
    horizon = now + pd.Timedelta(days=horizon_days)
    active_cutoff = now + pd.Timedelta(days=in_season_cutoff_days)
    rows = []
    for code in all_codes():
        fixtures_csv = league_data_dir(code, ROOT) / "fixtures.csv"
        if not fixtures_csv.exists():
            continue
        try:
            df = pd.read_csv(fixtures_csv)
        except Exception:
            continue
        if df.empty or "Date" not in df.columns:
            continue
        df["Date"] = pd.to_datetime(df["Date"], errors="coerce", utc=True)
        upcoming = df[df["Date"].notna() & (df["Date"] >= now.normalize()) & (df["Date"] <= horizon)]
        if "FTHG" in upcoming.columns:
            upcoming = upcoming[upcoming["FTHG"].isna()]
        # Schedule-only rows (team with no model history) must never be priced.
        if "Predictable" in upcoming.columns:
            upcoming = upcoming[upcoming["Predictable"] != False]  # noqa: E712
        # Season-awareness: skip leagues whose nearest match is more than
        # `in_season_cutoff_days` away. This filters pre-season Euro top-5
        # while keeping in-season fill-ins live.
        if upcoming.empty or upcoming["Date"].min() > active_cutoff:
            continue
        upcoming = upcoming.sort_values("Date").head(n_per_league)
        for rec in upcoming.to_dict("records"):
            rec["league"] = code
            rec["date"] = pd.Timestamp(rec["Date"])
            rec["home"] = rec.get("HomeTeam")
            rec["away"] = rec.get("AwayTeam")
            rec["actual_FTHG"] = np.nan
            rec["actual_FTAG"] = np.nan
            rec["actual_FTR"] = None
            rows.append(rec)
    return rows


def _date_proximity_boost(match_date) -> float:
    """Bubble today's fixtures to the top of value/confidence rankings so
    users always see what's playing NOW ahead of same-quality picks a week
    out. Mirrors the boost in `club.top_picks`. Returns 1.0 for anything
    beyond ~3 days out."""
    if match_date is None:
        return 1.0
    try:
        md = pd.to_datetime(match_date, utc=True).normalize()
    except Exception:
        return 1.0
    today = pd.Timestamp.utcnow().normalize()
    days = (md - today).days
    if days <= 0:
        return 1.4
    if days == 1:
        return 1.2
    if days <= 3:
        return 1.1
    return 1.0


# ---------------------------------------------------------------------------
# Main ranking
# ---------------------------------------------------------------------------
# In-process TTL cache for the candidate set, mirroring club/top_picks.py.
#
# Building candidates means running predict_match over every fixture in the
# pool and extracting every market from each — measured at 15s warm and up to
# 55s under load on Railway, on EVERY request, because this path had no cache
# while rank_diverse_pool beside it did. Any client timeout short enough to be
# usable was therefore guaranteed to fire, which is what sent the web app to
# its stale bundled snapshot and put already-played fixtures under "Upcoming
# Picks".
#
# Keyed on mode alone: `n` and `min_edge` only affect the cheap filter/cap
# stage below, so one computation serves every caller regardless of how many
# picks they asked for. Busted by invalidate_multi_market_cache() from
# /admin/refresh, same as the other cache.
_MM_CACHE: dict[str, tuple[float, list[dict]]] = {}
_MM_TTL_SEC = int(os.environ.get("PICKS_CACHE_TTL_SEC", "1800"))


_MM_REBUILDING: set[str] = set()
_MM_LOCK = threading.Lock()


def _refresh_in_background(mode: str, n: int, min_edge: float) -> None:
    """Rebuild the candidate cache without blocking the caller."""
    with _MM_LOCK:
        if mode in _MM_REBUILDING:
            return
        _MM_REBUILDING.add(mode)

    def _run() -> None:
        try:
            _MM_CACHE.pop(mode, None)      # force the slow path
            rank_multi_market(n=n, mode=mode, min_edge=min_edge)
        except Exception as e:
            print(f"! background pick refresh failed ({e}) — serving previous window")
        finally:
            with _MM_LOCK:
                _MM_REBUILDING.discard(mode)

    threading.Thread(target=_run, daemon=True).start()


def invalidate_multi_market_cache() -> None:
    """Drop cached candidates so the next request recomputes."""
    _MM_CACHE.clear()


def _rank_from_candidates(all_candidates: list[dict], n: int,
                          min_edge: float) -> list[dict]:
    """Filter, diversify and cap a candidate set. Cheap — no model calls,
    so it runs per request while the candidates themselves are cached."""
    def market_family(m: str, label: str = "") -> str:
        if m.startswith("Over/Under"):   return "totals"
        if m.startswith("Corners O/U"):  return "corners"
        if m.startswith("Cards O/U"):    return "cards"
        if m == "Double Chance":         return "dc"
        if m == "1X2":                   return "1x2"
        if m == "BTTS":                  return "btts"
        if m == "Correct Score":         return "cs"
        # Draw No Bet is the same directional view as the 1X2 win — fold it in
        # so one match can't fill the pick list with three flavours of "Team X".
        if m == "Draw No Bet":           return "1x2"
        # Asian Handicap ±0.5 is 1X2 (-0.5, must win) or Double Chance (+0.5,
        # win-or-draw) in disguise — fold by the actual selection, not market
        # name, so per-match diversity can't emit duplicate views.
        if m == "Asian Handicap":        return "1x2" if "-0.5" in label else "dc"
        if m == "Half-time result":      return "ht"
        return m.lower()

    # Market pool: model agrees with (or beats) the market on this selection
    # (edge >= min_edge, default 0), ranked by the market-anchored probability —
    # most-likely-first among picks the model endorses. Fallback pool: no market
    # to price against (soft leagues) or the model actively dislikes the price —
    # ranked by model confidence so the product always has picks to show.
    def _in_market_pool(c: dict) -> bool:
        return c["has_market"] and c["edge"] >= min_edge

    value = [c for c in all_candidates if _in_market_pool(c)]
    fallback = [c for c in all_candidates if not _in_market_pool(c)]
    value.sort(key=lambda x: -x["value_score"])
    fallback.sort(key=lambda x: -x["confidence"])

    # Loosened from max(6, n // 2) → max(8, n // 2 + 2). With n=25 (Diamond
    # cap) old formula gave 12 per league; new gives 14 so a big league week
    # (all 5 EPL matches active) doesn't get chopped down.
    per_league_cap = max(8, n // 2 + 2)
    kept: list[dict] = []
    match_family_used: dict[tuple, set] = {}
    league_count: dict[str, int] = {}

    def _consume(pool_list: list[dict]) -> None:
        for c in pool_list:
            if len(kept) >= n:
                return
            key = (c["league"], c["home"], c["away"])
            fams = match_family_used.get(key, set())
            fam = market_family(c["market"], c["pick_label"])
            if fam in fams:
                continue
            if league_count.get(c["league"], 0) >= per_league_cap:
                continue
            kept.append(c)
            fams.add(fam); match_family_used[key] = fams
            league_count[c["league"]] = league_count.get(c["league"], 0) + 1

    _consume(value)
    _consume(fallback)
    return kept


def rank_multi_market(n: int = 10, mode: str = "backtest",
                      min_edge: float = MIN_EDGE) -> list[dict]:
    """Rank picks by **expected value against real bookmaker odds**, not by raw
    model confidence.

    A high-probability "banker" priced below its fair odds is a losing bet; a
    mid-probability pick offered above fair value is a winning one. So every
    selection is compared to the de-vigged market price: picks whose edge clears
    `min_edge` form the value pool (sorted by EV / edge, highest first). Matches
    in soft leagues with no odds — where we can't verify value — fall back to a
    confidence ranking and are appended after the value picks, flagged
    `has_market=False`.
    """
    cached = _MM_CACHE.get(mode)
    if cached:
        age = time.time() - cached[0]
        if age < _MM_TTL_SEC:
            return _rank_from_candidates(cached[1], n=n, min_edge=min_edge)
        # Stale, but usable. Serving it and refreshing behind the request is
        # the difference between "the site is sometimes slow" and never.
        # Expiring hard meant one unlucky visitor every 30 minutes paid the
        # full rebuild — measured at 14.5s here and 16.3s for the pool — while
        # everyone else got 0.15s. Picks change on the daily refresh, so a
        # few extra seconds of staleness costs nothing; a 15-second wait does.
        _refresh_in_background(mode, n, min_edge)
        return _rank_from_candidates(cached[1], n=n, min_edge=min_edge)

    pool = _pool_backtest() if mode == "backtest" else _pool_upcoming()
    if not pool:
        return []

    all_candidates = []
    for row in pool:
        league = row["league"]
        home, away = row["home"], row["away"]
        try:
            if mode == "backtest":
                pred = predict_from_row(row, league, home=home, away=away)
            else:
                pred = predict_match(home, away, league=league)
        except Exception:
            continue

        book = _book_table(row)
        actual_fthg = row.get("actual_FTHG")
        has_actual = actual_fthg is not None and not pd.isna(actual_fthg)

        markets = _extract_markets(pred, home, away)
        for mk in markets:
            prob = mk["prob"]
            vf = _value_fields(prob, book.get(mk["pick_label"]))
            # Display the market-anchored blend when a market exists — it's the
            # best-calibrated probability we have. The raw model number stays
            # available as `model_prob` for transparency.
            display_prob = vf["p_eval"] if vf["has_market"] else prob
            fair_odds = to_odds(display_prob)

            correct: bool | None = None
            actual_score: tuple[int, int] | None = None
            if has_actual:
                actual_score = (int(actual_fthg), int(row["actual_FTAG"]))
                if mk["check"] is not None:
                    correct = bool(mk["check"](actual_score[0], actual_score[1]))

            # Confidence = probability × how much it beats 50/50 baseline
            # × date-proximity boost so today's fixtures bubble ahead of
            # same-quality picks a week out.
            margin = max(0.0, display_prob - 0.5)
            date_boost = _date_proximity_boost(row.get("date"))
            confidence = float(display_prob * (1.0 + margin) * date_boost)

            all_candidates.append({
                "league": league,
                "league_name": LEAGUES[league]["name"],
                "flag": LEAGUES[league]["flag"],
                "date": row["date"],
                "home": home, "away": away,
                "market": mk["market"],
                "selection": mk["selection"],
                "pick_label": mk["pick_label"],
                "pick_team": mk["pick_team"],
                "pick_prob": float(display_prob),
                "model_prob": float(prob),
                "fair_odds": float(fair_odds),
                "book_odds": vf["book_odds"],
                "book_prob": vf["book_prob"],
                "edge": vf["edge"],
                "ev": vf["ev"],
                "kelly": vf["kelly"],
                "has_market": vf["has_market"],
                # value_score also gets the date-proximity boost so today's
                # value picks (the primary ranker for /picks?mode=upcoming)
                # surface ahead of same-EV picks a week out. None (no market)
                # stays None — those flow through the fallback path.
                "value_score": (float(vf["value_score"] * date_boost)
                                if vf["value_score"] is not None else None),
                "confidence": confidence,
                "expected_score": pred.get("most_likely_score", (1, 1)),
                "actual_score": (
                    {"home": actual_score[0], "away": actual_score[1]}
                    if actual_score else None
                ),
                "correct": correct,
                "reasons": _value_reasons(vf) + _market_reasons(mk, pred, home, away),
            })

    _MM_CACHE[mode] = (time.time(), all_candidates)
    return _rank_from_candidates(all_candidates, n=n, min_edge=min_edge)


def _value_reasons(vf: dict) -> list[str]:
    """Lead reason describing the market comparison (empty when no odds)."""
    if not vf.get("has_market"):
        return []
    agree = "agrees with" if abs(vf["edge"]) < 0.02 else (
        "rates this higher than" if vf["edge"] > 0 else "rates this lower than")
    if vf.get("book_odds") is not None:
        bits = [f"Market-checked: model {agree} the book (price {vf['book_odds']:.2f}, "
                f"{vf['book_prob']:.0%} implied; model tilt {vf['edge']:+.1%})."]
        if vf["ev"] > 0 and vf["kelly"] > 0:
            bits.append(f"At that price the blended probability yields {vf['ev']:+.1%} EV "
                        f"(Kelly stake {vf['kelly']:.1%} of bank).")
        return bits
    return [f"Market-checked: model {agree} the de-vigged book price "
            f"({vf['book_prob']:.0%} implied; tilt {vf['edge']:+.1%})."]


def _market_reasons(mk: dict, pred: dict, home: str, away: str) -> list[str]:
    """One-line reasons customized per market type."""
    prob = mk["prob"]
    m = mk["market"]
    lam_h = pred.get("lambda_home", 1.4)
    lam_a = pred.get("lambda_away", 1.1)
    total_xg = lam_h + lam_a

    reasons = []
    if m == "1X2":
        reasons.append(
            f"Estimated chance: {prob:.0%} — well above the 33% baseline, but not a guarantee."
        )
        if abs(lam_h - lam_a) >= 0.6:
            reasons.append(
                f"Expected goal gap: {home} {lam_h:.1f} vs {away} {lam_a:.1f}."
            )
    elif m == "Double Chance":
        reasons.append(
            f"Covers 2 of 3 outcomes — {prob:.0%} chance of avoiding a loss."
        )
    elif m == "BTTS":
        if "Yes" in mk["selection"] or "Both" in mk["selection"]:
            reasons.append(
                f"Both teams expected to score — xG total ~{total_xg:.1f}."
            )
        else:
            reasons.append(
                f"Low-variance match likely — expected total goals ~{total_xg:.1f}."
            )
    elif m.startswith("Over/Under"):
        line = m.split()[-1]
        if "Over" in mk["selection"]:
            reasons.append(
                f"Combined xG {total_xg:.1f} strongly favours Over {line}."
            )
        else:
            reasons.append(
                f"Combined xG {total_xg:.1f} — model expects a tight game."
            )
    elif m == "Clean sheet":
        reasons.append(
            f"Model expects opponent to be shut out ({prob:.0%} probability)."
        )
    elif m == "Correct Score":
        reasons.append(
            f"Most likely single scoreline out of ~50 combinations."
        )

    # Common bullet — model fair price. Real EV vs the book (when we have odds)
    # is prepended separately by `_value_reasons`; the old "flat 1u EV" line here
    # was algebraically always 0.00 (bet at your own fair odds → zero edge).
    reasons.append(f"Model fair odds @ {to_odds(prob):.2f} ({prob:.0%} implied).")
    return reasons[:4]


def render_pick_line(p: dict) -> str:
    prob = p["pick_prob"]
    date_str = p["date"].strftime("%a %d %b") if p.get("date") is not None and not pd.isna(p["date"]) else "TBD"
    header = f"{p['flag']}  {p['league_name']} — {date_str}"
    line = f"{p['home']} vs {p['away']}"
    market = f"[{p['market']}] {p['selection']} @ {p['fair_odds']:.2f}  ({prob:.0%})"
    if p.get("has_market"):
        book = f"{p['book_odds']:.2f}" if p.get("book_odds") is not None else f"{p['book_prob']:.0%} imp."
        ev = f"  EV {p['ev']:+.0%}" if p.get("book_odds") is not None else ""
        market += f"   [book {book}  edge {p['edge']:+.1%}{ev}]"
    result = ""
    if p.get("actual_score"):
        mark = "✅" if p["correct"] else "❌"
        result = (f"  → actual {p['home']} {p['actual_score']['home']}–"
                  f"{p['actual_score']['away']} {p['away']}  {mark}")
    return f"{header}\n{line}\n{market}{result}"


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--n", type=int, default=10)
    p.add_argument("--mode", choices=["backtest", "upcoming"], default="backtest")
    args = p.parse_args()

    picks = rank_multi_market(n=args.n, mode=args.mode)
    if not picks:
        print("No picks generated. Model may not be trained.")
        return

    correct = sum(1 for p in picks if p["correct"] is True)
    scored = sum(1 for p in picks if p["correct"] is not None)
    print(f"\n=== 🎯 Top {len(picks)} multi-market picks ({args.mode}) ===")
    if scored:
        print(f"    Backtest: {correct}/{scored} correct\n")
    for i, pick in enumerate(picks, 1):
        print(f"\n─── #{i} ─────")
        print(render_pick_line(pick))


if __name__ == "__main__":
    main()
