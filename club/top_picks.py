"""
AI Top Picks — highest-confidence matches across all 12 leagues.

Confidence score for a match:
    confidence = max_prob × margin × (1 + 2·max(edge, 0))
      · max_prob = the highest of P(H/D/A)
      · margin   = max_prob − second-highest
      · edge     = max_prob − Bet365 implied prob for that outcome (if odds available)

Two data modes:
  · backtest — score model on the LAST N matches of 2025/26 already in
               processed.parquet, compare to actual results (10/10, 8/10 etc).
  · upcoming — pull real fixtures from data/{CODE}/fixtures.csv when populated
               (during the season); falls back to top-confidence synthetic
               matchups otherwise.

Reasoning: pure template — pick the 3 strongest signals per match from a
domain-aware phrase-map. Deterministic, free, and screenshot-consistent.

CLI:
  python -m club.top_picks --n 10 --mode backtest
  python -m club.top_picks --n 10 --mode upcoming --edge 0.03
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
from club.predict import load_artifacts, predict_match, to_odds

ROOT = Path(__file__).resolve().parent

# In-process TTL cache for `rank_top_picks`. Picks refresh weekly via the
# Thursday cron and change little between calls, so caching for 30 min hides
# the 60-90s cold-start compute cost behind the first request in each window.
# Cache is busted immediately by `invalidate_picks_cache()` which the
# `/admin/refresh` endpoint calls after the weekly cron completes.
_PICKS_CACHE: dict[tuple, tuple[float, list[dict]]] = {}
_PICKS_TTL_SEC = int(os.environ.get("PICKS_CACHE_TTL_SEC", "1800"))


_PICKS_REBUILDING: set = set()
_PICKS_LOCK = threading.Lock()


def _rebuild_async(key, builder) -> None:
    """Recompute a cache entry off the request path.

    Both readers in this module expired hard, so once every TTL a single
    visitor absorbed the whole rebuild — 16.3s measured on /picks/pool — while
    every other request that window took 0.15s. That is precisely the shape of
    "the site is sometimes slow". Stale data here is a few minutes old at
    worst; the daily refresh is what actually changes it.
    """
    with _PICKS_LOCK:
        if key in _PICKS_REBUILDING:
            return
        _PICKS_REBUILDING.add(key)

    def _run():
        try:
            _PICKS_CACHE[key] = (time.time(), builder())
        except Exception as e:
            print(f"! background rebuild failed for {key} ({e})")
        finally:
            with _PICKS_LOCK:
                _PICKS_REBUILDING.discard(key)

    threading.Thread(target=_run, daemon=True).start()


def invalidate_picks_cache() -> None:
    """Drop all cached picks — called after a data refresh so users don't
    see stale predictions for a matchweek that just kicked off."""
    _PICKS_CACHE.clear()
    # Also drop the diverse-pool cache used by the accumulator builder.
    try:
        _POOL_CACHE.clear()
    except NameError:
        pass   # module reload edge case; cache not yet defined


# -----------------------------------------------------------------------------
# Confidence
# -----------------------------------------------------------------------------
def _confidence(p_home: float, p_draw: float, p_away: float,
                book_probs: tuple[float, float, float] | None = None) -> tuple[float, str, float]:
    """
    Return (confidence, pick_label, edge).
    pick_label is one of 'H', 'D', 'A'.
    """
    probs = [p_home, p_draw, p_away]
    labels = ["H", "D", "A"]
    idx_top = int(np.argmax(probs))
    max_p = probs[idx_top]
    second_p = sorted(probs, reverse=True)[1]
    margin = max_p - second_p

    edge = 0.0
    if book_probs is not None:
        edge = float(max_p - book_probs[idx_top])

    conf = float(max_p * margin * (1 + 2 * max(edge, 0)))
    return conf, labels[idx_top], edge


# -----------------------------------------------------------------------------
# Reasoning ("elegant reason mode") — template-based
# -----------------------------------------------------------------------------
def _reason_bullets(pred: dict, home: str, away: str, pick_label: str) -> list[str]:
    """
    Return up to 4 short reason bullets for the pick.

    We look at signed features (positive → favours home).
    For an away pick we flip direction; for a draw pick we highlight parity.
    """
    def sig(v: float) -> float:
        # sign multiplier depending on pick
        if pick_label == "H":
            return v
        if pick_label == "A":
            return -v
        return -abs(v)  # for draws — reward small magnitudes

    lam_h = pred["lambda_home"]
    lam_a = pred["lambda_away"]

    # Extract from _row() features via a fresh call — pred already carries these
    # attributes in the metadata we pass in.
    m = pred.get("_features", {})
    elo_diff = m.get("elo_diff", 0.0)
    form_pts_diff = m.get("form_diff_pts5", 0.0)
    home_streak = m.get("home_streak_unbeaten", 0.0)
    away_streak = m.get("away_streak_unbeaten", 0.0)
    home_wins_streak = m.get("home_streak_wins", 0.0)
    away_wins_streak = m.get("away_streak_wins", 0.0)
    att_diff = m.get("att_diff", 0.0)
    def_diff = m.get("def_diff", 0.0)  # higher = home concedes more

    pick_team = home if pick_label == "H" else (away if pick_label == "A" else "either side")
    opp = away if pick_label == "H" else (home if pick_label == "A" else "opponent")

    candidates: list[tuple[float, str]] = []

    # Elo gap
    # A draw's "level" bullets fire only when the gap really is small. They
    # used to sit inside the "gap is big" branch, so they claimed parity
    # exactly when the sides were apart.
    e_sig = sig(elo_diff)
    if pick_label == "D":
        if abs(elo_diff) < 30:
            candidates.append((50.0, "Elo ratings within ±30 — the model sees a level contest"))
    elif abs(elo_diff) >= 30:
        if e_sig >= 150:
            candidates.append((e_sig, f"Big Elo edge (+{abs(elo_diff):.0f}) — {pick_team} clearly the stronger side"))
        elif e_sig >= 60:
            candidates.append((e_sig, f"Elo edge (+{abs(elo_diff):.0f}) favours {pick_team}"))
        elif e_sig >= 30:
            candidates.append((e_sig, f"Slight Elo edge (+{abs(elo_diff):.0f}) to {pick_team}"))

    # Form (points/game gap in last 5)
    fp_sig = sig(form_pts_diff)
    if pick_label == "D":
        if abs(form_pts_diff) < 0.4:
            candidates.append((25.0, "Form near-identical over the last 5 matches"))
    elif abs(form_pts_diff) >= 0.4:
        if fp_sig >= 0.8:
            candidates.append((fp_sig * 100, f"{pick_team} averaging {abs(form_pts_diff):.1f} more pts/game than {opp} lately"))
        elif fp_sig >= 0.4:
            candidates.append((fp_sig * 80, f"Recent form nudges {pick_team} ahead by {abs(form_pts_diff):.1f} pts/gm"))

    # Winning / unbeaten streak
    if pick_label == "H":
        if home_wins_streak >= 3:
            candidates.append((home_wins_streak * 15, f"{home} on a {int(home_wins_streak)}-match win streak"))
        elif home_streak >= 5:
            candidates.append((home_streak * 8, f"{home} unbeaten in {int(home_streak)}"))
    elif pick_label == "A":
        if away_wins_streak >= 3:
            candidates.append((away_wins_streak * 15, f"{away} on a {int(away_wins_streak)}-match win streak"))
        elif away_streak >= 5:
            candidates.append((away_streak * 8, f"{away} unbeaten in {int(away_streak)}"))

    # Attack / defence quality
    if pick_label == "H":
        if att_diff > 0.15 and def_diff < -0.10:
            candidates.append((80.0, f"{home} outrank {away} on BOTH attack and defence ratings"))
        elif att_diff > 0.15:
            candidates.append((60.0, f"{home}'s attack rating clearly above {away}'s"))
        elif def_diff < -0.15:
            candidates.append((60.0, f"{home}'s defence rating clearly above {away}'s"))
    elif pick_label == "A":
        if att_diff < -0.15 and def_diff > 0.10:
            candidates.append((80.0, f"{away} outrank {home} on BOTH attack and defence ratings"))
        elif att_diff < -0.15:
            candidates.append((60.0, f"{away}'s attack rating clearly above {home}'s"))
        elif def_diff > 0.15:
            candidates.append((60.0, f"{away}'s defence rating clearly above {home}'s"))

    # No head-to-head bullet. The model stopped using head-to-head on
    # 2026-11-19, and for upcoming fixtures the value here was a neutral 1.5
    # placeholder, never a real record: every draw pick could read "H2H record
    # split evenly (1.5 pts/gm)" with no meetings looked at. A reason must
    # describe something the model actually priced.

    # Expected goals — supporting bullet
    total_xg = lam_h + lam_a
    if pick_label == "H" and lam_h - lam_a >= 0.6:
        candidates.append((40.0, f"Poisson model expects {home} to outscore {away} by ~{lam_h - lam_a:.1f} goals"))
    elif pick_label == "A" and lam_a - lam_h >= 0.6:
        candidates.append((40.0, f"Poisson model expects {away} to outscore {home} by ~{lam_a - lam_h:.1f} goals"))
    elif pick_label == "D" and abs(lam_h - lam_a) < 0.3 and total_xg < 2.4:
        candidates.append((30.0, f"Low-scoring game likely (xG total ~{total_xg:.1f})"))

    # Home advantage — a passive supporting note for home picks
    if pick_label == "H":
        candidates.append((15.0, f"Home advantage tilts marginal edges toward {home}"))

    # Rank and take top 4
    candidates.sort(key=lambda x: -x[0])
    seen: set[str] = set()
    out: list[str] = []
    for _, text in candidates:
        if text in seen:
            continue
        seen.add(text)
        out.append(text)
        if len(out) >= 4:
            break

    if not out:
        out.append("Model finds this match tight — favours it only marginally.")
    return out


# -----------------------------------------------------------------------------
# Pool builders
# -----------------------------------------------------------------------------
def _pool_backtest(n_per_league: int = 12, max_age_days: int = 30) -> pd.DataFrame:
    """Latest N matches per league from the last `max_age_days` window.

    The age cutoff excludes end-of-season Euro dead data (e.g. May EPL when
    we're serving in July) so the global rank isn't dominated by stale rows —
    fresh in-season leagues (BRA/ARG/MLS/SWE/NOR/MEX) surface instead."""
    rows = []
    cutoff = pd.Timestamp.utcnow().tz_localize(None) - pd.Timedelta(days=max_age_days)
    for code in all_codes():
        parquet = league_data_dir(code, ROOT) / "processed.parquet"
        if not parquet.exists():
            continue
        df = pd.read_parquet(parquet)
        df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
        df = df[df["Date"].notna() & (df["Date"] >= cutoff)]
        df = df.sort_values("Date").tail(n_per_league)
        for r in df.itertuples(index=False):
            rows.append({
                "league": code, "date": r.Date,
                "home": r.HomeTeam, "away": r.AwayTeam,
                "actual_FTHG": r.FTHG, "actual_FTAG": r.FTAG, "actual_FTR": r.FTR,
                "b365_p_home": getattr(r, "b365_p_home", np.nan),
                "b365_p_draw": getattr(r, "b365_p_draw", np.nan),
                "b365_p_away": getattr(r, "b365_p_away", np.nan),
                # Features for reasoning
                "elo_diff": r.elo_diff,
                "att_diff": r.att_diff, "def_diff": r.def_diff,
                "form_diff_pts5": r.form_diff_pts5,
                "home_streak_unbeaten": r.home_streak_unbeaten,
                "away_streak_unbeaten": r.away_streak_unbeaten,
                "home_streak_wins": r.home_streak_wins,
                "away_streak_wins": r.away_streak_wins,
            })
    return pd.DataFrame(rows)


def _current_season_teams(code: str, top_n: int | None = None) -> list[str]:
    """The set of teams that actually played in the most recent season.

    When `top_n` is set, returns only the strongest `top_n` teams (by latest
    Elo from the trained model). Used by `_pool_upcoming` to keep the fallback
    synthetic pool bounded — otherwise 20 teams × 19 opponents × 12 leagues =
    ~4500 predictions per request, which times out on Railway's shared CPU.
    """
    parquet = league_data_dir(code, ROOT) / "processed.parquet"
    df = pd.read_parquet(parquet)
    latest_season = sorted(df["season"].unique())[-1]
    latest = df[df["season"] == latest_season]
    teams = set(latest["HomeTeam"].tolist() + latest["AwayTeam"].tolist())
    if top_n is None or len(teams) <= top_n:
        return sorted(teams)
    # Rank by latest Elo from the trained artifact and keep the top N.
    try:
        a = load_artifacts(code)
        elos = a.get("elo_latest", {})
        ranked = sorted(
            [t for t in teams if t in elos],
            key=lambda t: elos[t],
            reverse=True,
        )
        return ranked[:top_n]
    except (FileNotFoundError, KeyError):
        return sorted(teams)[:top_n]


def _feature_row_from_artifacts(code: str, home: str, away: str) -> dict:
    """
    Reconstruct the same feature values predict_match uses internally, so the
    reasoning generator has real Elo / att-def / form numbers to talk
    about even for synthetic fixtures.
    """
    a = load_artifacts(code)
    elo = a["elo_latest"]; att = a["att_latest"]; dfn = a["def_latest"]
    form = a["form_latest"]
    if home not in elo or away not in elo:
        raise KeyError(f"unknown team in {code}: {home} or {away}")
    h, w = form[home], form[away]
    return {
        "elo_diff": elo[home] - elo[away],
        "att_diff": att[home] - att[away],
        "def_diff": dfn[home] - dfn[away],
        "form_diff_pts5": h["pts5"] - w["pts5"],
        "home_streak_unbeaten": h.get("streak_unbeaten", 0),
        "away_streak_unbeaten": w.get("streak_unbeaten", 0),
        "home_streak_wins": h.get("streak_wins", 0),
        "away_streak_wins": w.get("streak_wins", 0),
    }


def _pool_upcoming(n_per_league: int = 20,
                   horizon_days: int = 30,
                   in_season_cutoff_days: int = 14) -> pd.DataFrame:
    """
    Real upcoming fixtures only (data/{code}/fixtures.csv). Leagues without
    a fixtures.csv are SKIPPED — we don't publish predictions for hypothetical
    matchups that aren't actually scheduled.

    Season-awareness (added 2026-07):
    - Only fixtures within `horizon_days` (default 30) are considered.
    - A league is "active" only if its NEAREST upcoming fixture is within
      `in_season_cutoff_days` (default 14). Pre-season leagues (EPL 25d out,
      Bundesliga 31d, etc.) are skipped so we don't recommend matches from
      leagues whose season hasn't kicked off — while in-season fill-ins
      (Brasileirão, Liga MX, Nordics, Argentine) keep flowing.
    """
    now = pd.Timestamp.utcnow()
    horizon = now + pd.Timedelta(days=horizon_days)
    active_cutoff = now + pd.Timedelta(days=in_season_cutoff_days)

    rows = []
    for code in all_codes():
        fixtures = league_data_dir(code, ROOT) / "fixtures.csv"
        if not fixtures.exists():
            continue
        df = pd.read_csv(fixtures)
        if df.empty or "Date" not in df.columns:
            continue
        # utc=True normalises tz-aware feed datetimes and tz-naive
        # football-data rows to a single tz-aware column so comparisons
        # against `now` don't crash.
        df["Date"] = pd.to_datetime(df["Date"], errors="coerce", utc=True)
        upcoming = df[df["Date"].notna()
                      & (df["Date"] >= now.normalize())
                      & (df["Date"] <= horizon)]
        if "FTHG" in upcoming.columns:
            upcoming = upcoming[upcoming["FTHG"].isna()]
        # fixtures.csv now carries rows the model can't price (a promoted club
        # with no history). They belong on the schedule but never in a pick.
        if "Predictable" in upcoming.columns:
            upcoming = upcoming[upcoming["Predictable"] != False]  # noqa: E712
        # Season-awareness gate: if the league's nearest scheduled match is
        # more than `in_season_cutoff_days` away, treat it as pre-season and
        # skip. Prevents EPL/La Liga/Bundesliga pre-season fixtures showing up
        # as "upcoming picks" while the season hasn't started.
        if upcoming.empty or upcoming["Date"].min() > active_cutoff:
            continue
        upcoming = upcoming.sort_values("Date").head(n_per_league)
        for r in upcoming.itertuples(index=False):
            try:
                feats = _feature_row_from_artifacts(code, r.HomeTeam, r.AwayTeam)
            except (KeyError, FileNotFoundError):
                continue
            rows.append({
                "league": code, "date": pd.to_datetime(r.Date, errors="coerce", utc=True),
                "home": r.HomeTeam, "away": r.AwayTeam,
                "actual_FTHG": np.nan, "actual_FTAG": np.nan, "actual_FTR": np.nan,
                "b365_p_home": np.nan, "b365_p_draw": np.nan, "b365_p_away": np.nan,
                **feats,
            })
    return pd.DataFrame(rows)


def _date_proximity_boost(match_date) -> float:
    """Bubble today's fixtures to the top: matches happening now/very soon get
    a confidence multiplier so the ranking surfaces them ahead of equal-quality
    picks scheduled a week out. Applied by both `rank_diverse_pool` and
    `rank_multi_market` — the model should always foreground games the user
    can actually bet on TODAY."""
    if match_date is None:
        return 1.0
    try:
        md = pd.to_datetime(match_date, utc=True).normalize()
    except Exception:
        return 1.0
    today = pd.Timestamp.utcnow().normalize()
    days = (md - today).days
    if days <= 0:  # today or (very rarely) in-play
        return 1.4
    if days == 1:
        return 1.2
    if days <= 3:
        return 1.1
    return 1.0


# -----------------------------------------------------------------------------
# Main ranking
# -----------------------------------------------------------------------------
def rank_top_picks(n: int = 10, mode: str = "backtest",
                   edge_filter: float | None = None) -> list[dict]:
    """Return the top-N ranked picks. Caches the FULL ranking (top ~200)
    for `_PICKS_TTL_SEC` so every subsequent call in the window is a slice
    of an already-computed list — turns 60s cold hits into ~1ms warm hits."""
    key = (mode, edge_filter)
    now = time.time()
    entry = _PICKS_CACHE.get(key)
    if entry is not None:
        ts, cached = entry
        if now - ts < _PICKS_TTL_SEC:
            return cached[:n]
        # Stale but usable — hand it back and refresh behind the request.
        _rebuild_async(key, lambda: _rank_top_picks_uncached(
            mode=mode, edge_filter=edge_filter, cap=200))
        return cached[:n]
    full = _rank_top_picks_uncached(mode=mode, edge_filter=edge_filter, cap=200)
    _PICKS_CACHE[key] = (now, full)
    return full[:n]


def _rank_top_picks_uncached(mode: str = "backtest",
                              edge_filter: float | None = None,
                              cap: int = 200) -> list[dict]:
    pool = _pool_backtest() if mode == "backtest" else _pool_upcoming()
    if pool.empty:
        return []

    scored = []
    for row in pool.itertuples(index=False):
        try:
            pred = predict_match(row.home, row.away, league=row.league)
        except (KeyError, Exception):
            continue

        # Book probs (if we have them)
        book_probs = None
        if not any(pd.isna(x) for x in
                   (row.b365_p_home, row.b365_p_draw, row.b365_p_away)):
            book_probs = (row.b365_p_home, row.b365_p_draw, row.b365_p_away)

        conf, pick_label, edge = _confidence(
            pred["p_home"], pred["p_draw"], pred["p_away"], book_probs,
        )
        if edge_filter is not None and book_probs is not None and edge < edge_filter:
            continue

        # Attach features to pred for reasoning
        pred["_features"] = {
            k: getattr(row, k, 0.0) for k in [
                "elo_diff", "att_diff", "def_diff", "form_diff_pts5",
                "home_streak_unbeaten", "away_streak_unbeaten",
                "home_streak_wins", "away_streak_wins",
            ]
        }
        reasons = _reason_bullets(pred, row.home, row.away, pick_label)

        pick_team = row.home if pick_label == "H" else (
            row.away if pick_label == "A" else "Draw")
        pick_prob = {"H": pred["p_home"], "D": pred["p_draw"], "A": pred["p_away"]}[pick_label]

        # Was the pick correct? (backtest only)
        correct: bool | None = None
        if not pd.isna(row.actual_FTR):
            correct = (row.actual_FTR == pick_label)

        actual_score = None
        if not pd.isna(row.actual_FTHG):
            actual_score = (int(row.actual_FTHG), int(row.actual_FTAG))

        scored.append({
            "league": row.league,
            "league_name": LEAGUES[row.league]["name"],
            "flag": LEAGUES[row.league]["flag"],
            "date": row.date,
            "home": row.home, "away": row.away,
            "pick_label": pick_label,
            "pick_team": pick_team,
            "pick_prob": pick_prob,
            "fair_odds": to_odds(pick_prob),
            "book_odds": (to_odds(book_probs[["H", "D", "A"].index(pick_label)])
                          if book_probs else None),
            "edge": edge,
            "confidence": conf,
            "p_home": pred["p_home"], "p_draw": pred["p_draw"], "p_away": pred["p_away"],
            "lambda_home": pred["lambda_home"], "lambda_away": pred["lambda_away"],
            "expected_score": pred["most_likely_score"],
            "actual_score": actual_score,
            "correct": correct,
            "reasons": reasons,
        })

    scored.sort(key=lambda x: -x["confidence"])

    # Diversity: no team appears more than MAX_PER_TEAM times, no league more
    # than MAX_PER_LEAGUE times. Avoids top-N being dominated by one giant.
    MAX_PER_TEAM = 1
    MAX_PER_LEAGUE = 3
    kept = []
    team_count: dict[str, int] = {}
    league_count: dict[str, int] = {}
    for p in scored:
        # Only the picked team counts toward its per-team cap.
        picked = p["pick_team"]
        if team_count.get(picked, 0) >= MAX_PER_TEAM:
            continue
        if league_count.get(p["league"], 0) >= MAX_PER_LEAGUE:
            continue
        kept.append(p)
        team_count[picked] = team_count.get(picked, 0) + 1
        league_count[p["league"]] = league_count.get(p["league"], 0) + 1
        if len(kept) >= cap:
            break
    return kept


# -----------------------------------------------------------------------------
# Diverse pool — for the accumulator builder
# -----------------------------------------------------------------------------
# The regular `rank_top_picks` sorts by confidence, so its top-N is always
# heavy favourites (odds 1.1–1.7). The accumulator's "Go big" tier needs
# picks at 1.85+ odds — with a banker-only pool it can never fill.
# `rank_diverse_pool` mixes: top-N by confidence (safe/balanced fodder) +
# top-N by odds (aggressive fodder), deduped, with a looser per-league cap
# so a single busy weekend can supply enough legs.
_POOL_CACHE: dict[tuple, tuple[float, list[dict]]] = {}


def _rebuild_pool_async(cache_key, mode, n_bankers, n_value,
                        max_per_league, max_per_match, max_per_market_family) -> None:
    """Recompute the diverse pool off the request path."""
    with _PICKS_LOCK:
        if cache_key in _PICKS_REBUILDING:
            return
        _PICKS_REBUILDING.add(cache_key)

    def _run():
        try:
            rank_diverse_pool(mode=mode, n_bankers=n_bankers, n_value=n_value,
                              max_per_league=max_per_league,
                              max_per_match=max_per_match,
                              max_per_market_family=max_per_market_family,
                              _force_rebuild=True)
        except Exception as e:
            print(f"! background pool rebuild failed ({e})")
        finally:
            with _PICKS_LOCK:
                _PICKS_REBUILDING.discard(cache_key)

    threading.Thread(target=_run, daemon=True).start()


#: The pool has to be able to fill the LARGEST tier allowance, with enough
#: slack left for the kicked-off filter to take its share.
#:
#: It could not. The knobs below were 30/30 with a 15-per-family and
#: 5-per-league cap, which built about 28 picks — while Diamond advertises 40
#: a day. A Diamond member therefore could not reach their allowance at any
#: hour, and by evening, once the day's fixtures had started, the pool was
#: down to 12. Reported as "it says 40 picks but my pool shows 20".
#:
#: Supply was never the problem: the same slate offered 7,930 viable market
#: selections across 429 fixtures in 29 leagues. The caps were simply sized
#: below the product they were feeding.
#:
#: Measured on that slate at 18:49 UTC, with most of the day already played:
#:     30/30, family 15, league 5   ->  28 built,  12 usable
#:     60/60, family 30, league 8   ->  52 built,  32 usable
#:     90/90, family 40, league 10  ->  78 built,  58 usable   <- chosen
#:    120/120, family 60, league 12 -> 115 built,  95 usable
#:
#: 90/90 cleared Diamond's weekday 40. Since 14 Nov 2026 the accumulator pool
#: doubles on Saturdays and Sundays like AI Picks (Diamond 80), and 58 usable
#: late in the day cannot fill that, so the pool uses the 120/120 row, with
#: the family cap at the allowance so a one-market slate cannot become the
#: ceiling. max_per_league stays at the measured 12: weekend slates run 20+
#: leagues (70-106 matches a day, Oct-Nov 2026). max_per_match stays at 2:
#: legs from the same fixture are correlated, the accumulator builder refuses
#: more than one of them anyway, and a third would displace a usable pick.
_LARGEST_TIER_ALLOWANCE = 80


def rank_diverse_pool(mode: str = "upcoming",
                       n_bankers: int = 120,
                       n_value: int = 120,
                       max_per_league: int = 12,
                       max_per_match: int = 2,
                       max_per_market_family: int = 80,
                       _force_rebuild: bool = False) -> list[dict]:
    """Return a market-diverse pool for the accumulator engine.

    For every match we now extract every viable market selection
    (1X2, Double Chance, BTTS, Over/Under 1.5/2.5/3.5, Correct Score,
    Clean Sheet) via `_extract_markets`, generate market-appropriate
    reasoning, and rank across markets globally. Diversity caps ensure
    users don't get 40 identical "Home to win" picks — a real slip mixes
    "BTTS Yes" + "Over 2.5" + "Team X to win" + occasional Correct Score.

    Cached for `_PICKS_TTL_SEC`. Cache key includes all knobs so tuning
    doesn't stale old results.
    """
    from club.multi_market_picks import _extract_markets

    # v6 = pool sized to fill the largest tier allowance (see above)
    cache_key = ("diverse_v6", mode, n_bankers, n_value, max_per_league,
                 max_per_match, max_per_market_family)
    now = time.time()
    # _force_rebuild skips the READ, not the write. The background rebuild used
    # to pop the entry first to force the slow path, which meant a rebuild that
    # raised left no cache at all — the next visitor then paid the full build
    # for a pool that had been perfectly good a moment earlier. Bypassing the
    # read instead keeps the old pool serving until a new one genuinely exists.
    entry = None if _force_rebuild else _POOL_CACHE.get(cache_key)
    if entry is not None:
        ts, cached = entry
        if now - ts < _PICKS_TTL_SEC:
            return cached
        # Stale: serve it and rebuild behind the request. This is the 16.3s
        # call — the accumulator's whole pool — so it is the one most worth
        # never making a user wait for.
        _rebuild_pool_async(cache_key, mode, n_bankers, n_value,
                            max_per_league, max_per_match, max_per_market_family)
        return cached

    pool_df = _pool_backtest() if mode == "backtest" else _pool_upcoming()
    if pool_df.empty:
        return []

    scored: list[dict] = []
    for row in pool_df.itertuples(index=False):
        try:
            pred = predict_match(row.home, row.away, league=row.league)
        except (KeyError, Exception):
            continue

        # Snapshot feature data on `pred` for reasoning generators.
        pred["_features"] = {
            k: getattr(row, k, 0.0) for k in (
                "elo_diff", "att_diff", "def_diff", "form_diff_pts5",
                "home_streak_unbeaten", "away_streak_unbeaten",
                "home_streak_wins", "away_streak_wins",
            )
        }

        try:
            selections = _extract_markets(pred, row.home, row.away)
        except Exception:
            continue

        for sel in selections:
            prob = float(sel["prob"])
            if prob < 0.35 or prob > 0.95:
                # Skip near-certain (odds < 1.05, no point) and long shots
                # below our client-side confidence floor (< 35% is unusable).
                continue
            fair = to_odds(prob)
            reasons = _market_reason_bullets(pred, row.home, row.away, sel)
            # Confidence score: prob × market family weight × date proximity.
            # Date proximity bubbles today's fixtures ahead of same-quality
            # picks scheduled a week out so users always see what's playing now.
            weight = _market_weight(sel["market"])
            match_date = pd.to_datetime(getattr(row, "date", None), errors="coerce")
            confidence = prob * weight * _date_proximity_boost(match_date)
            scored.append({
                "league": row.league,
                "league_name": LEAGUES[row.league]["name"],
                "flag": LEAGUES[row.league]["flag"],
                "date": match_date,
                "home": row.home, "away": row.away,
                "pick_team": sel["pick_team"], "pick_label": sel["pick_label"],
                "market": sel["market"], "selection": sel["selection"],
                "pick_prob": prob, "fair_odds": float(fair),
                "book_odds": None, "edge": 0.0, "confidence": float(confidence),
                "expected_score": {"home": int(round(pred["lambda_home"])),
                                   "away": int(round(pred["lambda_away"]))},
                "actual_score": None, "correct": None,
                "reasons": reasons,
            })

    # ---- Cross-league qualifier fixtures (UCL/UEL/UECL Q) ------------
    # Elo-only prediction because both teams come from different domestic
    # leagues we can't jointly model. Only 1X2 + Double Chance surfaced
    # (no Poisson-derived markets). Slightly de-weighted so full-model
    # picks outrank Elo-only picks on ties.
    #
    # We keep these SEPARATE from `scored` so the domestic diversity caps
    # don't push them out. They get their own reserved slots (up to
    # `n_cross_league_reserved`) merged into the final pool after the
    # main ranking. Otherwise 30+ domestic bankers with tighter data
    # crowd them out entirely — defeats the "add UEFA coverage" goal.
    cross_league = _cross_league_picks()
    n_cross_league_reserved = 8

    # Internationals get their own reserved slots for the same reason the
    # UEFA ties do: the domestic diversity caps would crowd them out entirely
    # during exactly the window where they are the only football on.
    try:
        international = _international_picks()
    except Exception as e:                      # noqa: BLE001 - never fatal
        print(f"! [international] pick build failed: {e}")
        international = []
    n_international_reserved = 10

    # ---- Ranking + diversity caps ------------------------------------
    # Two flavour buckets: bankers (high prob, low odds) + value (mid prob,
    # moderate odds — actual accumulator sweet spot).
    scored.sort(key=lambda x: -x["confidence"])
    bankers = [p for p in scored if p["pick_prob"] >= 0.60][:n_bankers]

    half = max(1, n_value // 2)
    balanced_value = [
        p for p in scored
        if 0.55 <= p["pick_prob"] <= 0.75
        and 1.45 <= p["fair_odds"] <= 3.00
    ][:half]
    aggressive_value = [
        p for p in scored
        if 0.45 <= p["pick_prob"] <= 0.55
        and 1.85 <= p["fair_odds"] <= 3.50
    ][:half]
    value = _interleave(balanced_value, aggressive_value)

    seen: set[tuple] = set()
    per_match: dict[tuple, int] = {}
    per_league: dict[str, int] = {}
    per_family: dict[str, int] = {}
    combined: list[dict] = []

    def _try_add(p: dict, ignore_family_cap: bool = False) -> bool:
        pick_key = (p["league"], p["home"], p["away"], p["market"], p["selection"])
        if pick_key in seen:
            return False
        match_key = (p["league"], p["home"], p["away"])
        family = _market_family(p["market"])
        if per_match.get(match_key, 0) >= max_per_match:
            return False
        if per_league.get(p["league"], 0) >= max_per_league:
            return False
        if not ignore_family_cap and per_family.get(family, 0) >= max_per_market_family:
            return False
        seen.add(pick_key)
        per_match[match_key] = per_match.get(match_key, 0) + 1
        per_league[p["league"]] = per_league.get(p["league"], 0) + 1
        per_family[family] = per_family.get(family, 0) + 1
        combined.append(p)
        return True

    for p in _interleave(bankers, value):
        _try_add(p)

    # Reserve slots for cross-league picks — sort by their internal
    # confidence, then add up to `n_cross_league_reserved`. Ignore the
    # family cap for these since the whole point is they widen coverage
    # beyond the family limits domestic picks already filled.
    cross_league.sort(key=lambda x: -x["confidence"])
    added_cl = 0
    for p in cross_league:
        if added_cl >= n_cross_league_reserved:
            break
        if _try_add(p, ignore_family_cap=True):
            added_cl += 1
    if cross_league:
        print(f"[cross_league] added {added_cl} of {len(cross_league)} picks to final pool")

    # Round-robin across competitions, not straight down the confidence sort.
    #
    # Sorting by confidence alone handed all ten slots to AFCON qualifying,
    # because CAF groups contain the biggest mismatches and a mismatch scores
    # highest. A reader during an international window would have seen ten
    # African qualifiers and no Nations League at all. Taking the best from
    # each competition in turn keeps the window representative of the football
    # actually being played.
    by_comp: dict[str, list[dict]] = {}
    for p in sorted(international, key=lambda x: -x["confidence"]):
        by_comp.setdefault(p["league"], []).append(p)
    interleaved: list[dict] = []
    while any(by_comp.values()):
        for comp in list(by_comp):
            if by_comp[comp]:
                interleaved.append(by_comp[comp].pop(0))
    international = interleaved

    added_intl = 0
    for p in international:
        if added_intl >= n_international_reserved:
            break
        if _try_add(p, ignore_family_cap=True):
            added_intl += 1
    if international:
        print(f"[international] added {added_intl} of {len(international)} picks to final pool")

    _POOL_CACHE[cache_key] = (now, combined)
    return combined


def _market_family(market: str) -> str:
    """Group markets so the diversity cap treats sibling markets as one."""
    if market.startswith("Over/Under"): return "totals"
    if market == "Double Chance":       return "dc"
    if market == "1X2":                 return "1x2"
    if market == "BTTS":                return "btts"
    if market == "Correct Score":       return "cs"
    if market == "Clean sheet":         return "cs2"
    if market == "Draw @ 90'":          return "d90"
    return market.lower()


def _market_weight(market: str) -> float:
    """Weight markets by punter-relevance so the ranker leans toward what
    users actually stake on. 1X2 baseline gets a boost (it's the staple),
    BTTS + Over 2.5 stay favoured (Naija-native markets), Over 1.5 demoted
    (technically strong but too-low odds for accumulator use), long shots
    down-weighted."""
    if market == "1X2":                 return 1.10   # actual punter staple
    if market == "BTTS":                return 1.05
    if market == "Over/Under 2.5":      return 1.05   # accumulator sweet spot
    if market == "Over/Under 3.5":      return 0.95
    if market == "Over/Under 1.5":      return 0.75   # too-low odds, boring
    if market == "Double Chance":       return 0.85   # low odds, boring
    if market == "Clean sheet":         return 0.90
    if market == "Correct Score":       return 0.80   # long shot territory
    if market == "Draw @ 90'":          return 0.85
    return 1.00


def _market_reason_bullets(pred: dict, home: str, away: str, sel: dict) -> list[str]:
    """Return 2-4 concise reasoning bullets for a pick, tailored to its
    market. 1X2 picks reuse the rich `_reason_bullets` generator. Other
    markets get market-specific bullets built from Poisson lambdas + form.
    """
    market = sel["market"]
    label  = sel["pick_label"]
    if market == "1X2":
        return _reason_bullets(pred, home, away, label)

    lam_h = pred["lambda_home"]
    lam_a = pred["lambda_away"]
    total_xg = lam_h + lam_a
    prob_pct = round(sel["prob"] * 100)
    feats = pred.get("_features") or {}
    form_diff = feats.get("form_diff_pts5", 0.0)
    elo_diff = feats.get("elo_diff", 0.0)

    def form_note(favours_home: bool) -> str | None:
        if abs(form_diff) < 0.4:
            return None
        team = home if (form_diff > 0) == favours_home else away
        return f"{team} on the better form (+{abs(form_diff):.1f} pts/gm last 5)"

    out: list[str] = []

    if market == "BTTS":
        if label == "BTTS_Y":
            out.append(f"Model gives BTTS Yes {prob_pct}% — both sides averaging goals")
            out.append(f"Expected: {home} ~{lam_h:.1f} / {away} ~{lam_a:.1f} goals (Poisson)")
            if total_xg >= 2.6:
                out.append(f"High-scoring game likely (xG total ~{total_xg:.1f})")
        else:
            out.append(f"BTTS No {prob_pct}% — one side likely shut out")
            weaker = away if lam_a < lam_h else home
            out.append(f"{weaker}'s attack projected below 1 goal ({min(lam_h, lam_a):.2f})")

    elif market.startswith("Over/Under"):
        line = float(market.split(" ")[-1])
        if label.startswith("O"):
            out.append(f"Over {line} at {prob_pct}% — Poisson projects {total_xg:.1f} total goals")
            if lam_h >= 1.5 and lam_a >= 1.0:
                out.append(f"Both attacks expected to score ({lam_h:.1f} + {lam_a:.1f})")
            fn = form_note(True)
            if fn: out.append(fn)
        else:
            out.append(f"Under {line} at {prob_pct}% — Poisson projects only {total_xg:.1f} goals")
            if total_xg < line:
                out.append(f"Both sides projected under 1.5 goals each — cagey tie")

    elif market == "Double Chance":
        if label == "1X":
            out.append(f"{home} not to lose at {prob_pct}% — safety net over pure win")
            if elo_diff >= 30:
                out.append(f"Elo edge (+{elo_diff:.0f}) plus home advantage tilts it their way")
        elif label == "X2":
            out.append(f"{away} not to lose at {prob_pct}%")
            if elo_diff <= -30:
                out.append(f"Elo edge ({elo_diff:.0f}) favours {away}")
        else:   # "12" — no draw
            out.append(f"Someone wins ({prob_pct}%) — model rates a draw unlikely")
            if abs(elo_diff) >= 100:
                stronger = home if elo_diff > 0 else away
                out.append(f"Big Elo gap (|{elo_diff:.0f}|) — {stronger} clearly stronger")

    elif market == "Clean sheet":
        team = home if label == "CS_H" else away
        opp  = away if label == "CS_H" else home
        opp_xg = lam_a if label == "CS_H" else lam_h
        out.append(f"{team} clean sheet at {prob_pct}%")
        out.append(f"{opp}'s attack projected at only {opp_xg:.2f} goals")

    elif market == "Correct Score":
        out.append(f"Exact scoreline {sel['selection'].split(' ',1)[1]} at {prob_pct}% — long shot")
        out.append(f"Poisson centre: {lam_h:.1f} - {lam_a:.1f} expected")

    elif market == "Draw @ 90'":
        out.append(f"Match tied at 90' — {prob_pct}%, close on paper")
        out.append(f"Expected goals nearly level ({lam_h:.1f} vs {lam_a:.1f})")

    return out[:4] if out else [f"Model rates this at {prob_pct}%"]


def _cross_league_picks() -> list[dict]:
    """Fetch upcoming UCL/UEL/UECL qualifier fixtures and generate
    Elo-only 1X2 + Double Chance picks. Returns scored dicts ready to
    merge into the main pool. Skips gracefully if the priors registry
    isn't populated or the fixture feed returns nothing."""
    from club.cross_league import (
        fetch_uefa_qualifier_fixtures, predict_cross_league, UEFA_COMPS,
        _load_registry,
    )
    from club.multi_market_picks import _extract_markets

    # Diagnostic so silent failures (missing priors file, feed outage,
    # blocked outbound) surface in the Railway log rather than just
    # producing an empty pool.
    reg = _load_registry()
    print(f"[cross_league] priors: {len(reg)} teams loaded")

    out: list[dict] = []
    for code in UEFA_COMPS:
        try:
            fixtures = fetch_uefa_qualifier_fixtures(code)
        except Exception as e:
            print(f"[cross_league] {code}: fixture feed down ({type(e).__name__})")
            continue
        print(f"[cross_league] {code}: {len(fixtures)} fixtures with both teams known")
        for fx in fixtures:
            pred = predict_cross_league(fx["home"], fx["away"])
            if pred is None:
                continue
            try:
                selections = _extract_markets(pred, fx["home"], fx["away"])
            except Exception:
                continue
            for sel in selections:
                prob = float(sel["prob"])
                if prob < 0.35 or prob > 0.95:
                    continue
                # Only 1X2 + Double Chance for cross-league — the Poisson
                # markets in _extract_markets read m["btts_yes"] etc. which
                # are None here, so they get skipped by the None check on
                # prob above. Belt-and-braces filter in case that fails.
                if sel["market"] not in ("1X2", "Double Chance"):
                    continue
                fair = to_odds(prob)
                reasons = _cross_league_reasons(pred, fx["home"], fx["away"], sel)
                # De-weight cross-league picks slightly so full-model picks
                # win ranking ties — reflects real confidence gap. Same date
                # proximity boost so today's UEFA qualifiers surface too.
                confidence = (
                    prob * _market_weight(sel["market"]) * 0.90
                    * _date_proximity_boost(fx["date"])
                )
                out.append({
                    "league": fx["code"],
                    "league_name": fx["name"],
                    "flag": fx["flag"],
                    "date": fx["date"],
                    "home": fx["home"], "away": fx["away"],
                    "pick_team": sel["pick_team"], "pick_label": sel["pick_label"],
                    "market": sel["market"], "selection": sel["selection"],
                    "pick_prob": prob, "fair_odds": float(fair),
                    "book_odds": None, "edge": 0.0, "confidence": float(confidence),
                    "expected_score": {"home": int(round(pred["lambda_home"])),
                                       "away": int(round(pred["lambda_away"]))},
                    "actual_score": None, "correct": None,
                    "reasons": reasons,
                })
    return out


def _international_picks() -> list[dict]:
    """Elo-only picks for upcoming national-team fixtures.

    Mirrors _cross_league_picks: same Elo-only shape, same 1X2 + Double
    Chance restriction, same de-weighting so full-model club picks win a
    ranking tie. It exists because domestic football empties during an
    international window — measured on the September 2026 break, 10 of 21 days
    carried one fixture or fewer.

    fetch_international_fixtures defaults to publishable competitions only, so
    friendlies never reach this function. That is deliberate and is the whole
    of the product half of the friendly rule: a friendly still moves a rating,
    it simply never becomes a pick.
    """
    from club.international import (fetch_international_fixtures,
                                    international_model_status,
                                    predict_international)
    from club.multi_market_picks import _extract_markets

    # National-team Elo failed the current market sanity check badly enough
    # that it must not create automated selections while the replacement is
    # being validated. This check happens before the fixture feed call so a
    # paused model also costs no upstream requests. Missing approval or stale
    # data both fail closed; Match Predictor has its own clearly-labelled
    # review surface and is not governed by this publication path.
    status = international_model_status()
    if not status["ready_for_automated_picks"]:
        print(f"[international] automated picks paused: {status['state']}")
        return []

    fixtures = fetch_international_fixtures(days_ahead=21)
    print(f"[international] {len(fixtures)} publishable fixtures with both nations priced")

    out: list[dict] = []
    for fx in fixtures:
        pred = predict_international(
            fx["home"], fx["away"],
            home_advantage=0.0 if fx.get("neutral_site") else None,
            competition=fx["code"],
        )
        if pred is None:
            # One or both nations lack the minimum senior-match history.
            continue
        try:
            selections = _extract_markets(pred, fx["home"], fx["away"])
        except Exception:
            continue
        for sel in selections:
            prob = float(sel["prob"])
            if prob < 0.35 or prob > 0.95:
                continue
            # Elo alone supports 1X2 and Double Chance. Anything Poisson-derived
            # would be invention: there is no attack/defence model for nations.
            if sel["market"] not in ("1X2", "Double Chance"):
                continue
            fair = to_odds(prob)
            confidence = (
                prob * _market_weight(sel["market"]) * 0.90
                * _date_proximity_boost(fx["date"])
            )
            out.append({
                "league": fx["code"],
                "league_name": fx["name"],
                "flag": fx["flag"],
                "date": fx["date"],
                "home": fx["home"], "away": fx["away"],
                "pick_team": sel["pick_team"], "pick_label": sel["pick_label"],
                "market": sel["market"], "selection": sel["selection"],
                "pick_prob": prob, "fair_odds": float(fair),
                "book_odds": None, "edge": 0.0, "confidence": float(confidence),
                "expected_score": {"home": int(round(pred["lambda_home"])),
                                   "away": int(round(pred["lambda_away"]))},
                "actual_score": None, "correct": None,
                "reasons": _international_reasons(pred, fx, sel),
            })
    return out


def _international_reasons(pred: dict, fx: dict, sel: dict) -> list[str]:
    """Reasoning bullets for a national-team pick.

    Says plainly what the number is built from. These picks have no form,
    lineup or injury input — squads assemble days before kickoff — and
    pretending otherwise would be the kind of confident vagueness the rest of
    this product avoids.
    """
    diff = pred["_features"]["elo_diff"]
    pct = round(sel["prob"] * 100)
    stronger = fx["home"] if diff >= 0 else fx["away"]
    return [
        f"{sel['pick_label']} at {pct}% — from national-team ratings only.",
        f"{stronger} rates {abs(diff):.0f} Elo points higher over eight years "
        f"of {fx['name']} and comparable fixtures.",
        "No form or lineup input: international squads assemble days before "
        "kickoff, so late withdrawals are not priced.",
    ]


def _cross_league_reasons(pred: dict, home: str, away: str, sel: dict) -> list[str]:
    """Reasoning bullets for Elo-only cross-league picks. Honest about
    the limitation (Elo-only, no form/lineup data)."""
    elo_diff = pred["_features"]["elo_diff"]
    prob_pct = round(sel["prob"] * 100)
    label = sel["pick_label"]

    out = [f"⚡ Elo-only prediction (cross-league match, no form data)"]

    if label == "H":
        if elo_diff >= 100:
            out.append(f"{home} rated {int(elo_diff)} Elo above {away} — clear favourite")
        elif elo_diff >= 30:
            out.append(f"Slight Elo edge (+{int(elo_diff)}) to {home}, plus home advantage")
        else:
            out.append(f"Close on Elo (Δ {int(elo_diff)}) — home advantage tips it {home}'s way")
    elif label == "A":
        if elo_diff <= -100:
            out.append(f"{away} rated {int(abs(elo_diff))} Elo above {home} — even accounting for home advantage")
        elif elo_diff <= -30:
            out.append(f"{away} has an Elo edge ({int(abs(elo_diff))} pts) big enough to overcome home advantage")
        else:
            out.append(f"Near-level Elo, model gives {away} slight edge on the road")
    elif label == "D":
        out.append(f"Elo essentially level (Δ {int(elo_diff)}) — model rates a draw at {prob_pct}%")
    elif label == "1X":
        out.append(f"{home} avoids defeat at {prob_pct}% — home advantage + no big Elo gap against")
    elif label == "X2":
        out.append(f"{away} avoids defeat at {prob_pct}% — Elo suggests they're competitive on the road")
    elif label == "12":
        out.append(f"Someone wins at {prob_pct}% — Elo suggests the draw is unlikely for this tie")

    return out


def _interleave(a: list, b: list) -> list:
    """Round-robin merge two lists. Preserves the order of each list."""
    out = []
    it_a, it_b = iter(a), iter(b)
    while True:
        added = False
        try:
            out.append(next(it_a)); added = True
        except StopIteration:
            pass
        try:
            out.append(next(it_b)); added = True
        except StopIteration:
            pass
        if not added:
            break
    return out


# -----------------------------------------------------------------------------
# Renderers
# -----------------------------------------------------------------------------
def _conf_bar(pct: float, width: int = 10) -> str:
    filled = int(round(pct * width))
    return "█" * filled + "░" * (width - filled)


def render_pick_text(p: dict) -> str:
    date_str = p["date"].strftime("%a %d %b %H:%M") if pd.notna(p["date"]) else "TBD"
    header = f"{p['flag']}  {p['league_name']} — {date_str}"
    matchup = f"{p['home']} vs {p['away']}"
    pick_line = f"Pick: {p['pick_team']} @ {p['fair_odds']}"

    lines = [
        header, matchup, pick_line, "─" * 48,
        f"Estimated chance  {_conf_bar(p['pick_prob'])}  {p['pick_prob']:.0%}",
    ]
    if p["book_odds"] is not None:
        lines.append(f"Edge vs Bet365           {p['edge']:+.1%}  (book price {p['book_odds']})")
    lines.append(f"Expected score          {p['home']} {p['expected_score'][0]} – "
                 f"{p['expected_score'][1]} {p['away']}")
    if p["actual_score"] is not None:
        mark = "✅ CORRECT" if p["correct"] else "❌ MISSED"
        lines.append(f"Actual score            {p['home']} {p['actual_score'][0]} – "
                     f"{p['actual_score'][1]} {p['away']}   {mark}")
    lines.append("")
    lines.append("Why the model backs this:")
    for r in p["reasons"]:
        lines.append(f"  • {r}")
    return "\n".join(lines)


def render_picks_markdown(picks: list[dict]) -> str:
    correct_count = sum(1 for p in picks if p["correct"] is True)
    total_scored = sum(1 for p in picks if p["correct"] is not None)
    out = ["# 🎯 AI Top Picks — Top 10 across 12 leagues", ""]
    if total_scored:
        out.append(f"**Backtest result:** {correct_count}/{total_scored} correct")
        out.append("")
    for i, p in enumerate(picks, 1):
        out.append(f"### #{i} · {p['flag']} {p['league_name']} — {p['home']} vs {p['away']}")
        out.append(f"**Pick:** {p['pick_team']}  · **Estimated chance:** {p['pick_prob']:.0%}  "
                   f"· **Fair odds:** {p['fair_odds']}")
        if p["book_odds"] is not None:
            out.append(f"**Book price:** {p['book_odds']}  · **Edge:** {p['edge']:+.1%}")
        out.append(f"**Expected score:** {p['home']} {p['expected_score'][0]} – "
                   f"{p['expected_score'][1]} {p['away']}")
        if p["actual_score"] is not None:
            mark = "✅" if p["correct"] else "❌"
            out.append(f"**Actual:** {p['home']} {p['actual_score'][0]} – "
                       f"{p['actual_score'][1]} {p['away']} {mark}")
        out.append("")
        for r in p["reasons"]:
            out.append(f"- {r}")
        out.append("")
    return "\n".join(out)


# -----------------------------------------------------------------------------
# CLI
# -----------------------------------------------------------------------------
def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--n", type=int, default=10)
    p.add_argument("--mode", choices=["backtest", "upcoming"], default="backtest")
    p.add_argument("--edge", type=float, default=None,
                   help="Filter — only surface picks where model edge over Bet365 ≥ this")
    p.add_argument("--markdown", action="store_true")
    args = p.parse_args()

    picks = rank_top_picks(n=args.n, mode=args.mode, edge_filter=args.edge)
    if not picks:
        print("No picks — check that models are trained and (for --mode upcoming) fixtures exist.")
        return

    if args.markdown:
        print(render_picks_markdown(picks))
        return

    correct = sum(1 for p in picks if p["correct"] is True)
    scored = sum(1 for p in picks if p["correct"] is not None)
    print(f"\n=== 🎯 Top {len(picks)} AI picks ({args.mode}) ===")
    if scored:
        print(f"    → {correct}/{scored} correct on last-matchday backtest\n")
    for i, pick in enumerate(picks, 1):
        print(f"\n─── #{i} ───────────────────────────────────────────────")
        print(render_pick_text(pick))


if __name__ == "__main__":
    main()
