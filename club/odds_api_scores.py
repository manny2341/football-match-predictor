"""Recent final scores from The Odds API, as a fallback results source.

From 2 Dec 2026 ESPN answered every scoreboard request from the Railway API
with 403 Forbidden, while the same URLs still worked from a home connection.
ESPN was both the live overlay for team form and the first grading source,
so form stopped at football-data.co.uk's last published day (it runs 3-4
days late) and no pick from 2 Dec could settle.

The Odds API's /scores endpoint returns the final scores of the last three
days for one competition per request. Its terms allow commercial use in a
user-facing product, and it was already the chosen odds provider (see
fetch_odds_api_fixtures). Each request costs 2 credits from a 500-a-month
free plan, so this module never calls it on a reader's request:

  * ``refresh_scores`` (network) is called only from the daily refresh, for
    a capped number of competitions, and stops when the account's remaining
    quota falls under a floor.
  * ``cached_scores`` (no network) is what form and grading read.

Off until ODDS_API_KEY is set on the server. The key travels in the query
string, so failures log the exception type only.
"""
from __future__ import annotations

import json
import os
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Iterable

import requests

ODDS_API_SCORES_URL = "https://api.the-odds-api.com/v4/sports/{sport}/scores"
ODDS_API_EVENTS_URL = "https://api.the-odds-api.com/v4/sports/{sport}/events"

#: League code -> The Odds API sport key. Only competitions BankerAI covers.
ODDS_API_SCORE_SPORTS: dict[str, str] = {
    "E0": "soccer_epl",
    "E1": "soccer_efl_champ",
    "E2": "soccer_england_league1",
    "E3": "soccer_england_league2",
    "SP1": "soccer_spain_la_liga",
    "SP2": "soccer_spain_segunda_division",
    "I1": "soccer_italy_serie_a",
    "I2": "soccer_italy_serie_b",
    "D1": "soccer_germany_bundesliga",
    "D2": "soccer_germany_bundesliga2",
    "F1": "soccer_france_ligue_one",
    "F2": "soccer_france_ligue_two",
    "N1": "soccer_netherlands_eredivisie",
    "P1": "soccer_portugal_primeira_liga",
    "T1": "soccer_turkey_super_league",
    "B1": "soccer_belgium_first_div",
    "SC0": "soccer_spl",
    "UCL": "soccer_uefa_champs_league",
    "UEL": "soccer_uefa_europa_league",
    "UECL": "soccer_uefa_europa_conference_league",
    "MLS": "soccer_usa_mls",
    "BRA": "soccer_brazil_campeonato",
    "ARG": "soccer_argentina_primera_division",
    "MEX": "soccer_mexico_ligamx",
    "DNK": "soccer_denmark_superliga",
    "SWE": "soccer_sweden_allsvenskan",
    "NOR": "soccer_norway_eliteserien",
    "AUT": "soccer_austria_bundesliga",
    "JPN": "soccer_japan_j_league",
    "POL": "soccer_poland_ekstraklasa",
    "SWZ": "soccer_switzerland_superleague",
    "RUS": "soccer_russia_premier_league",
}

#: Competitions whose form readers look at most, refreshed after grading
#: needs are met (the X posts and most Coach questions are about these).
FORM_PRIORITY = ["E0", "UCL", "SP1", "I1", "D1", "F1"]

#: The /scores window. 3 is the most the endpoint allows.
DAYS_FROM = 3


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "").strip() or default)
    except ValueError:
        return default


def api_key() -> str:
    return os.environ.get("ODDS_API_KEY", "").strip()


def replaces_espn(code: str) -> bool:
    """True when ``code`` must not be asked of ESPN.

    ESPN has refused the production server since 2 Dec 2026, yet every
    refresh, form lookup and grading run went on asking it first. Once The
    Odds API is set up (its key is on the server), ESPN is left alone for
    every club competition: each has The Odds API, football-data.co.uk or
    both. National-team competitions have no other source, so they still ask.
    Without a key (a laptop, CI) nothing changes."""
    from club.leagues import LEAGUES
    return bool(api_key()) and (code in ODDS_API_SCORE_SPORTS or code in LEAGUES)


def get_events(sport: str, key: str, *, get=None, tries: int = 3) -> list[dict]:
    """Upcoming events for a sport key: fixtures and kick-offs, no prices, and
    no request credits. Raises on failure; callers log the type only, because
    the URL carries the key.

    A 429 here is the provider's per-second limit, not the monthly quota: on
    24 Dec 2026 seven of 31 quick requests got one and all seven answered a
    moment later, so it is worth waiting for."""
    get = get or requests.get
    for attempt in range(tries):
        r = get(ODDS_API_EVENTS_URL.format(sport=sport),
                params={"apiKey": key, "dateFormat": "iso"}, timeout=20)
        if r.status_code == 429 and attempt < tries - 1:
            time.sleep(1.5 * (attempt + 1))
            continue
        break
    r.raise_for_status()
    events = r.json()
    if not isinstance(events, list):
        raise ValueError("events payload is not a list")
    return [e for e in events if isinstance(e, dict)]


def cache_dir() -> Path:
    base = os.environ.get("ODDS_API_SCORES_CACHE_DIR", "").strip()
    return Path(base) if base else Path(tempfile.gettempdir()) / "bankerai-odds-scores"


def _cache_path(code: str) -> Path:
    return cache_dir() / f"{code}.json"


def _quota_path() -> Path:
    return cache_dir() / "_quota.json"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _read_json(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data))
    tmp.replace(path)


def remaining_quota() -> int | None:
    """The account's remaining credits as of the last request, if known."""
    data = _read_json(_quota_path()) or {}
    value = data.get("remaining")
    return int(value) if isinstance(value, (int, float)) else None


def cached_scores(code: str, *, max_age_hours: float = 72,
                  now: datetime | None = None) -> list[dict]:
    """Events from the last successful refresh for this league. No network."""
    data = _read_json(_cache_path(code))
    if not data:
        return []
    try:
        fetched = datetime.fromisoformat(str(data.get("fetched_at")))
    except ValueError:
        return []
    if (now or _now()) - fetched > timedelta(hours=max_age_hours):
        return []
    events = data.get("events")
    return [e for e in events if isinstance(e, dict)] if isinstance(events, list) else []


def refresh_scores(code: str, *, key: str | None = None, get=requests.get,
                   min_age_hours: float | None = None,
                   now: datetime | None = None) -> bool:
    """Fetch one league's recent scores into the cache. Returns True on a
    successful request, False when skipped (no key, unsupported league,
    fresh cache, low quota) or failed. Costs 2 credits when it calls out."""
    sport = ODDS_API_SCORE_SPORTS.get(code)
    key = api_key() if key is None else key
    if not sport or not key:
        return False
    now = now or _now()
    if min_age_hours is None:
        min_age_hours = float(_env_int("ODDS_API_SCORES_MIN_AGE_HOURS", 12))
    existing = _read_json(_cache_path(code))
    if existing:
        try:
            fetched = datetime.fromisoformat(str(existing.get("fetched_at")))
            if now - fetched < timedelta(hours=min_age_hours):
                return False
        except ValueError:
            pass
    floor = _env_int("ODDS_API_SCORES_MIN_REMAINING", 40)
    left = remaining_quota()
    if left is not None and left < floor:
        print(f"  · {code} (odds-api scores): skipped, {left} credits left (floor {floor})")
        return False
    try:
        r = get(ODDS_API_SCORES_URL.format(sport=sport),
                params={"apiKey": key, "daysFrom": DAYS_FROM, "dateFormat": "iso"},
                timeout=20)
        remaining = (getattr(r, "headers", None) or {}).get("x-requests-remaining")
        if remaining is not None:
            try:
                _write_json(_quota_path(), {"remaining": int(float(remaining)),
                                            "at": now.isoformat()})
            except (OSError, ValueError):
                pass
        r.raise_for_status()
        events = r.json()
    except Exception as e:
        status = getattr(getattr(e, "response", None), "status_code", "")
        print(f"  ! {code} (odds-api scores): {type(e).__name__} {status}".rstrip())
        return False
    if not isinstance(events, list):
        print(f"  ! {code} (odds-api scores): unexpected payload")
        return False
    _write_json(_cache_path(code), {"fetched_at": now.isoformat(), "sport": sport,
                                    "events": events})
    done = sum(1 for e in events if isinstance(e, dict) and e.get("completed"))
    print(f"  → {code} (odds-api scores): {done} final score(s) in the last {DAYS_FROM} days")
    return True


def refresh_for(codes: Iterable[str], *, budget: int | None = None, **kwargs) -> list[str]:
    """Refresh up to ``budget`` leagues in the order given (duplicates and
    unsupported leagues skipped). Returns the codes that were fetched."""
    if budget is None:
        budget = _env_int("ODDS_API_SCORES_DAILY_LEAGUES", 7)
    fetched: list[str] = []
    seen: set[str] = set()
    for code in codes:
        if len(fetched) >= budget:
            break
        if code in seen or code not in ODDS_API_SCORE_SPORTS:
            continue
        seen.add(code)
        if refresh_scores(code, **kwargs):
            fetched.append(code)
    return fetched


def _goals(value) -> int | None:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def final_scores(events: list[dict], resolve: Callable[[str], str | None]
                 ) -> list[tuple[str, str, str, int, int]]:
    """(UTC date, home, away, home goals, away goals) for every completed
    event whose two clubs resolve. ``resolve`` maps a provider name onto the
    stored vocabulary and returns None when unsure; an unsure club drops the
    match rather than risk grading the wrong fixture."""
    out = []
    for ev in events:
        if not ev.get("completed"):
            continue
        home_raw = str(ev.get("home_team") or "").strip()
        away_raw = str(ev.get("away_team") or "").strip()
        scores = {str(s.get("name") or "").strip(): _goals(s.get("score"))
                  for s in (ev.get("scores") or []) if isinstance(s, dict)}
        hg, ag = scores.get(home_raw), scores.get(away_raw)
        if not home_raw or not away_raw or hg is None or ag is None:
            continue
        try:
            when = datetime.fromisoformat(str(ev.get("commence_time")).replace("Z", "+00:00"))
        except ValueError:
            continue
        home, away = resolve(home_raw), resolve(away_raw)
        if not home or not away:
            continue
        out.append((when.astimezone(timezone.utc).date().isoformat(), home, away, hg, ag))
    return out
