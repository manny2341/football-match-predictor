"""
Weekly refresh pipeline — meant to run as a Railway cron.

Two operations, both idempotent:

  1. `refresh_upcoming_picks()` — regenerate the top-N picks from
     `club.multi_market_picks.rank_multi_market` and upsert each into the
     `picks_history` table so the leaderboard, track record, and
     accumulator have live data to draw from.

  2. `backfill_results()` — for any pick where `correct IS NULL` and the
     match date has passed, re-scrape the league CSV and try to match by
     (date, home, away). If found, update actual_h / actual_a / correct.

Usage:
    python -m nigeria.refresh                     # both
    python -m nigeria.refresh --only upcoming
    python -m nigeria.refresh --only backfill --n 30

Runs against whatever DB backend is wired via DATABASE_URL — SQLite locally,
Postgres on Railway (see nigeria/db.py).
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

from nigeria.db import (
    ensure_schema, record_pick, get_conn, IS_POSTGRES,
)
from club.leagues import LEAGUES, all_codes, league_data_dir


ROOT = Path(__file__).resolve().parent.parent


# Mirrors CONFIDENCE_MIN / CONFIDENCE_MAX in web/lib/api.ts. Below the floor a
# pick is too speculative to recommend; above the ceiling it is a degenerate
# near-certainty. Enforced at the WRITE so the record and the page agree on
# what was published — the band used to exist only in the browser.
CONFIDENCE_MIN = 0.45
CONFIDENCE_MAX = 0.99


# ---------------------------------------------------------------------------
# Upcoming picks
# ---------------------------------------------------------------------------
def _european_picks() -> list[dict]:
    """Upcoming UCL/UEL/UECL (+ qualifier) picks, shaped like domestic ones.

    Built from the same cross-league path the accumulator pool uses, so the
    committed row and the pick a user sees come from one calculation rather
    than two that can disagree.

    Fixtures whose teams cannot be resolved, or whose league has no measured
    strength offset, are dropped upstream by fetch_uefa_qualifier_fixtures()
    and predict_cross_league(). Nothing uncertain reaches the database.
    """
    from club.cross_league import (UEFA_COMPS, fetch_uefa_qualifier_fixtures,
                                   predict_cross_league)

    out: list[dict] = []
    for code in UEFA_COMPS:
        try:
            fixtures = fetch_uefa_qualifier_fixtures(code)
        except Exception as e:
            print(f"  ! {code}: fixture fetch failed ({e})")
            continue
        for fx in fixtures:
            pred = predict_cross_league(fx["home"], fx["away"])
            if not pred:
                continue
            # 1X2 only. Double Chance is derived for display but a committed
            # row must name a single settleable selection.
            options = (("H", pred["p_home"]), ("D", pred["p_draw"]),
                       ("A", pred["p_away"]))
            label, prob = max(options, key=lambda kv: kv[1])
            out.append({
                "league": code,
                "home": fx["home"],
                "away": fx["away"],
                "date": fx["date"],
                "pick_label": label,
                "pick_team": fx["home"] if label == "H" else (
                    fx["away"] if label == "A" else ""),
                "pick_prob": float(prob),
                "fair_odds": round(1.0 / prob, 2) if prob else None,
                "market": "1X2",
                "selection": label,
                "expected_score": pred.get("most_likely_score"),
                "reasons": ["Cross-league Elo, calibrated for league strength"],
            })
    if out:
        print(f"  · {len(out)} European pick(s) generated")
    return out


def _pool_picks(existing: list[dict]) -> list[dict]:
    """The accumulator's diverse pool, minus anything already being committed.

    One slate, two features. Previously the accumulator read this pool live
    while /picks served a different, banker-only set, so a selection could
    qualify in the builder and be absent from AI Picks for no reason a user
    could see.
    """
    from club.top_picks import rank_diverse_pool

    def key(p):
        d = p.get("date")
        ds = d.isoformat()[:10] if hasattr(d, "isoformat") else str(d)[:10]
        return (ds, p.get("league"), p.get("home"), p.get("away"), p.get("pick_label"))

    have = {key(p) for p in existing}
    extra = [p for p in rank_diverse_pool(mode="upcoming") if key(p) not in have]
    if extra:
        print(f"  · {len(extra)} additional pick(s) from the accumulator pool")
    return extra


def refresh_match_data() -> dict:
    """Bring results, priors and features up to date — in that order.

    The results pass alone was not enough. Everything downstream reads the
    FEATURE table (processed.parquet), not the raw results: the Top 5 report,
    live predictions' form inputs, the pick pools, multi-market picks and the
    season simulations. Production fetched fresh results every night and then
    rebuilt none of that, so the feature table it served was whatever had last
    been committed to git.

    Measured on 2026-10-30: production's results were current to 26 October,
    but its feature table ended on 20 September. The Top 5 report covers the
    last 30 days, found zero matches in that window, and failed every rebuild
    for five weeks with "no leagues produced scored matches" — while serving a
    window that had closed on 22 September to Diamond subscribers. Live
    predictions were reading five-week-old form for the same reason.

    The order is the one CLAUDE.md requires and is not optional:
    build_features reads the priors file for cold-start teams, so priors are
    rebuilt from the new results BEFORE features, never after.

    Never raises. Each stage is independent and a failure in one leaves the
    previous snapshot in place rather than taking the refresh down with it.
    """
    import json as _json

    from club.leagues import all_codes
    from club.scrape_data import scrape_league

    out = {"results": 0, "results_failed": 0, "priors": 0, "features": 0,
           "features_failed": 0}

    print("→ refreshing results…")
    for code in all_codes():
        try:
            scrape_league(code)
            out["results"] += 1
        except Exception as e:                  # noqa: BLE001 - never fatal
            out["results_failed"] += 1
            print(f"  ! {code}: results refresh failed ({e})")
    print(f"→ results refreshed for {out['results']} leagues "
          f"({out['results_failed']} failed)")

    registry = None
    try:
        from club.cross_league_priors import PRIORS_PATH, build_registry
        registry = build_registry(all_codes())
        PRIORS_PATH.parent.mkdir(parents=True, exist_ok=True)
        PRIORS_PATH.write_text(_json.dumps(registry, indent=2, sort_keys=True))
        out["priors"] = len(registry)
        print(f"→ priors rebuilt ({len(registry)} teams)")
    except Exception as e:                      # noqa: BLE001 - never fatal
        print(f"! priors not rebuilt ({e}) — features will use the previous file")

    try:
        from club.build_features import build_league
    except Exception as e:                      # noqa: BLE001 - never fatal
        print(f"! features not rebuilt ({e})")
        return out
    for code in all_codes():
        try:
            if registry is not None:
                build_league(code, prior_registry=registry)
            else:
                build_league(code)
            out["features"] += 1
        except FileNotFoundError:
            pass                                # league has no results yet
        except Exception as e:                  # noqa: BLE001 - never fatal
            out["features_failed"] += 1
            print(f"  ! {code}: features rebuild failed ({e})")
    print(f"→ features rebuilt for {out['features']} leagues "
          f"({out['features_failed']} failed)")
    return out


def refresh_upcoming_picks(n: int = 20) -> int:
    """Regenerate upcoming picks and upsert them into picks_history.

    Before generating picks, we pull the latest real fixtures from
    football-data.co.uk (European leagues) + theSportsDB (MLS). This means
    the Thursday cron predicts on ACTUAL scheduled matches for the coming
    matchweek — not brute-forced hypothetical pairings of top-Elo teams.

    Also busts the in-process picks cache so the very next /picks request
    computes against the fresh data (rather than serving a 30-min-old
    snapshot from before the fixture pull).
    """
    from club.multi_market_picks import rank_multi_market
    from club.fetch_fixtures import fetch_all_fixtures
    from club.top_picks import invalidate_picks_cache
    from nigeria.h2h import invalidate_h2h_cache

    ensure_schema()

    print("→ fetching latest fixtures…")
    try:
        fetch_all_fixtures()
    except Exception as e:
        print(f"! fixture fetch failed ({e}) — falling back to whatever fixtures.csv already exists")

    # Results, for every league — not only the ones with a pick pending.
    #
    # _refresh_results_csv() already re-downloads before grading, but only for
    # leagues holding an ungraded pick. That leaves a loop: a league we are not
    # currently picking never refreshes, so its form and features go stale,
    # so it looks weaker, so it is picked even less. Meanwhile team form on the
    # Coach and the fixture pages reads these files directly and has no other
    # source at all.
    #
    # Railway resets the filesystem on every deploy, so without this pass the
    # committed snapshot is the newest data production ever sees between
    # manual scrapes. Measured before this ran: 21 of 35 leagues more than
    # nine days behind, four of them more than forty.
    refresh_match_data()

    invalidate_picks_cache()
    invalidate_h2h_cache()

    # Keep the Diamond Top-5 report current. It is precomputed because it
    # trains a model per league (~21s), and it used to be a file committed
    # under web/public that only changed on a deploy — so the panel kept
    # claiming "last 30 days" over a window that had closed days earlier.
    # Failure here must not abort the picks refresh: a stale report is worse
    # than no report only if it lies about its window, and the panel now
    # states the window it actually covers.
    try:
        from club.top5_daily import build_report
        build_report(days=30, top=5)
        print("→ regenerated Top 5 daily report")
    except Exception as e:
        print(f"! Top 5 daily report not regenerated ({e}) — panel will show its last window")

    # Refresh player availability alongside the picks.
    #
    # /injuries serves this live with a six-hour cache, so the app is never
    # stale — but the bundled snapshot under web/public/data is the fallback
    # when the API cannot be reached, and nothing was refreshing it. It sat at
    # 2026-07-29 for six weeks while players returned from injury.
    #
    # Failure here must not stop the picks: availability is context, the slate
    # is the product.
    try:
        from nigeria.fpl_fetch import main as refresh_fpl
        refresh_fpl()
    except Exception as e:
        print(f"! FPL availability not refreshed ({e}) — picks unaffected")

    print(f"→ regenerating top {n} upcoming picks…")
    picks = rank_multi_market(n=n, mode="upcoming")
    if not picks:
        print("! nothing generated — model may not be trained")
        return 0

    # European fixtures, committed on the same terms as everything else.
    #
    # These reached users through /picks/pool (the accumulator) without ever
    # being written here, so they were shown but never graded, never counted
    # in the hit rate, and absent from the track record. That contradicts the
    # rule the rest of this file exists to enforce: nothing is shown that is
    # not on the record. Champions League is precisely where someone checks.
    #
    # Elo-only, so 1X2 and Double Chance only — no Poisson markets — and the
    # confidence band below applies to them exactly as it does to domestic
    # picks.
    try:
        picks += _european_picks()
    except Exception as e:
        # A European fetch failure must not cost the domestic slate.
        print(f"! European picks not generated ({e}) — domestic slate unaffected")

    # Commit the accumulator's pool too, so both features draw on ONE slate.
    #
    # rank_multi_market ranks by confidence, so everything it returns is a
    # banker: measured on production, prob 0.76-0.93 and therefore fair_odds
    # 1.07-1.32, because fair odds are 1/prob. The accumulator's Balanced
    # (1.45-3.00) and Go Big (1.85-6.00) bands had ZERO qualifying picks, fell
    # through to a relaxed pass that ignores the odds band, and rebuilt all
    # three tiers from the same strongest picks — which is why Safe, Balanced
    # and Go Big showed the same games.
    #
    # rank_diverse_pool mixes bankers with value selections (prob 0.53-0.93,
    # odds to 1.88) and is what the accumulator already reads live. Committing
    # it means the published slate contains the range the tiers need, and AI
    # Picks and the Accumulator stop deciding eligibility separately.
    try:
        picks += _pool_picks(existing=picks)
    except Exception as e:
        print(f"! diverse pool not committed ({e}) — banker slate unaffected")

    # Apply the display band BEFORE committing.
    #
    # The band lived only in the browser (lib/api.ts), so a pick below the
    # floor was written to picks_history, hidden from /picks, then graded and
    # counted in the hit rate — a pick nobody was ever shown. Eight rows got in
    # that way, including a 42.5% one. The track record says every row was
    # shown to users before kickoff; filtering here is what makes that true in
    # both directions.
    #
    # Keep in step with CONFIDENCE_MIN / CONFIDENCE_MAX in web/lib/api.ts. The
    # client still filters, as a backstop for anything served from elsewhere.
    before = len(picks)
    picks = [p for p in picks
             if CONFIDENCE_MIN <= float(p.get("pick_prob") or 0) <= CONFIDENCE_MAX]
    if before != len(picks):
        print(f"  · dropped {before - len(picks)} pick(s) outside the "
              f"{CONFIDENCE_MIN:.0%}-{CONFIDENCE_MAX:.0%} band before writing")
    if not picks:
        print("! nothing inside the confidence band")
        return 0

    written = 0
    skipped_undated = 0
    failures: list[str] = []
    for p in picks:
        try:
            date_str = ""
            if p.get("date") is not None and not pd.isna(p["date"]):
                date_str = p["date"].isoformat() if hasattr(p["date"], "isoformat") else str(p["date"])
                # Store the calendar date only. The same fixture reaches us with
                # two shapes — '2026-07-26T19:00:00+00:00' from the fixture feed
                # and '2026-07-26T00:00:00' from the model rows — and keeping the
                # time made the unique key treat one match as two, storing the
                # pick twice. 30 production rows were really 21 picks.
                date_str = date_str[:10]

            # A pick with no kickoff date can never be graded: backfill selects
            # on `match_date < today AND match_date != ''`, so an empty date is
            # excluded forever. It also collides on the UNIQUE(match_date,
            # league, home, away) key, letting one undated fixture overwrite
            # another. Dropping it beats storing a row that only ever pollutes
            # the record — 34 of 88 production rows were in this state.
            if not date_str:
                skipped_undated += 1
                continue

            # expected_score is a (home, away) tuple from the Poisson output.
            expected = p.get("expected_score")
            expected_h = expected_a = None
            if isinstance(expected, (tuple, list)) and len(expected) == 2:
                expected_h = int(expected[0])
                expected_a = int(expected[1])
            elif isinstance(expected, dict):
                expected_h = int(expected.get("home", 0)) if expected.get("home") is not None else None
                expected_a = int(expected.get("away", 0)) if expected.get("away") is not None else None

            record_pick(
                match_date=date_str,
                league=p["league"],
                home=p["home"],
                away=p["away"],
                pick_label=p["pick_label"],
                pick_team=p["pick_team"],
                pick_prob=float(p["pick_prob"]),
                confidence=float(p.get("confidence", p["pick_prob"])),
                fair_odds=float(p["fair_odds"]) if p.get("fair_odds") else None,
                edge_vs_book=float(p.get("edge", 0)) if p.get("edge") else None,
                # Stored so the committed slate can be SERVED, not just audited.
                # Without these the record keeps a label but loses the market it
                # belonged to, the price it was struck at and the reasoning the
                # reader saw — which is most of a pick card.
                market=p.get("market"),
                selection=p.get("selection"),
                book_odds=float(p["book_odds"]) if p.get("book_odds") else None,
                reasons=json.dumps(p.get("reasons") or []),
                expected_h=expected_h,
                expected_a=expected_a,
                actual_h=None,
                actual_a=None,
                correct=None,
            )
            written += 1
        except Exception as e:
            failures.append(f"{p.get('home')} vs {p.get('away')}: {e!r}")
            print(f"! skip {p.get('home')} vs {p.get('away')}: {e}")

    print(f"✓ upserted {written} of {len(picks)} picks into picks_history")

    # Generating picks and writing none is never a normal outcome — it means
    # every single upsert raised. This exact state ran daily for six days: a
    # NameError in the write loop, caught per-pick, reported as HTTP 200 with
    # `errors: []`, while the site served a slate that stopped moving. The
    # per-pick catch is right (one bad fixture must not lose the other 79) but
    # it must not be able to swallow a whole run.
    if picks and not written:
        raise RuntimeError(
            f"generated {len(picks)} picks but wrote 0 — "
            f"first failures: {'; '.join(failures[:3])}"
        )
    if skipped_undated:
        print(f"  ! skipped {skipped_undated} undated picks (no kickoff date — ungradable)")
    return written



# ---------------------------------------------------------------------------
# Void — the third outcome
# ---------------------------------------------------------------------------
#: How long after kickoff a pick with no result is considered unresolvable.
#: football-data.co.uk publishes 3-4 days late, so anything inside a week is
#: still normal waiting. Past that, the fixture was postponed, rescheduled or
#: never played — the CFR Cluj v U. Cluj pick published for 10 Aug 2026 does
#: not appear in the results feed on that date or any other.
STALE_AFTER_DAYS = 10


def void_unresolvable(days: int = STALE_AFTER_DAYS) -> dict:
    """Settle picks that can never be graded, so they leave the pending queue.

    Two cases, both of which used to sit at `correct IS NULL` forever:

      1. The match has a score but the market cannot be judged from it — Draw
         No Bet on a draw (stake returned), or a cards / half-time market in a
         league whose feed carries neither.
      2. The match date passed more than `days` ago and no result ever arrived,
         because the fixture was not played when we said it would be.
      3. The fixture was RESCHEDULED after we published. picks_history is
         unique on (match_date, league, home, away, pick_label), so when a
         league moves a match the republished pick is a new row and the
         original is orphaned under a date on which nothing was played. It can
         never grade: _score_from_csv matches on the exact date. Waiting the
         full `days` for case 2 to sweep it is wrong when the same fixture has
         already been graded under another date — and actively harmful if the
         orphan is future-dated, because committed_picks() would keep serving
         it as an upcoming pick for a match that has already been played.

    Voided picks are excluded from the pending count AND from the track record.
    They are not losses: recording a postponement as a loss would understate
    the model, and recording it as a win would flatter it. It did not happen.
    """
    ensure_schema()
    cutoff = (datetime.now(timezone.utc).date() - timedelta(days=days)).isoformat()
    today = datetime.now(timezone.utc).date().isoformat()
    voided = {"no_result": 0, "undecidable": 0, "rescheduled": 0, "regraded": 0}

    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"

        # (1) Scored, but the label could not be decided from what we have.
        rows = c.execute(
            f"SELECT id, pick_label, actual_h, actual_a FROM picks_history "
            f"WHERE correct IS NULL AND COALESCE(voided,0)=0 "
            f"AND actual_h IS NOT NULL AND match_date < {ph} AND match_date != ''",
            (today,),
        ).fetchall()
        for r in rows:
            rid = r["id"] if hasattr(r, "keys") else r[0]
            lbl = (r["pick_label"] if hasattr(r, "keys") else r[1]) or ""
            h   = r["actual_h"] if hasattr(r, "keys") else r[2]
            a   = r["actual_a"] if hasattr(r, "keys") else r[3]
            reason = ("draw no bet — match drawn, stake returned"
                      if lbl.upper().startswith("DNB") and h == a
                      else f"no data to settle {lbl}")
            c.execute(
                f"UPDATE picks_history SET voided=1, void_reason={ph} WHERE id={ph}",
                (reason, rid),
            )
            voided["undecidable"] += 1

        # (2) Long past, still no result — the fixture was not played.
        # Count first, then update. The Postgres cursor wrapper this codebase
        # uses does not expose rowcount, and reading it raised mid-pass — the
        # rows were voided but the caller saw only the exception.
        stale_sql = (f"FROM picks_history WHERE correct IS NULL AND COALESCE(voided,0)=0 "
                     f"AND actual_h IS NULL AND match_date < {ph} AND match_date != ''")
        n = c.execute(f"SELECT COUNT(*) AS n {stale_sql}", (cutoff,)).fetchone()
        voided["no_result"] = (n["n"] if hasattr(n, "keys") else n[0]) or 0
        if voided["no_result"]:
            c.execute(
                f"UPDATE picks_history SET voided=1, void_reason={ph} "
                f"WHERE correct IS NULL AND COALESCE(voided,0)=0 AND actual_h IS NULL "
                f"AND match_date < {ph} AND match_date != ''",
                ("fixture not played on the published date", cutoff),
            )

        # (3) Same fixture, two dates, one of them already graded.
        #
        # Bounded to a fortnight because a rescheduled match moves by days, not
        # months, while some leagues legitimately stage the same home/away
        # pairing more than once a season — the Scottish top flight plays a
        # split, so Falkirk v Hearts at Falkirk can occur twice. Without the
        # window this would void the second meeting as a duplicate of the
        # first. Computed in Python rather than SQL because match_date is TEXT
        # and date arithmetic is not portable between SQLite and Postgres.
        rows = c.execute(
            "SELECT id, match_date, league, home, away, correct, "
            "       COALESCE(voided,0) AS voided FROM picks_history"
        ).fetchall()
        rows = [(r._d if IS_POSTGRES else dict(r)) for r in rows]

        graded_dates: dict[tuple, set] = {}
        for r in rows:
            if r["correct"] is not None:
                key = (r["league"], r["home"], r["away"])
                graded_dates.setdefault(key, set()).add(str(r["match_date"])[:10])

        for r in rows:
            if r["correct"] is not None or r["voided"]:
                continue
            key = (r["league"], r["home"], r["away"])
            mine = str(r["match_date"])[:10]
            played_on = None
            for other in graded_dates.get(key, ()):
                if other == mine:
                    continue
                try:
                    delta = abs((date.fromisoformat(other) - date.fromisoformat(mine)).days)
                except ValueError:
                    continue
                if delta <= 14:
                    played_on = other
                    break
            if played_on is None:
                continue
            c.execute(
                f"UPDATE picks_history SET voided=1, void_reason={ph} WHERE id={ph}",
                (f"fixture rescheduled — played and graded on {played_on}", r["id"]),
            )
            voided["rescheduled"] += 1

        # (0) Un-void anything that has since been graded.
        #
        # Voiding is a statement about what we COULD settle at the time, and
        # that changes: 102 cards picks were voided as "no data to settle
        # YU4.5" because the bookings columns did not exist yet, then the feed
        # was wired up and every one of them graded against a real card count.
        # The flag outlived its reason, leaving rows that were simultaneously
        # settled and declared unsettleable — and this function's own contract
        # says voided picks are excluded from the track record, which those
        # rows were not. A graded pick is by definition resolvable, so the
        # flag is cleared rather than the grade discarded. No published number
        # moves: these rows already counted, and they counted correctly.
        n = c.execute(
            "SELECT COUNT(*) AS n FROM picks_history "
            "WHERE correct IS NOT NULL AND COALESCE(voided,0)=1"
        ).fetchone()
        voided["regraded"] = (n["n"] if hasattr(n, "keys") else n[0]) or 0
        if voided["regraded"]:
            c.execute(
                "UPDATE picks_history SET voided=0, void_reason=NULL "
                "WHERE correct IS NOT NULL AND COALESCE(voided,0)=1"
            )

    total = voided["no_result"] + voided["undecidable"] + voided["rescheduled"]
    if total:
        print(f"→ voided {total} unresolvable pick(s): "
              f"{voided['undecidable']} undecidable, {voided['no_result']} never played, "
              f"{voided['rescheduled']} rescheduled")
    if voided.get("regraded"):
        print(f"→ cleared a stale void flag on {voided['regraded']} pick(s) that have since graded")
    return voided


# ---------------------------------------------------------------------------
# Backfill actual results
# ---------------------------------------------------------------------------
def _team_matches(name_a: str, name_b: str) -> bool:
    """Fuzzy match: strip whitespace + case + common suffix noise."""
    def norm(s: str) -> str:
        return (s or "").strip().lower().replace("fc", "").replace(".", "").strip()
    return norm(name_a) == norm(name_b)


def _latest_csv_for_league(code: str) -> Path | None:
    """Return the highest-season CSV for a league (SC0_2526.csv, etc.)."""
    data_dir = league_data_dir(code, ROOT / "club")
    if not data_dir.exists():
        return None
    # MLS-style single-file source
    single = data_dir / f"{code}_all.csv"
    if single.exists():
        return single
    csvs = sorted(data_dir.glob(f"{code}_*.csv"))
    return csvs[-1] if csvs else None


def _refresh_results_csv(code: str) -> bool:
    """Re-download a league's results CSV from football-data.co.uk.

    Without this, backfill could never grade a recent pick. The results CSVs
    under club/data/ only moved forward when someone ran the local scrape cron
    and committed the output, so on Railway they sat frozen at whatever shipped
    with the last deploy — days behind. backfill_results() would look up
    yesterday's match, not find it, and skip silently.

    Only called for leagues that actually have picks awaiting a result, so the
    network cost scales with what's pending rather than all 34 leagues.
    """
    try:
        from club.scrape_data import scrape_league
        scrape_league(code)
        return True
    except Exception as e:
        # Never fatal: a failed download just means we grade against whatever
        # CSV we already have, exactly as before.
        print(f"! {code}: results refresh failed ({e}) — using cached CSV")
        return False


def backfill_from_espn() -> int:
    """Grade pending picks against ESPN — the same feed the fixtures came from.

    football-data.co.uk was the only grading source, and it publishes 3-4 days
    late and doesn't carry every match ESPN scheduled. Four picks from 25 July
    sat permanently ungradable because that day's MLS slate had 15 fixtures in
    ESPN and 1 in football-data. Grading from the feed we scheduled from makes
    every published pick gradable by construction.

    football-data is deliberately untouched: it is the only source of
    bookmaker odds, which the model trains on and the EV analysis needs.
    This replaces it for RESULTS only, and CSV backfill still runs afterwards
    for anything ESPN couldn't answer.

    Only STATUS_FULL_TIME counts. An in-progress or abandoned match must not
    be graded off a partial scoreline.
    """
    import json as _json
    import urllib.request
    from collections import defaultdict

    from club.fetch_fixtures import (ESPN_LEAGUE_PATHS, ESPN_TEAM_ALIASES,
                                     resolve_team_name)
    from club.cross_league import (UEFA_COMPS,
                                   resolve_team_name as _cross_league_name)
    from club.international import INTL_COMPS, canonical_nation

    ensure_schema()
    today = datetime.now(timezone.utc).date().isoformat()
    with get_conn() as c:
        rows = c.execute(
            "SELECT id, match_date, league, home, away, pick_label FROM picks_history "
            "WHERE correct IS NULL AND match_date < ? AND match_date != ''",
            (today,),
        ).fetchall()
    rows = [(r._d if IS_POSTGRES else dict(r)) for r in rows]
    if not rows:
        print("→ ESPN grading: nothing pending")
        return 0

    # One request per (league, date) rather than per pick.
    by_key = defaultdict(list)
    for r in rows:
        by_key[(r["league"], str(r["match_date"])[:10])].append(r)

    filled, unmatched, pushed = 0, [], []
    for (code, day), group in by_key.items():
        # International competitions carry their ESPN slug in their own
        # registry — they have no entry in ESPN_LEAGUE_PATHS, which is keyed by
        # domestic league code. Without this they matched nothing here, sat
        # pending, and were auto-voided ten days later as "never played".
        is_intl = code in INTL_COMPS
        path = ESPN_LEAGUE_PATHS.get(code) or (
            INTL_COMPS[code]["espn"] if is_intl else None)
        if not path:
            continue
        url = ("http://site.api.espn.com/apis/site/v2/sports/soccer/"
               f"{path}/scoreboard?dates={day.replace('-', '')}")
        try:
            payload = _json.load(urllib.request.urlopen(url, timeout=25))
        except Exception as e:
            print(f"  ! {code} {day}: ESPN unreachable ({e})")
            continue

        # UEFA competitions have no per-league model artefacts — their teams
        # come from every domestic league at once — so the domestic resolver
        # has nothing to resolve against.
        is_uefa = code in UEFA_COMPS
        known = set()
        if not is_uefa:
            try:
                from club.predict import load_artifacts
                known = set((load_artifacts(code) or {}).get("elo_latest", {}).keys())
            except Exception:
                known = set()
        aliases = ESPN_TEAM_ALIASES.get(code, {})

        # Resolve ESPN's names into the vocabulary the picks were stored with,
        # reusing the fixture resolver so no second mapping can drift from it.
        finals = {}
        for ev in payload.get("events") or []:
            comp = (ev.get("competitions") or [{}])[0]
            status = ((comp.get("status") or {}).get("type") or {}).get("name", "")
            if status != "STATUS_FULL_TIME":
                continue
            side = {}
            for x in comp.get("competitors") or []:
                nm = ((x.get("team") or {}).get("displayName")) or ""
                if is_intl:
                    # Nations are stored under the same canonical spelling the
                    # ratings use, so one resolver serves both and they cannot
                    # drift ("Côte d'Ivoire" vs "Ivory Coast").
                    nm = canonical_nation(nm)
                elif is_uefa:
                    # European picks are stored under canonical registry names
                    # ("Dortmund"), while ESPN grades them as "Borussia
                    # Dortmund". Reuse the same resolver that created the
                    # fixture, so the name that was written is the name we
                    # look for — a second mapping here would drift from it and
                    # leave picks unmatched.
                    resolved = _cross_league_name(nm)
                else:
                    resolved = resolve_team_name(nm, known, aliases) or nm
                side[x.get("homeAway")] = (resolved, x.get("score"))
            if "home" in side and "away" in side:
                try:
                    finals[(side["home"][0], side["away"][0])] = (
                        int(side["home"][1]), int(side["away"][1]))
                except (TypeError, ValueError):
                    continue

        for r in group:
            hit = finals.get((r["home"], r["away"]))
            if hit is None:
                for (h, a), sc in finals.items():
                    if _team_matches(h, r["home"]) and _team_matches(a, r["away"]):
                        hit = sc
                        break
            if hit is None:
                unmatched.append(f"{r['match_date']} {r['home']} v {r['away']}")
                continue
            ah, aa = hit
            # ESPN's scoreboard gives goals, not bookings or half-time, so
            # cards and HT markets come back undecidable here and are left for
            # the CSV pass below, which has HY/AY/HTHG/HTAG.
            correct = _decide_correct(r["pick_label"], ah, aa)
            if correct is None:
                # Either a push (stake refunded) or a market this feed cannot
                # decide. Recording it as a hit or a miss would misstate the
                # record; leaving `correct` null lets the CSV pass finish the
                # job for anything it has the data for.
                #
                # The SCORE is still written. Returning without it left a push
                # indistinguishable from a fixture whose result had not arrived
                # yet, so the track record counted 9 Draw No Bet pushes as
                # "waiting for official match results" — a result that was
                # already in and never coming.
                with get_conn() as c:
                    c.execute(
                        "UPDATE picks_history SET actual_h = ?, actual_a = ? WHERE id = ?",
                        (ah, aa, r["id"]),
                    )
                pushed.append(f"{r['home']} v {r['away']} ({r['pick_label']})")
                continue
            with get_conn() as c:
                c.execute(
                    "UPDATE picks_history SET actual_h = ?, actual_a = ?, correct = ? "
                    "WHERE id = ?", (ah, aa, correct, r["id"]),
                )
            filled += 1

    print(f"✓ ESPN graded {filled} of {len(rows)} pending picks")
    if pushed:
        print(f"  · {len(pushed)} push(es), left ungraded: " + "; ".join(pushed[:3]))
    if unmatched:
        print(f"  · {len(unmatched)} not final on ESPN yet: " + "; ".join(unmatched[:3])
              + (f" … +{len(unmatched) - 3} more" if len(unmatched) > 3 else ""))
    return filled


def backfill_results(refresh_csv: bool = True) -> int:
    """Try to fill in actual scores + correct flag for scored matches.

    `refresh_csv` re-downloads each pending league's results before grading.
    Pass False to grade against cached CSVs only (useful in tests, or to keep
    a run inside a tight time budget).
    """
    ensure_schema()
    today = datetime.now(timezone.utc).date().isoformat()

    with get_conn() as c:
        rows = c.execute(
            "SELECT id, match_date, league, home, away, pick_label FROM picks_history "
            "WHERE correct IS NULL AND match_date < ? AND match_date != ''",
            (today,),
        ).fetchall()
    rows = list(rows)
    if not rows:
        print("→ nothing pending backfill")
        return 0

    print(f"→ {len(rows)} picks awaiting results")
    by_league: dict[str, list] = {}
    for r in rows:
        by_league.setdefault(r["league"], []).append(r)

    filled = 0
    for code, group in by_league.items():
        # Pull fresh results first — the whole point is grading matches that
        # finished since the last deploy, which the committed CSV won't have.
        if refresh_csv:
            _refresh_results_csv(code)
        csv_path = _latest_csv_for_league(code)
        if csv_path is None:
            print(f"! {code}: no CSV cached — cannot backfill ({len(group)} picks)")
            continue
        try:
            df = pd.read_csv(csv_path, encoding="latin-1")
        except Exception as e:
            print(f"! {code}: failed to read {csv_path.name}: {e}")
            continue

        # Normalise column names — MLS single-file source uses different columns.
        if "HG" in df.columns and "HomeTeam" not in df.columns:
            df = df.rename(columns={
                "Home": "HomeTeam", "Away": "AwayTeam",
                "HG": "FTHG", "AG": "FTAG", "Res": "FTR",
            })
        if not {"HomeTeam", "AwayTeam", "FTHG", "FTAG"}.issubset(df.columns):
            print(f"! {code}: CSV missing expected columns")
            continue

        df["Date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce")

        csv_latest = df["Date"].max()
        league_filled = 0
        unmatched: list[str] = []
        for r in group:
            match_date = pd.to_datetime(r["match_date"], errors="coerce")
            if pd.isna(match_date):
                continue
            candidates = df[
                (df["Date"].dt.date == match_date.date()) &
                (df["HomeTeam"].apply(lambda x: _team_matches(x, r["home"]))) &
                (df["AwayTeam"].apply(lambda x: _team_matches(x, r["away"])))
            ]
            if candidates.empty:
                # Used to `continue` silently, which is how a completely
                # ungraded picks_history went unnoticed. Collect these so the
                # run reports what it couldn't grade, and why.
                unmatched.append(f"{r['match_date']} {r['home']} v {r['away']}")
                continue
            m = candidates.iloc[0]
            actual_h = int(m["FTHG"])
            actual_a = int(m["FTAG"])

            # Outcome data for markets the goals score can't decide. Both live
            # in the same CSV row we already matched: HY/AY are the yellow-card
            # counts and HTHG/HTAG the half-time goals. Without these, "Under
            # 4.5 bookings" had nothing to be judged on.
            def _int_or_none(col):
                v = m.get(col)
                return None if v is None or pd.isna(v) else int(v)

            hy, ay = _int_or_none("HY"), _int_or_none("AY")
            cards = (hy + ay) if (hy is not None and ay is not None) else None
            ht_h, ht_a = _int_or_none("HTHG"), _int_or_none("HTAG")
            ht = (ht_h, ht_a) if (ht_h is not None and ht_a is not None) else None

            correct = _decide_correct(r["pick_label"], actual_h, actual_a,
                                      cards=cards, ht=ht)

            # Store the outcome data even when the verdict is undecidable, so a
            # later re-grade doesn't have to re-read the CSV.
            with get_conn() as c:
                c.execute(
                    "UPDATE picks_history SET actual_h = ?, actual_a = ?, "
                    "actual_cards = ?, actual_ht_h = ?, actual_ht_a = ?, correct = ? "
                    "WHERE id = ?",
                    (actual_h, actual_a, cards, ht_h, ht_a, correct, r["id"]),
                )
            if correct is None:
                # Undecidable (a push, or a market we still lack data for).
                # Recorded above, but not counted as graded.
                continue
            league_filled += 1
            filled += 1
        print(f"  {code}: filled {league_filled}/{len(group)}")
        if unmatched:
            stale = csv_latest.date().isoformat() if pd.notna(csv_latest) else "unknown"
            print(f"    ! {len(unmatched)} not found in CSV (results run to {stale}): "
                  + "; ".join(unmatched[:3])
                  + (f" … +{len(unmatched) - 3} more" if len(unmatched) > 3 else ""))

    print(f"✓ backfilled {filled} match results")
    return filled


def _decide_correct(
    pick_label: str,
    home: int,
    away: int,
    *,
    cards: int | None = None,
    ht: tuple[int, int] | None = None,
) -> int | None:
    """Return 1 if the pick_label hit, 0 if it missed, None if undecidable.

    pick_label examples: 'H', 'D', 'A' (1X2); '1X', 'X2', '12' (DC);
    'BTTS_Y', 'BTTS_N'; 'O2.5', 'U2.5'; 'CS_2-1'; handicaps; 'YU4.5'/'YO3.5'
    (total bookings); 'HT_ht_home' etc. (half-time result).

    Not every market is decided by the goals score. `cards` is the match total
    of yellow cards (HY+AY) and `ht` the half-time score; pass them when known.
    A market that needs data we don't have returns None — undecidable — not 0.

    An unknown label also returns None. It used to return 0, defended as
    "safer than falsely awarding a win", which had it backwards: cards and
    half-time picks had no branch here, so every one of them was recorded as a
    loss no matter the result. No scoreline could make 'YU4.5' win. A
    fabricated loss is not safer than no verdict, it just understates the
    record instead of overstating it.
    """
    total = home + away
    lbl = pick_label.upper().strip()

    # 1X2
    if lbl == "H": return int(home > away)
    if lbl == "D": return int(home == away)
    if lbl == "A": return int(away > home)

    # Double chance
    if lbl == "1X": return int(home >= away)
    if lbl == "X2": return int(away >= home)
    if lbl == "12": return int(home != away)

    # BTTS
    if lbl in ("BTTS_Y", "BTTSY"): return int(home >= 1 and away >= 1)
    if lbl in ("BTTS_N", "BTTSN"): return int(home == 0 or away == 0)

    # Over / Under with threshold in the label, e.g. "O2.5", "U1.5"
    if lbl.startswith("O") and any(c.isdigit() for c in lbl):
        try:
            threshold = float(lbl[1:])
            return int(total > threshold)
        except ValueError:
            return 0
    if lbl.startswith("U") and any(c.isdigit() for c in lbl):
        try:
            threshold = float(lbl[1:])
            return int(total < threshold)
        except ValueError:
            return 0

    # Draw No Bet — stake refunded on a draw, so a draw is neither a hit nor
    # a miss. There was no case for this at all: DNB_H fell through to the
    # catch-all `return 0`, so every Draw No Bet pick was graded a loss no
    # matter the result. 6 of 6 in production, including two home wins.
    if lbl in ("DNB_H", "DNBH"):
        return None if home == away else int(home > away)
    if lbl in ("DNB_A", "DNBA"):
        return None if home == away else int(away > home)

    # Asian handicap, e.g. AH_H-0.5, AH_A+1.5. Also had no case, and worse:
    # "AH_H-0.5" contains a hyphen, so it was caught by the correct-score
    # branch below, failed to parse, and returned 0. Half-lines cannot push;
    # whole lines can, hence the None.
    if lbl.startswith("AH_"):
        try:
            body = lbl[3:]                       # "H-0.5" / "A+1.5"
            side, handicap = body[0], float(body[1:])
            adj_h = home + (handicap if side == "H" else 0.0)
            adj_a = away + (handicap if side == "A" else 0.0)
            if adj_h == adj_a:
                return None                      # exact push on a whole line
            return int(adj_h > adj_a) if side == "H" else int(adj_a > adj_h)
        except (ValueError, IndexError):
            return 0

    # Total bookings, e.g. "YO3.5" (over) / "YU4.5" (under). Scored on the
    # match total of yellow cards, HY+AY, matching club/backtest_aux_markets.
    if lbl.startswith(("YO", "YU")) and any(ch.isdigit() for ch in lbl):
        if cards is None:
            return None                      # no bookings data for this match
        try:
            line = float(lbl[2:])
        except ValueError:
            return None
        return int(cards > line) if lbl.startswith("YO") else int(cards < line)

    # Half-time result, e.g. "HT_ht_home" / "HT_ht_away" / "HT_ht_draw".
    if lbl.startswith("HT_"):
        if ht is None:
            return None                      # no half-time score for this match
        hh, ha = ht
        key = lbl[3:].lower()
        if key in ("HT_HOME".lower(), "ht_home", "home", "h"):
            return int(hh > ha)
        if key in ("ht_away", "away", "a"):
            return int(ha > hh)
        if key in ("ht_draw", "draw", "d"):
            return int(hh == ha)
        return None

    # Correct score "CS_2-1" or "2-1"
    if lbl.startswith("CS_") or "-" in lbl:
        try:
            digits = lbl.replace("CS_", "")
            h, a = digits.split("-")
            return int(int(h) == home and int(a) == away)
        except (ValueError, KeyError):
            return None

    return None


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--only", choices=["upcoming", "backfill"], default=None)
    p.add_argument("--n", type=int, default=20, help="Number of picks to refresh")
    args = p.parse_args()

    backend = "Postgres" if IS_POSTGRES else "SQLite"
    print(f"⏰ Weekly refresh · {datetime.now(timezone.utc).isoformat(timespec='seconds')} · {backend}")

    if args.only in (None, "backfill"):
        # ESPN first — same feed the fixtures came from, so every published
        # pick is gradable. The CSV pass still runs for anything ESPN hasn't
        # marked final, and remains the only source of bookmaker odds.
        try:
            backfill_from_espn()
        except Exception as e:
            print(f"! ESPN grading error: {e}", file=sys.stderr)
        try:
            backfill_results()
        except Exception as e:
            print(f"! backfill error: {e}", file=sys.stderr)
        # After grading, never before: a slip is decided by its last leg.
        try:
            from nigeria.db import settle_slips
            print(f"→ slips: {settle_slips()}")
        except Exception as e:
            print(f"! slip settlement error: {e}", file=sys.stderr)

    if args.only in (None, "upcoming"):
        try:
            from club.international import refresh_international_data
            print(f"→ international: {refresh_international_data()}")
        except Exception as e:
            # The old atomic snapshot remains available, but its freshness
            # gate keeps it out of automated picks until a later run succeeds.
            print(f"! international refresh error: {e}", file=sys.stderr)
        try:
            refresh_upcoming_picks(n=args.n)
        except Exception as e:
            print(f"! upcoming refresh error: {e}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
