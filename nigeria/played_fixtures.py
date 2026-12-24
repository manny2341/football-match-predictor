"""Recently played fixtures, so a match page outlives its kickoff.

/predictions/<home>-vs-<away> pages were built only from the upcoming
schedule. The moment a match was played it left the schedule and the page
returned 404, taking whatever it had earned in search with it. On 16 Nov 2026
the two match pages with the most Google impressions (Scotland v North
Macedonia, 84; Sheffield Wednesday v Plymouth, 78) were both 404s.

This module finds a played match by its page slug so the page can stay up as
a result page: final score, and any pick BankerAI published on it, graded.

Sources, both already used by the product:
- domestic leagues: the cached result CSVs the grader reads (nigeria.results)
- internationals: ESPN scoreboards via club.international.fetch_results,
  fetched in a background thread and served from memory, because a live
  fetch takes ~4s and a page render must not wait on it.
"""
from __future__ import annotations

import re
import threading
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import pandas as pd

from club.display_names import display_name
from club.leagues import LEAGUES
from nigeria.results import latest_csv_for_league, load_results_frame

#: How far back a played match keeps its page.
WINDOW_DAYS = 120


# ---- after a deploy: results not yet re-downloaded --------------------------
# A deploy resets club/data to what is committed to git, which can be weeks
# old: on 9 Dec 2026 the committed Argentine file ended on 8 Nov. Startup
# re-downloads every league (api.main warm_pick_caches -> refresh_match_data,
# ~3 minutes), but until it finishes a played match newer than the snapshot
# is simply absent. Answering "no such match" then turned the page into a 404,
# and Vercel kept that 404 for up to an hour (Search Console has read some).
# While the re-download runs, a miss is "not known yet": the web renders an
# uncached error and keeps serving its last good copy. A hit is still a hit.

#: A re-download that has not finished by then is treated as done, so a hung
#: refresh cannot hold every miss at "not known yet" indefinitely.
RESULTS_REFRESH_GRACE_SEC = 15 * 60
_results_refresh_started: float | None = None


def mark_results_refreshing() -> None:
    """Startup is about to re-download results over the committed snapshot."""
    global _results_refresh_started
    _results_refresh_started = time.monotonic()


def mark_results_current() -> None:
    """The re-download has finished (whether or not every league succeeded)."""
    global _results_refresh_started
    _results_refresh_started = None


def results_refreshing() -> bool:
    """True while a miss may only mean the results have not been re-downloaded."""
    started = _results_refresh_started
    return started is not None and time.monotonic() - started < RESULTS_REFRESH_GRACE_SEC
_INTL_TTL_SEC = 3 * 3600


# Each lookup compares every team in every league, thousands of names.
@lru_cache(maxsize=8192)
def slugify_team(name: str) -> str:
    """Python twin of web/lib/fixtureSlug.ts slugifyTeam. Must stay identical:
    the page is looked up by the slug the website built."""
    s = unicodedata.normalize("NFD", name)
    s = "".join(ch for ch in s if not ("̀" <= ch <= "ͯ"))
    s = re.sub(r"['’.]", "", s)
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s)
    return s.strip("-").lower()


def fixture_slug(home: str, away: str) -> str:
    return f"{slugify_team(home)}-vs-{slugify_team(away)}"


def _slugs(home: str, away: str, home_display: str, away_display: str) -> set[str]:
    # Display-name slug is the page URL; the feed-name slug is the pre-9-Nov
    # URL that may still be in Google's index.
    return {fixture_slug(home_display, away_display), fixture_slug(home, away)}


# ---- internationals: background cache -------------------------------------
_intl_lock = threading.Lock()
_intl_cache: tuple[float, list[dict]] | None = None
_intl_refreshing = False


#: How soon to retry ESPN after a refresh failed and the stored ledger was
#: served instead, so a recovered feed is picked up within the hour.
_INTL_RETRY_SEC = 3600


def _stored_internationals() -> list[dict]:
    """The committed result ledger (club/data/international_results.json).

    Since 2 Dec 2026 ESPN answers the production API with 403, so the live
    fetch never loaded and every national-team page and played international
    page stayed "not ready": Search Console's 5 Dec recheck found
    /predictions/team/turkey, /latvia, /benin and seven more returning 500 and
    18 international result pages 404. The ledger has the same row shape as
    the live fetch (club.international._parse), so it stands in until ESPN
    answers again."""
    from club.international import load_results_snapshot
    return load_results_snapshot()


def _refresh_internationals() -> None:
    global _intl_cache, _intl_refreshing
    try:
        from club.international import fetch_results
        rows = fetch_results(months_back=max(1, WINDOW_DAYS // 30))
        with _intl_lock:
            _intl_cache = (time.time(), rows)
    except Exception as exc:   # keep the stale copy; log, never raise into a page
        print(f"! [played_fixtures] international refresh failed: {type(exc).__name__}")
        try:
            stored = _stored_internationals()
        except Exception as stored_exc:
            print(f"! [played_fixtures] stored internationals unreadable: {type(stored_exc).__name__}")
            stored = []
        with _intl_lock:
            # A live copy, even a stale one, beats the ledger. Without one,
            # serve the ledger and look again in an hour, not in three.
            if stored and _intl_cache is None:
                _intl_cache = (time.time() - _INTL_TTL_SEC + _INTL_RETRY_SEC, stored)
    finally:
        with _intl_lock:
            _intl_refreshing = False


def warm_internationals() -> None:
    """Start a background refresh if none is running and the copy is stale."""
    global _intl_refreshing
    with _intl_lock:
        fresh = _intl_cache is not None and time.time() - _intl_cache[0] < _INTL_TTL_SEC
        if fresh or _intl_refreshing:
            return
        _intl_refreshing = True
    threading.Thread(target=_refresh_internationals, daemon=True,
                     name="played-intl-refresh").start()


def _international_snapshot() -> tuple[bool, list[dict]]:
    """(loaded, rows). Not loaded is not the same as "no internationals":
    straight after a restart the background fetch has not finished yet."""
    warm_internationals()
    with _intl_lock:
        return (_intl_cache is not None, list(_intl_cache[1]) if _intl_cache else [])


def _internationals() -> list[dict]:
    return _international_snapshot()[1]


# ---- lookup ----------------------------------------------------------------
def _split(slug: str) -> tuple[str, str] | None:
    """Same split as parseFixtureSlug in web/lib/fixtureSlug.ts: first -vs-."""
    i = slug.find("-vs-")
    if i <= 0 or not slug[i + 4:]:
        return None
    return slug[:i], slug[i + 4:]


def _team_slugs(teams) -> set[str]:
    out: set[str] = set()
    for t in teams:
        out.add(slugify_team(str(t)))
        out.add(slugify_team(display_name(str(t))))
    return out


def _with_live_overlay(code: str, frame: pd.DataFrame) -> pd.DataFrame:
    """A league's stored results plus the live ESPN overlay (nigeria.h2h)."""
    frames = [frame[["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG"]]]
    try:
        from nigeria.h2h import recent_live_results
        live = recent_live_results(code)
        if not live.empty:
            live = live[["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG"]].copy()
            live["Date"] = pd.to_datetime(live["Date"], errors="coerce", utc=True).dt.tz_localize(None)
            frames.append(live)
    except Exception as exc:   # stored results still answer
        print(f"! [played_fixtures] live overlay failed for {code}: {type(exc).__name__}")
    rows = pd.concat(frames, ignore_index=True)
    rows["Date"] = pd.to_datetime(rows["Date"], errors="coerce")
    return rows


def _domestic_hits(slug: str, since: pd.Timestamp) -> list[dict]:
    """Stored result files, plus the live ESPN overlay the form and
    head-to-head endpoints already use (nigeria.h2h). The overlay matters:
    football-data's current-season CSV lags, so a match played at the weekend
    is often only in the overlay for days. It is fetched only for the league
    whose teams match the slug, so a lookup costs at most one ESPN call."""
    halves = _split(slug)
    if not halves:
        return []
    out = []
    for code, meta in LEAGUES.items():
        path = latest_csv_for_league(code)
        frame = load_results_frame(path) if path else None
        if frame is None or frame.empty:
            continue
        teams = _team_slugs(set(frame["HomeTeam"].dropna()) | set(frame["AwayTeam"].dropna()))
        if halves[0] not in teams or halves[1] not in teams:
            continue
        rows = _with_live_overlay(code, frame)
        recent = rows[(rows["Date"] >= since) & rows["FTHG"].notna() & rows["FTAG"].notna()]
        seen: set = set()
        for r in recent.itertuples(index=False):
            home, away = str(r.HomeTeam), str(r.AwayTeam)
            hd, ad = display_name(home), display_name(away)
            if slug not in _slugs(home, away, hd, ad):
                continue
            day = pd.Timestamp(r.Date).date().isoformat()
            if (day, home, away) in seen:
                continue
            seen.add((day, home, away))
            out.append({
                "league": code, "league_name": meta.get("name", code), "date": day,
                "home": home, "away": away, "home_display": hd, "away_display": ad,
                "home_goals": int(r.FTHG), "away_goals": int(r.FTAG),
            })
    return out


def _international_hits(slug: str, since: datetime) -> list[dict]:
    from club.international import INTL_COMPS
    out = []
    for m in _internationals():
        if m["date"] < since:
            continue
        hd = m.get("home_display") or m["home"]
        ad = m.get("away_display") or m["away"]
        if slug not in _slugs(m["home"], m["away"], hd, ad):
            continue
        out.append({
            "league": m["comp"], "league_name": INTL_COMPS[m["comp"]]["name"],
            "date": m["date"].astimezone(timezone.utc).date().isoformat(),
            "home": m["home"], "away": m["away"], "home_display": hd, "away_display": ad,
            "home_goals": int(m["home_goals"]), "away_goals": int(m["away_goals"]),
        })
    return out


def published_picks_for(match: dict) -> list[dict]:
    """Picks BankerAI published on this match, as graded in the ledger.
    Read only from picks_history, so nothing shown here was invented."""
    from nigeria.db import IS_POSTGRES, get_conn
    with get_conn() as c:
        rows = c.execute(
            "SELECT pick_label, selection, pick_prob, correct, voided FROM picks_history "
            "WHERE league = ? AND home = ? AND away = ? AND match_date LIKE ? "
            "ORDER BY pick_prob DESC",
            (match["league"], match["home"], match["away"], match["date"] + "%"),
        ).fetchall()
    out = []
    for r in rows:
        d = r._d if IS_POSTGRES else dict(r)
        out.append({
            "selection": d.get("selection") or d.get("pick_label"),
            "pick_prob": d.get("pick_prob"),
            "result": ("void" if d.get("voided") else
                       "pending" if d.get("correct") is None else
                       "won" if d.get("correct") else "lost"),
        })
    return out


# ---- the ledger as a results source ---------------------------------------
# Search Console, 8 Dec 2026: Lille v Bayern (UCL) redirected to a team page
# and Krylya Sovetov v Dynamo Moscow 404'd, though both carried graded picks.
# Of 150 matches with graded picks from the previous 30 days, 24 had no result
# page: every UCL/UEL tie (no UEFA results file), every Russian match (no
# stored results on production) and 13 domestic ones (CSV lag while ESPN
# refuses the server). Every graded pick already holds the final score it was
# graded against, so a match BankerAI published on is its own result source.
_LEDGER_TTL_SEC = 600
_ledger_cache: tuple[float, str, list[dict]] | None = None


def _ledger_results(since_day: str) -> list[dict]:
    """Distinct graded matches since ``since_day``, with the score they were
    graded against. Cached briefly: every unknown slug reaches this."""
    global _ledger_cache
    cached = _ledger_cache
    if cached and cached[1] == since_day and time.time() - cached[0] < _LEDGER_TTL_SEC:
        return cached[2]
    from nigeria.db import IS_POSTGRES, get_conn
    with get_conn() as c:
        rows = c.execute(
            "SELECT DISTINCT match_date, league, home, away, actual_h, actual_a "
            "FROM picks_history WHERE actual_h IS NOT NULL AND actual_a IS NOT NULL "
            "AND match_date >= ?",
            (since_day,),
        ).fetchall()
    out = []
    for r in rows:
        d = r._d if IS_POSTGRES else dict(r)
        out.append({k: d.get(k) for k in ("match_date", "league", "home", "away", "actual_h", "actual_a")})
    _ledger_cache = (time.time(), since_day, out)
    return out


def _league_name(code: str) -> str:
    if code in LEAGUES:
        return LEAGUES[code].get("name", code)
    try:
        from club.cross_league import UEFA_COMPS
        from club.international import INTL_COMPS
        meta = UEFA_COMPS.get(code) or INTL_COMPS.get(code) or {}
    except Exception:
        meta = {}
    return meta.get("name", code)


def _ledger_hits(slug: str, since: datetime) -> list[dict]:
    seen: set = set()
    out = []
    for m in _ledger_results(since.date().isoformat()):
        home, away = str(m["home"]), str(m["away"])
        hd, ad = display_name(home), display_name(away)
        if slug not in _slugs(home, away, hd, ad):
            continue
        day = str(m["match_date"])[:10]
        if (day, m["league"], home, away) in seen:
            continue
        seen.add((day, m["league"], home, away))
        out.append({
            "league": m["league"], "league_name": _league_name(m["league"]), "date": day,
            "home": home, "away": away, "home_display": hd, "away_display": ad,
            "home_goals": int(m["actual_h"]), "away_goals": int(m["actual_a"]),
        })
    return out


def find_played(slug: str, *, now: datetime | None = None) -> dict | None:
    """The most recent played match whose page slug is ``slug``, or None.
    Results files first; the ledger's graded scores when they hold nothing."""
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    since = current - timedelta(days=WINDOW_DAYS)
    hits = _domestic_hits(slug, pd.Timestamp(since.date())) + _international_hits(slug, since)
    if not hits:
        hits = _ledger_hits(slug, since)
    if not hits:
        return None
    hits.sort(key=lambda m: m["date"], reverse=True)
    match = hits[0]
    match["published_picks"] = published_picks_for(match)
    return match


# ---- national-team pages ---------------------------------------------------
# /predictions/team/<country> was built only from the upcoming schedule, so a
# national team had a page during an international break and a 404 the rest of
# the year. On 22 Nov 2026 Search Console listed /predictions/team/turkey,
# /latvia, /benin and others as 404s while "france prediction", "congo
# prediction" and "zambia prediction" were bringing clicks. These two lookups
# let a national team's page stand between windows on its recent results.

#: Results listed on a national team's page.
TEAM_RESULTS_LIMIT = 10


def _intl_row(m: dict) -> dict:
    from club.international import INTL_COMPS
    hd = m.get("home_display") or m["home"]
    ad = m.get("away_display") or m["away"]
    return {
        "league": m["comp"], "league_name": INTL_COMPS[m["comp"]]["name"],
        "date": m["date"].astimezone(timezone.utc).date().isoformat(),
        "home_display": hd, "away_display": ad,
        "home_goals": int(m["home_goals"]), "away_goals": int(m["away_goals"]),
        "slug": fixture_slug(hd, ad),
    }


def national_team_results(team_slug: str, *, now: datetime | None = None,
                          limit: int = TEAM_RESULTS_LIMIT) -> dict:
    """A national team's internationals in the window, newest first.

    ``ready`` is False until the background fetch has loaded once, so a page
    can say "temporarily unavailable" rather than 404 a real team after a
    restart. ``name`` is None when the slug is not a national team that has
    played in the window.
    """
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    since = current - timedelta(days=WINDOW_DAYS)
    ready, rows = _international_snapshot()
    name = None
    matches = []
    for m in sorted(rows, key=lambda r: r["date"], reverse=True):
        if m["date"] < since or m["date"] > current:
            continue
        row = _intl_row(m)
        for side in ("home_display", "away_display"):
            if slugify_team(row[side]) == team_slug:
                name = name or row[side]
                matches.append(row)
                break
    return {"ready": ready, "name": name, "matches": matches[:limit]}


def national_teams(*, now: datetime | None = None) -> dict:
    """Every national team with an international in the window: the sitemap's
    team list between windows. Slug and searched name, sorted by slug."""
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    since = current - timedelta(days=WINDOW_DAYS)
    ready, rows = _international_snapshot()
    teams: dict[str, str] = {}
    played: dict[str, int] = {}
    for m in rows:
        if m["date"] < since or m["date"] > current:
            continue
        for name in (m.get("home_display") or m["home"], m.get("away_display") or m["away"]):
            slug = slugify_team(name)
            if slug:
                teams.setdefault(slug, name)
                played[slug] = played.get(slug, 0) + 1
    # `matches` lets the sitemap leave out a team whose page between windows
    # would be a couple of scores and asks not to be indexed (team page,
    # 8 Dec 2026: Eswatini and Malaysia, two results each).
    return {"ready": ready,
            "teams": [{"slug": s, "name": teams[s], "matches": played[s]} for s in sorted(teams)]}


# ---- club pages ------------------------------------------------------------
# The same gap for clubs: a league whose schedule feed is empty has no
# upcoming fixtures, so every one of its clubs' pages was a 404. On 27 Nov 2026
# Search Console's 404 list held /predictions/team/young-boys, /cfr-cluj,
# /gornik-zabrze and others: Swiss, Romanian and Polish clubs, whose leagues
# no free feed currently schedules (club/fetch_fixtures.py). Their result
# pages linked to them. A club now keeps its page on its recent results.

def club_team_results(team_slug: str, *, now: datetime | None = None,
                      limit: int = TEAM_RESULTS_LIMIT) -> dict:
    """A club's results in the window, newest first, from the league it
    played in most recently. ``name`` is None when no league's results hold
    a team with this page slug in the window."""
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    since = pd.Timestamp((current - timedelta(days=WINDOW_DAYS)).date())
    until = pd.Timestamp(current.date()) + pd.Timedelta(days=1)
    best: dict | None = None
    for code, meta in LEAGUES.items():
        path = latest_csv_for_league(code)
        frame = load_results_frame(path) if path else None
        if frame is None or frame.empty:
            continue
        names = set(frame["HomeTeam"].dropna()) | set(frame["AwayTeam"].dropna())
        team = next((str(t) for t in sorted(names, key=str)
                     if team_slug in (slugify_team(str(t)), slugify_team(display_name(str(t))))), None)
        if team is None:
            continue
        rows = _with_live_overlay(code, frame)
        mine = rows[((rows["HomeTeam"] == team) | (rows["AwayTeam"] == team))
                    & (rows["Date"] >= since) & (rows["Date"] < until)
                    & rows["FTHG"].notna() & rows["FTAG"].notna()]
        seen: set = set()
        matches = []
        for r in mine.sort_values("Date", ascending=False).itertuples(index=False):
            home, away = str(r.HomeTeam), str(r.AwayTeam)
            day = pd.Timestamp(r.Date).date().isoformat()
            if (day, home, away) in seen:
                continue
            seen.add((day, home, away))
            hd, ad = display_name(home), display_name(away)
            matches.append({
                "league": code, "league_name": meta.get("name", code), "date": day,
                "home_display": hd, "away_display": ad,
                "home_goals": int(r.FTHG), "away_goals": int(r.FTAG),
                "slug": fixture_slug(hd, ad),
            })
        if not matches:
            continue
        if best is None or matches[0]["date"] > best["matches"][0]["date"]:
            best = {"name": display_name(team), "league": code,
                    "league_name": meta.get("name", code), "matches": matches[:limit]}
    if best is None:
        return {"name": None, "league": None, "league_name": None, "matches": []}
    return best


def team_results(team_slug: str, *, now: datetime | None = None) -> dict:
    """Recent results for any team page: a national team's internationals,
    else a club's league results. ``kind`` says which. ``ready`` is False only
    when the slug matched no club and the internationals have not loaded yet,
    so a page can say "temporarily unavailable" instead of 404ing."""
    national = national_team_results(team_slug, now=now)
    if national["name"]:
        return {**national, "kind": "national", "league": None, "league_name": None}
    club = club_team_results(team_slug, now=now)
    if club["name"]:
        return {"ready": True, "kind": "club", **club}
    return {"ready": national["ready"] and not results_refreshing(), "kind": None, "name": None,
            "league": None, "league_name": None, "matches": []}
