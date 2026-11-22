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

import pandas as pd

from club.display_names import display_name
from club.leagues import LEAGUES
from nigeria.results import latest_csv_for_league, load_results_frame

#: How far back a played match keeps its page.
WINDOW_DAYS = 120
_INTL_TTL_SEC = 3 * 3600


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


def _refresh_internationals() -> None:
    global _intl_cache, _intl_refreshing
    try:
        from club.international import fetch_results
        rows = fetch_results(months_back=max(1, WINDOW_DAYS // 30))
        with _intl_lock:
            _intl_cache = (time.time(), rows)
    except Exception as exc:   # keep the stale copy; log, never raise into a page
        print(f"! [played_fixtures] international refresh failed: {type(exc).__name__}")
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


def find_played(slug: str, *, now: datetime | None = None) -> dict | None:
    """The most recent played match whose page slug is ``slug``, or None."""
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    since = current - timedelta(days=WINDOW_DAYS)
    hits = _domestic_hits(slug, pd.Timestamp(since.date())) + _international_hits(slug, since)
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
    for m in rows:
        if m["date"] < since or m["date"] > current:
            continue
        for name in (m.get("home_display") or m["home"], m.get("away_display") or m["away"]):
            slug = slugify_team(name)
            if slug:
                teams.setdefault(slug, name)
    return {"ready": ready,
            "teams": [{"slug": s, "name": teams[s]} for s in sorted(teams)]}
