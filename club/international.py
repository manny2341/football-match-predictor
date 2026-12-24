"""National-team ratings and predictions — a pool of its own.

WHY THIS IS A SEPARATE MODULE AND A SEPARATE RATING POOL

Elo is zero-sum inside a closed population. Every club league drifts to a mean
of 1500 because clubs only ever take points from each other, which is why
cross_league.py needs measured offsets before a Bundesliga side can be compared
with a Championship one. National teams are a different closed population
again: they play each other and never play clubs. Mixing the two numbers would
produce a rating scale on which "Nigeria 1520" and "Arsenal 1520" look
comparable, and they are not comparable in any sense.

So this module keeps its own store, its own lookup and its own predictor.
Nothing here reads or writes club ratings.

WHAT IT IS FOR

Domestic football empties out during an international window — measured on the
September 2026 break, 10 of 21 days carried one fixture or fewer — while 222
internationals were scheduled across the same days. This prices those fixtures
so the product has something to say when the leagues are asleep.

FRIENDLIES RATE, THEY DO NOT PUBLISH

A friendly is a real result and belongs in the ratings; it is also eleven
substitutions, a dead rubber and a manager looking at a left-back. Two separate
mechanisms reflect that:

  * K is lower for a friendly, so the result moves the rating less. This is the
    standard weighting used by World Football Elo and it is a rating decision.
  * `publish` is False, so no friendly ever becomes a published pick. That is a
    product decision: the hit rate should not be dragged by the least
    meaningful football on the calendar.

The two are deliberately independent. Turning one off does not turn off the
other.

VALIDATION

The original four-year build beat a base-rate benchmark on one pooled
holdout, but an October 2026 bookmaker comparison exposed large fixture-level
gaps and two reversed favourites. That pooled result is not launch evidence.
The model is therefore excluded from automated picks while the expanded
eight-year senior dataset and competition-specific walk-forward report are
rebuilt. Match Predictor may show the estimate only with the explicit
under-validation warning returned by `international_model_status()`.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import os
import sys
import tempfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
RATINGS_PATH = ROOT / "data" / "international_elos.json"
RESULTS_PATH = ROOT / "data" / "international_results.json"
VALIDATION_PATH = ROOT / "data" / "international_validation.json"

# Validation belongs to an exact model contract. A data refresh may preserve
# approval for the same version, but changing this value forces the next
# artefact back to pending until the new implementation is evaluated.
MODEL_VERSION = "international-elo-v4"

#: Every senior international since 1872, one row per match. Public domain
#: (CC0), maintained by volunteers, usually a day or two behind.
RESULTS_CSV_URL = "https://raw.githubusercontent.com/martj42/international_results/master/results.csv"

#: Upcoming matches kept by hand, for competitions The Odds API does not list.
FIXTURES_PATH = ROOT / "data" / "international_fixtures.json"

#: The Odds API sport keys. Its events list (fixtures and kick-offs) is free.
ODDS_API_INTL_SPORTS = {
    "NATIONS":      "soccer_uefa_nations_league",
    "AFCON":        "soccer_africa_cup_of_nations",
    "WORLD_CUP":    "soccer_fifa_world_cup",
    "WCQ_UEFA":     "soccer_fifa_world_cup_qualifiers_europe",
    "WCQ_CONMEBOL": "soccer_fifa_world_cup_qualifiers_south_america",
    "EURO":         "soccer_uefa_european_championship",
    "COPA_AMERICA": "soccer_conmebol_copa_america",
    "GOLD_CUP":     "soccer_concacaf_gold_cup",
}

#: The results list's tournament names. World Cup qualifying is one name there
#: and is split by the two teams' confederation.
_RESULTS_TOURNAMENTS = {
    "FIFA World Cup": "WORLD_CUP",
    "UEFA Nations League": "NATIONS",
    "UEFA Euro": "EURO",
    "Copa América": "COPA_AMERICA",
    "Gold Cup": "GOLD_CUP",
    "AFC Asian Cup": "ASIAN_CUP",
    "African Cup of Nations qualification": "AFCONQ",
    "African Cup of Nations": "AFCON",
    "Friendly": "FRIENDLY",
}


#: Competitions we read, with the two knobs that matter per competition.
#:
#: `k`       how far one result may move a rating. Competitive qualifiers move
#:           it most, a continental league phase slightly less, a friendly
#:           least. Weighting by importance is long-established practice; the
#:           values are the usual bands, not a fitted result, and they are the
#:           first thing to revisit if the ratings look sluggish or jumpy.
#: `publish` whether a fixture in this competition may become a published pick.
INTL_COMPS: dict[str, dict] = {
    "WORLD_CUP":    {"name": "FIFA World Cup",                    "flag": "🌍", "k": 50, "publish": True, "neutral_tournament": True},
    "WCQ_UEFA":     {"name": "World Cup Qualifying — UEFA",      "flag": "🌍", "k": 40, "publish": True},
    "WCQ_CAF":      {"name": "World Cup Qualifying — CAF",       "flag": "🌍", "k": 40, "publish": True},
    "WCQ_CONMEBOL": {"name": "World Cup Qualifying — CONMEBOL",  "flag": "🌍", "k": 40, "publish": True},
    "WCQ_AFC":      {"name": "World Cup Qualifying — AFC",       "flag": "🌏", "k": 40, "publish": True},
    "WCQ_CONCACAF": {"name": "World Cup Qualifying — Concacaf",  "flag": "🌎", "k": 40, "publish": True},
    "NATIONS":      {"name": "UEFA Nations League",              "flag": "🇪🇺", "k": 35, "publish": True},
    "EURO":         {"name": "UEFA European Championship",       "flag": "🇪🇺", "k": 45, "publish": True, "neutral_tournament": True},
    "COPA_AMERICA": {"name": "Copa América",                     "flag": "🌎", "k": 45, "publish": True, "neutral_tournament": True},
    "GOLD_CUP":     {"name": "Concacaf Gold Cup",                "flag": "🌎", "k": 40, "publish": True, "neutral_tournament": True},
    "ASIAN_CUP":    {"name": "AFC Asian Cup",                    "flag": "🌏", "k": 40, "publish": True, "neutral_tournament": True},
    "AFCONQ":       {"name": "AFCON Qualifying",                 "flag": "🌍", "k": 35, "publish": True},
    "AFCON":        {"name": "Africa Cup of Nations",            "flag": "🌍", "k": 40, "publish": True, "neutral_tournament": True},
    "FRIENDLY":     {"name": "International Friendly",           "flag": "🤝", "k": 15, "publish": False},
}

PUBLISHABLE = {c for c, m in INTL_COMPS.items() if m["publish"]}

#: Starting rating for a nation we have never seen.
BASE_ELO = 1500.0

#: Home advantage, in Elo points.
#:
#: Global fallback measured on the expanded 5,963-match, eight-year snapshot:
#:
#:     home win 46.5%   draw 24.2%   away win 29.2%
#:
#: Solving the Elo expectation for a home score share of (W + 0.5D)/N gives
#: 60.7 points. Live predictions prefer the regularized competition-specific
#: values stored in the artefact; this is only the fallback.
#:
#: Recheck with `measure_home_advantage(fetch_results())` rather than trusting
#: this line; it is a measurement with a date on it, not a law.
#:
#: Centralised senior finals are explicitly treated as neutral in INTL_COMPS.
HOME_ADVANTAGE = 60.7

#: Matches a nation needs before we will price it.
#:
#: Below this the rating is mostly still BASE_ELO and says nothing. San Marino
#: and São Tomé have genuinely played few matches in the window, and a
#: confident-looking number derived from three results is worse than declining
#: to price the fixture — the same rule cross_league.py applies when it drops a
#: UEFA tie with an unrated side.
MIN_MATCHES = 8


# A national-team rating artefact is operationally fresh only when the daily
# refresh has rebuilt it recently. International schedules are bursty, so a
# team's own last_match can be months old without the artefact itself being
# stale; the artefact timestamp is the correct signal here.
MODEL_MAX_AGE = timedelta(hours=48)


# ---------------------------------------------------------------------------
# Names
# ---------------------------------------------------------------------------
#: Feed spellings, mapped where they differ from the one the ratings use.
_ALIASES = {
    "Korea Republic": "South Korea",
    "Korea DPR": "North Korea",
    "IR Iran": "Iran",
    "Côte d'Ivoire": "Ivory Coast",
    "Cote d'Ivoire": "Ivory Coast",
    "Czechia": "Czech Republic",
    "Türkiye": "Turkey",
    "Turkiye": "Turkey",
    "Chinese Taipei": "Taiwan",
    "USA": "United States",
    "Congo DR": "DR Congo",
    "Cabo Verde": "Cape Verde",
    "Bosnia and Herzegovina": "Bosnia-Herzegovina",
    "Bosnia & Herzegovina": "Bosnia-Herzegovina",
    "Kyrgyzstan": "Kyrgyz Republic",
    "Brunei": "Brunei Darussalam",
    "São Tomé and Príncipe": "Sao Tome and Principe",
    "Saint Kitts and Nevis": "St. Kitts and Nevis",
    "Saint Lucia": "St. Lucia",
    "Saint Martin": "St. Martin",
    "Saint Vincent and the Grenadines": "St. Vincent and the Grenadines",
    "United States Virgin Islands": "US Virgin Islands",
}


def canonical_nation(name: str) -> str:
    """One spelling per nation, so a rating is not split across two keys."""
    n = (name or "").strip()
    return _ALIASES.get(n, n)


# ---------------------------------------------------------------------------
# Reading results
# ---------------------------------------------------------------------------
class InternationalFeedError(RuntimeError):
    """The upstream feed failed; distinct from a valid empty schedule."""


def _download_results() -> list[dict]:
    """The public results list as raw CSV rows. Raises when it cannot be read:
    a dead source and a quiet month are different states, and callers keep the
    last good snapshot rather than replace it with an empty one."""
    try:
        r = requests.get(RESULTS_CSV_URL, timeout=40)
        r.raise_for_status()
        rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8"))))
        if not rows or "tournament" not in rows[0]:
            raise ValueError("unexpected file")
        return rows
    except Exception as e:                       # noqa: BLE001
        raise InternationalFeedError(
            f"international results list failed: {type(e).__name__}") from e


def _parse_result(row: dict, confederations: dict[str, str]) -> dict | None:
    """One results-list row -> a flat match dict, or None if it is not a
    competition we rate or has no score yet."""
    home, away = (canonical_nation(row.get(k) or "") for k in ("home_team", "away_team"))
    tournament = row.get("tournament") or ""
    code = _RESULTS_TOURNAMENTS.get(tournament)
    if tournament == "FIFA World Cup qualification":
        conf = confederations.get(home)
        # Two confederations is an intercontinental play-off: no home for it.
        if conf and conf == confederations.get(away):
            code = f"WCQ_{conf}"
    if code not in INTL_COMPS or not (home and away):
        return None
    try:
        goals = int(row["home_score"]), int(row["away_score"])
        day = datetime.fromisoformat(row["date"]).replace(tzinfo=timezone.utc)
    except (KeyError, TypeError, ValueError):
        return None                               # "NA": not played yet
    return {
        "id": None, "comp": code, "date": day, "home": home, "away": away,
        "home_goals": goals[0], "away_goals": goals[1],
        "neutral_site": bool(str(row.get("neutral")).upper() == "TRUE"
                             or INTL_COMPS[code].get("neutral_tournament")),
        "completed": True,
    }


#: How far back each refresh looks for results the ledger is missing.
RECENT_DAYS = 120


def fetch_results(recent_days: int = RECENT_DAYS) -> list[dict]:
    """The stored ledger plus any recent results it is missing, oldest first.

    Friendlies are INCLUDED on purpose. They are real results and they inform
    the rating; `publish` keeps them out of picks, not out of history.

    A match already in the ledger is never replaced. The list gives a local
    date and the ledger a UTC kick-off, so the same match can be a day apart.
    """
    existing = load_results_snapshot()
    confederations = infer_confederations(existing)
    cutoff = datetime.now(timezone.utc) - timedelta(days=recent_days)
    nations = {n for m in existing for n in (m["home"], m["away"])} - {"Basque Country"}
    have: dict[tuple[str, str], list[date]] = defaultdict(list)
    for m in existing:
        have[(m["home"], m["away"])].append(m["date"].date())
    added = []
    for row in _download_results():
        m = _parse_result(row, confederations)
        if m is None or m["date"] < cutoff:
            continue
        if not {m["home"], m["away"]} <= nations:
            continue              # regional and unofficial sides
        # Either way round: at a neutral venue the two sources can disagree
        # about who was "home".
        days = have[(m["home"], m["away"])] + have.get((m["away"], m["home"]), [])
        if any(abs((d - m["date"].date()).days) <= 1 for d in days):
            continue
        have[(m["home"], m["away"])].append(m["date"].date())
        added.append(m)
    return sorted(existing + added, key=lambda m: (m["date"], _match_key(m)))


def _match_key(match: dict) -> str:
    event_id = match.get("id")
    if event_id:
        return f"id:{event_id}"
    stamp = match["date"].astimezone(timezone.utc).isoformat()
    return "|".join((str(match["comp"]), stamp, match["home"], match["away"]))


def _serialise_match(match: dict) -> dict:
    return {
        "id": match.get("id"),
        "comp": match["comp"],
        "date": match["date"].astimezone(timezone.utc).isoformat(timespec="seconds"),
        "home": match["home"],
        "away": match["away"],
        "home_goals": int(match["home_goals"]),
        "away_goals": int(match["away_goals"]),
        "neutral_site": bool(match.get("neutral_site")),
        "completed": True,
    }


def _atomic_write_json(path: Path, payload: dict) -> None:
    """Write a complete JSON document, then atomically replace the old one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2, sort_keys=False)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass
        raise


def load_results_snapshot(path: Path | None = None) -> list[dict]:
    """Read the reproducible result ledger used by ratings and validation."""
    target = path or RESULTS_PATH
    if not target.exists():
        return []
    raw = json.loads(target.read_text(encoding="utf-8"))
    rows = raw.get("matches")
    if not isinstance(rows, list):
        raise ValueError("international result snapshot has no matches list")
    out: list[dict] = []
    for row in rows:
        try:
            kickoff = datetime.fromisoformat(str(row["date"]).replace("Z", "+00:00"))
            if kickoff.tzinfo is None:
                kickoff = kickoff.replace(tzinfo=timezone.utc)
            comp = str(row["comp"])
            if comp not in INTL_COMPS:
                continue
            out.append({
                "id": row.get("id"),
                "comp": comp,
                "date": kickoff,
                "home": canonical_nation(str(row["home"])),
                "away": canonical_nation(str(row["away"])),
                "home_goals": int(row["home_goals"]),
                "away_goals": int(row["away_goals"]),
                "neutral_site": bool(
                    row.get("neutral_site")
                    or INTL_COMPS[comp].get("neutral_tournament")
                ),
                "completed": True,
            })
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("invalid row in international result snapshot") from exc
    out.sort(key=lambda m: (m["date"], _match_key(m)))
    return out


def refresh_results_snapshot(recent_days: int = RECENT_DAYS) -> list[dict]:
    """Add recent results to the durable ledger. Nothing is written unless the
    results list was read, so a failed run keeps the last good snapshot."""
    history = fetch_results(recent_days)
    _atomic_write_json(RESULTS_PATH, {
        "schema_version": 1,
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "github.com/martj42/international_results (CC0), added to the stored ledger",
        "competitions": sorted({m["comp"] for m in history}),
        "matches": [_serialise_match(match) for match in history],
    })
    return history


# ---------------------------------------------------------------------------
# Rating
# ---------------------------------------------------------------------------
#: Which confederation a competition belongs to. Friendlies belong to none —
#: they are the only fixtures that cross.
_COMP_CONFEDERATION = {
    "WCQ_CAF": "CAF", "AFCONQ": "CAF", "AFCON": "CAF",
    "WCQ_UEFA": "UEFA", "NATIONS": "UEFA", "EURO": "UEFA",
    "WCQ_CONMEBOL": "CONMEBOL", "COPA_AMERICA": "CONMEBOL",
    "WCQ_AFC": "AFC", "ASIAN_CUP": "AFC",
    "WCQ_CONCACAF": "CONCACAF", "GOLD_CUP": "CONCACAF",
    # The World Cup and friendlies connect confederations; they must not
    # overwrite a nation's confederation inferred from its own competition.
    "WORLD_CUP": None,
    "FRIENDLY": None,
}


def infer_confederations(matches: list[dict]) -> dict[str, str]:
    """Which pool each nation actually plays in, read off its competitive
    fixtures. Inferred rather than hardcoded so a new competition slug brings
    its nations with it."""
    conf: dict[str, str] = {}
    for m in matches:
        g = _COMP_CONFEDERATION.get(m["comp"])
        if not g:
            continue
        conf[m["home"]] = g
        conf[m["away"]] = g
    return conf


def _goal_multiplier(margin: int) -> float:
    """Dampened credit for a bigger win.

    A 4-0 says more than a 1-0, but not four times as much, and without
    dampening one thrashing of a weak side would overstate a nation for a year.
    The usual diminishing curve: 1, 1.5, then log-ish growth.
    """
    m = abs(margin)
    if m <= 1:
        return 1.0
    if m == 2:
        return 1.5
    return (11 + m) / 8.0


def estimate_home_advantages(matches: list[dict]) -> dict[str, float]:
    """Regularized home advantage per competition, measured from results.

    A single international value overstated home advantage in the Nations
    League by roughly thirty Elo points. Competition estimates are shrunk
    toward the global non-neutral value so smaller qualifiers do not inherit a
    wild number from a short run. Centralised finals are forced to zero because
    the feeds do not reliably mark their neutral venues.
    """
    def implied(rows: list[dict]) -> float:
        if not rows:
            return HOME_ADVANTAGE
        score = sum(
            1.0 if m["home_goals"] > m["away_goals"] else
            0.5 if m["home_goals"] == m["away_goals"] else 0.0
            for m in rows
        ) / len(rows)
        score = min(0.99, max(0.01, score))
        return -400 * math.log10(1 / score - 1)

    non_neutral = [m for m in matches if not m.get("neutral_site")]
    global_advantage = implied(non_neutral)
    out: dict[str, float] = {}
    for code, meta in INTL_COMPS.items():
        if meta.get("neutral_tournament"):
            out[code] = 0.0
            continue
        rows = [m for m in non_neutral if m["comp"] == code]
        if not rows:
            out[code] = round(global_advantage, 1)
            continue
        raw = implied(rows)
        weight = len(rows) / (len(rows) + 100.0)
        regularized = global_advantage + weight * (raw - global_advantage)
        out[code] = round(min(160.0, max(-40.0, regularized)), 1)
    return out


def build_ratings(
                  matches: list[dict] | None = None,
                  write: bool = True) -> dict[str, dict]:
    """Walk the history forward and produce a rating per nation.

    Forward, never backward: a rating is what we would have known at the time,
    so the table can be rebuilt from scratch and give the same answer.
    """
    history = matches if matches is not None else fetch_results()
    home_advantages = estimate_home_advantages(history)
    draw_table = estimate_draw_table(history, home_advantages)
    elo: dict[str, float] = defaultdict(lambda: BASE_ELO)
    played: dict[str, int] = defaultdict(int)
    last: dict[str, str] = {}

    for m in history:
        h, a = m["home"], m["away"]
        rh, ra = elo[h], elo[a]
        venue_advantage = (
            0.0 if m.get("neutral_site")
            else home_advantages.get(m["comp"], HOME_ADVANTAGE)
        )
        exp_h = 1.0 / (1.0 + 10 ** ((ra - rh - venue_advantage) / 400))
        gh, ga = m["home_goals"], m["away_goals"]
        score_h = 1.0 if gh > ga else (0.5 if gh == ga else 0.0)
        k = INTL_COMPS[m["comp"]]["k"] * _goal_multiplier(gh - ga)
        delta = k * (score_h - exp_h)
        elo[h] = rh + delta
        elo[a] = ra - delta
        played[h] += 1
        played[a] += 1
        stamp = m["date"].date().isoformat()
        last[h] = last[a] = stamp

    conf = infer_confederations(history)
    table = {
        nation: {
            "elo": round(rating, 2),
            "matches": played[nation],
            "last_match": last.get(nation),
            "confederation": conf.get(nation),
        }
        for nation, rating in sorted(elo.items(), key=lambda kv: -kv[1])
    }
    if write:
        previous_validation: dict = {}
        if RATINGS_PATH.exists():
            try:
                previous = json.loads(RATINGS_PATH.read_text(encoding="utf-8"))
                candidate = previous.get("validation") or {}
                if candidate.get("model_version") == MODEL_VERSION:
                    previous_validation = candidate
            except (OSError, ValueError, TypeError):
                previous_validation = {}
        validation = previous_validation or {
            "status": "pending",
            "automated_picks_approved": False,
            "model_version": MODEL_VERSION,
        }
        _atomic_write_json(RATINGS_PATH, {
            "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "source": "stored results ledger, per-competition K weighting",
            "model_version": MODEL_VERSION,
            "matches_rated": len(history),
            "home_advantage": HOME_ADVANTAGE,
            "home_advantage_by_competition": home_advantages,
            "draw_probability_by_gap": draw_table,
            "min_matches_to_price": MIN_MATCHES,
            # Rebuilding the data must never silently approve the model for
            # automated publication. Approval is a separate launch decision,
            # made only after the replacement passes its competition-specific
            # walk-forward and bookmaker-benchmark gates.
            "validation": validation,
            "nations": table,
        })
        reload_ratings()
    return table


_CACHE: dict | None = None


def _load() -> dict:
    global _CACHE
    if _CACHE is None:
        try:
            _CACHE = json.loads(RATINGS_PATH.read_text()) if RATINGS_PATH.exists() else {}
        except Exception:                        # noqa: BLE001
            _CACHE = {}
    return _CACHE


def reload_ratings() -> None:
    """Drop the in-process cache — used after a rebuild and by tests."""
    global _CACHE
    _CACHE = None


def international_model_status(now: datetime | None = None) -> dict:
    """Return the publication state of the national-team model.

    Match Predictor may expose the estimate with an explicit warning while a
    replacement is being evaluated. Automated AI Picks and accumulator legs
    have a stricter contract: the artefact must be fresh *and* carry an
    explicit validation approval. Missing metadata fails closed so an older
    artefact cannot become publishable merely because the code was upgraded.
    """
    artifact = _load()
    validation = artifact.get("validation") or {}
    approved = (
        validation.get("automated_picks_approved") is True
        and validation.get("model_version") == MODEL_VERSION
        and artifact.get("model_version") == MODEL_VERSION
    )
    checked_at = now or datetime.now(timezone.utc)
    if checked_at.tzinfo is None:
        checked_at = checked_at.replace(tzinfo=timezone.utc)

    updated_raw = artifact.get("updated")
    updated: datetime | None = None
    if updated_raw:
        try:
            updated = datetime.fromisoformat(str(updated_raw).replace("Z", "+00:00"))
            if updated.tzinfo is None:
                updated = updated.replace(tzinfo=timezone.utc)
        except (TypeError, ValueError):
            updated = None

    age_hours = None
    if updated is not None:
        age_hours = max(0.0, (checked_at - updated).total_seconds() / 3600)
    fresh = age_hours is not None and age_hours <= MODEL_MAX_AGE.total_seconds() / 3600
    ready = bool(approved and fresh)

    if ready:
        warning = None
        state = "ready"
    elif not approved and not fresh:
        state = "under_validation"
        warning = (
            "International estimates are under validation and the ratings "
            "snapshot is not current. They are excluded from AI Picks and "
            "accumulators."
        )
    elif not approved:
        state = "under_validation"
        warning = (
            "International estimates are under validation. They are excluded "
            "from AI Picks and accumulators until the replacement passes its "
            "launch checks."
        )
    else:
        state = "stale"
        warning = (
            "International ratings are temporarily out of date. They are "
            "excluded from AI Picks and accumulators until refreshed."
        )

    return {
        "state": state,
        "ready_for_automated_picks": ready,
        "automated_picks_approved": approved,
        "fresh": fresh,
        "updated": updated.isoformat() if updated else None,
        "age_hours": round(age_hours, 1) if age_hours is not None else None,
        "warning": warning,
    }


def filter_automated_picks(rows: list[dict]) -> list[dict]:
    """Exclude national-team rows while their model is not launch-ready.

    This is intentionally a serving-time guard as well as a generation-time
    guard.  A process may still hold an older accumulator cache, and the
    published ledger may contain future international rows created before a
    model version was paused.  Those rows stay in their audit stores and are
    still graded after the result; they simply do not appear on automated
    recommendation surfaces until the exact model version is fresh and has
    passed its explicit launch review.

    Filtering returns a new list and preserves rank order so callers can apply
    entitlement caps afterwards.
    """
    if international_model_status()["ready_for_automated_picks"]:
        return list(rows)
    return [row for row in rows if (row.get("league") or "") not in PUBLISHABLE]


def confederation_of(name: str) -> str | None:
    """Which rating sub-pool this nation sits in, or None if unknown."""
    row = (_load().get("nations") or {}).get(canonical_nation(name))
    return (row or {}).get("confederation")


def national_team_elo(name: str) -> tuple[float, int] | None:
    """(rating, matches) for a nation we can price, else None.

    None means "we decline to price this", and it has two causes that the
    caller does not need to tell apart: the nation is absent, or it has fewer
    than MIN_MATCHES results behind it. Either way a prediction would be a
    number with nothing behind it.
    """
    row = (_load().get("nations") or {}).get(canonical_nation(name))
    if not row:
        return None
    if int(row.get("matches") or 0) < MIN_MATCHES:
        return None
    return float(row["elo"]), int(row["matches"])


def competition_home_advantage(code: str | None) -> float:
    """The measured venue effect for a competition, with a safe fallback."""
    if not code:
        return HOME_ADVANTAGE
    values = _load().get("home_advantage_by_competition") or {}
    try:
        return float(values.get(code, HOME_ADVANTAGE))
    except (TypeError, ValueError):
        return HOME_ADVANTAGE


# ---------------------------------------------------------------------------
# Prediction
# ---------------------------------------------------------------------------
#: Conservative priors for draw frequency by rating gap. The live artefact
#: carries a table re-estimated by a forward rating walk over its own result
#: snapshot; walk-forward validation estimates a separate table from the
#: training period only, so the holdout cannot tune itself.
#:
#:     gap    0- 25   n=266   27.8% drawn
#:     gap   25- 75   n=893   26.0%
#:     gap   75-150   n=727   23.4%
#:     gap  150-250   n=289   22.1%
#:     gap  250-400   n=111   10.8%
#:     gap  400-600   n=  7    0.0%   <- not usable
#:
#: The last two entries are NOT measurements. Seven matches produced zero
#: draws, and encoding 0.0 would have the model assert that a draw is
#: impossible between mismatched sides, which is false and would price Double
#: Chance absurdly. They are a damped continuation of the curve, floored well
#: above zero. Replace them with real numbers when the sample fills in.
_DRAW_TABLE: list[tuple[float, float]] = [
    (25, 0.25), (75, 0.28), (150, 0.25), (250, 0.23),
    (400, 0.16), (600, 0.07), (10_000, 0.05),
]


def _draw_prob(abs_gap: float,
               table: list[tuple[float, float]] | list[list[float]] | None = None) -> float:
    selected = table or _DRAW_TABLE
    for boundary, prob in selected:
        if abs_gap <= boundary:
            return float(prob)
    return float(selected[-1][1])


def estimate_draw_table(matches: list[dict],
                        home_advantages: dict[str, float]) -> list[list[float]]:
    """Measure draw frequency against the rating gap known before kickoff."""
    counts = {boundary: [0, 0] for boundary, _ in _DRAW_TABLE}
    elo: dict[str, float] = defaultdict(lambda: BASE_ELO)
    ordered = sorted(matches, key=lambda m: (m["date"], _match_key(m)))
    for match in ordered:
        home, away = match["home"], match["away"]
        rh, ra = elo[home], elo[away]
        advantage = (
            0.0 if match.get("neutral_site")
            else home_advantages.get(match["comp"], HOME_ADVANTAGE)
        )
        gap = abs(rh - ra + advantage)
        boundary = next(b for b, _ in _DRAW_TABLE if gap <= b)
        counts[boundary][0] += 1
        counts[boundary][1] += int(match["home_goals"] == match["away_goals"])

        expected_home = 1.0 / (1.0 + 10 ** ((ra - rh - advantage) / 400))
        score_home = 1.0 if match["home_goals"] > match["away_goals"] else (
            0.5 if match["home_goals"] == match["away_goals"] else 0.0)
        k = INTL_COMPS[match["comp"]]["k"] * _goal_multiplier(
            match["home_goals"] - match["away_goals"])
        delta = k * (score_home - expected_home)
        elo[home] = rh + delta
        elo[away] = ra - delta

    table: list[list[float]] = []
    for boundary, prior in _DRAW_TABLE:
        n, draws = counts[boundary]
        # Forty prior matches prevent four extreme mismatches with no draw
        # from asserting that a draw is impossible.
        probability = (draws + 40 * prior) / (n + 40)
        table.append([float(boundary), round(probability, 4)])
    return table


def current_draw_table() -> list[list[float]] | list[tuple[float, float]]:
    table = _load().get("draw_probability_by_gap") or _DRAW_TABLE
    if not isinstance(table, list) or not table:
        return _DRAW_TABLE
    return table


def predict_international(home: str, away: str,
                          home_advantage: float | None = None,
                          competition: str | None = None) -> dict | None:
    """Elo-only prediction for a national-team fixture, or None if unpriceable.

    Deliberately the same shape as cross_league.predict_cross_league so
    multi_market_picks._extract_markets can consume it unchanged: 1X2 and
    Double Chance only, with every Poisson-derived market zeroed so the
    extractor's minimum-probability filter drops them cleanly. We have no
    attack/defence model for national teams, so BTTS and Over/Under would be
    invention.
    """
    ch = national_team_elo(home)
    ca = national_team_elo(away)
    if ch is None or ca is None:
        return None

    cf_h, cf_a = confederation_of(home), confederation_of(away)
    cross_confederation = bool(cf_h and cf_a and cf_h != cf_a)

    rh, _ = ch
    ra, _ = ca

    if home_advantage is None:
        home_advantage = competition_home_advantage(competition)
    gap = rh - ra + home_advantage
    exp_h = 1.0 / (1.0 + 10 ** (-gap / 400))
    p_draw = _draw_prob(abs(gap), current_draw_table())
    p_home = exp_h * (1 - p_draw)
    p_away = (1 - exp_h) * (1 - p_draw)

    if gap >= 200:    score = (2, 0)
    elif gap >= 50:   score = (2, 1)
    elif gap >= -50:  score = (1, 1)
    elif gap >= -200: score = (1, 2)
    else:             score = (0, 2)

    return {
        "p_home": float(p_home),
        "p_draw": float(p_draw),
        "p_away": float(p_away),
        "lambda_home": 1.4 if gap >= 0 else 1.0,
        "lambda_away": 1.4 if gap < 0 else 1.0,
        "most_likely_score": {"h": score[0], "a": score[1]},
        "top_scores": [{"h": score[0], "a": score[1], "p": 0.15}],
        "btts_yes": 0.0, "btts_no": 0.0,
        "over_1_5": 0.0, "under_1_5": 0.0,
        "over_2_5": 0.0, "under_2_5": 0.0,
        "over_3_5": 0.0, "under_3_5": 0.0,
        "clean_sheet_home": 0.0, "clean_sheet_away": 0.0,
        "_features": {
            "elo_diff": float(rh - ra),
            "cross_confederation": cross_confederation,
            "home_advantage": float(home_advantage),
            "att_diff": 0.0, "def_diff": 0.0,
            "form_diff_pts5": 0.0,
            "home_streak_unbeaten": 0.0, "away_streak_unbeaten": 0.0,
            "home_streak_wins": 0.0, "away_streak_wins": 0.0,
            "h2h_home_pts": 1.5,
        },
    }


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------
def _saved_fixtures() -> list[dict]:
    """The hand-kept list as {code, date, date_only, home, away, neutral_site}."""
    raw = json.loads(FIXTURES_PATH.read_text(encoding="utf-8"))
    out = []
    for code, comp in raw["competitions"].items():
        for m in comp["matches"]:
            when = datetime.fromisoformat(m["date"].replace("Z", "+00:00"))
            out.append({"code": code,
                        "date": when if when.tzinfo else when.replace(tzinfo=timezone.utc),
                        "date_only": len(m["date"]) == 10,
                        "home": canonical_nation(m["home"]), "away": canonical_nation(m["away"]),
                        "neutral_site": bool(m.get("neutral_site"))})
    return out


def _odds_api_fixtures(code: str) -> list[dict]:
    """The Odds API's upcoming matches in one competition; [] without a key.
    A failed call raises: it must not read as "no matches scheduled"."""
    from club.odds_api_scores import api_key, get_events
    sport, key = ODDS_API_INTL_SPORTS.get(code), api_key()
    if not sport or not key:
        return []
    try:
        events = get_events(sport, key, get=requests.get)
        return [{"code": code, "date_only": False, "neutral_site": False,
                 "date": datetime.fromisoformat(ev["commence_time"].replace("Z", "+00:00")),
                 "home": canonical_nation(ev["home_team"]),
                 "away": canonical_nation(ev["away_team"])} for ev in events]
    except Exception as e:                       # noqa: BLE001
        # The URL carries the key, so name the error type only.
        raise InternationalFeedError(
            f"international fixtures failed for {code}: {type(e).__name__}") from None


def fetch_international_fixtures(days_ahead: int = 21,
                                 publishable_only: bool = True) -> list[dict]:
    """Upcoming internationals both sides of which we can price.

    From The Odds API, plus the hand-kept list for competitions it does not
    cover. `publishable_only` is the product half of the friendly rule. It
    defaults to True so no caller has to remember; pass False only to inspect
    what is being withheld, never to publish it.
    """
    now = datetime.now(timezone.utc)
    end = now + timedelta(days=max(1, days_ahead))
    codes = [c for c in INTL_COMPS if (c in PUBLISHABLE or not publishable_only)]

    listed = [f for code in codes for f in _odds_api_fixtures(code)]
    # The provider's kick-off replaces a saved one for the same meeting.
    saved = [f for f in _saved_fixtures() if f["code"] in codes and not any(
        (g["code"], g["home"], g["away"]) == (f["code"], f["home"], f["away"])
        and abs(g["date"] - f["date"]) <= timedelta(days=10) for g in listed)]

    out, seen, unrated = [], set(), set()
    for f in listed + saved:
        # A match with no kick-off time yet is upcoming until its day is over.
        ends = f["date"] + timedelta(days=1) if f["date_only"] else f["date"]
        key = (f["code"], f["date"], f["home"], f["away"])
        if ends < now or f["date"] > end or key in seen:
            continue
        # Both sides must be priceable, or there is nothing to say.
        missing = {n for n in (f["home"], f["away"]) if national_team_elo(n) is None}
        if missing:
            unrated |= missing
            continue
        seen.add(key)
        meta = INTL_COMPS[f["code"]]
        out.append({
            "code": f["code"], "name": meta["name"], "flag": meta["flag"],
            "date": f["date"], "date_only": f["date_only"],
            "home": f["home"], "away": f["away"],
            "neutral_site": bool(f["neutral_site"] or meta.get("neutral_tournament")),
        })
    if unrated:
        print(f"[international] left out, no rating for: {', '.join(sorted(unrated))}")
    out.sort(key=lambda f: f["date"])
    return out


def measure_home_advantage(matches: list[dict]) -> dict:
    """Home win/draw/loss split — the evidence behind HOME_ADVANTAGE.

    Kept in the module rather than a notebook so the constant above can be
    rechecked against fresh history with one call instead of being taken on
    trust.
    """
    w = d = l = 0
    for m in matches:
        if m["home_goals"] > m["away_goals"]:   w += 1
        elif m["home_goals"] == m["away_goals"]: d += 1
        else:                                    l += 1
    n = max(1, w + d + l)
    share = (w + 0.5 * d) / n
    implied = -400 * math.log10(1 / share - 1) if 0 < share < 1 else 0.0
    return {"matches": n, "home_win_pct": round(100 * w / n, 1),
            "draw_pct": round(100 * d / n, 1), "away_win_pct": round(100 * l / n, 1),
            "implied_home_advantage_elo": round(implied, 1)}


# ---------------------------------------------------------------------------
# Refresh + validation
# ---------------------------------------------------------------------------
def refresh_international_data() -> dict:
    """Atomically refresh results first, then rebuild ratings from that ledger."""
    history = refresh_results_snapshot()
    table = build_ratings(matches=history, write=True)
    return {"matches": len(history), "nations": len(table)}


def _metric_summary(rows: list[dict]) -> dict:
    if not rows:
        return {"matches": 0, "log_loss": None, "brier": None,
                "accuracy": None, "ece": None}
    eps = 1e-12
    log_loss = 0.0
    brier = 0.0
    correct = 0
    buckets: dict[int, list[tuple[float, int]]] = defaultdict(list)
    for row in rows:
        probs = row["probs"]
        actual = int(row["actual"])
        log_loss -= math.log(max(eps, probs[actual]))
        brier += sum((prob - (1.0 if i == actual else 0.0)) ** 2
                     for i, prob in enumerate(probs))
        predicted = max(range(3), key=lambda i: probs[i])
        hit = int(predicted == actual)
        correct += hit
        confidence = probs[predicted]
        buckets[min(9, int(confidence * 10))].append((confidence, hit))
    n = len(rows)
    ece = sum(
        (len(bucket) / n)
        * abs(sum(conf for conf, _ in bucket) / len(bucket)
              - sum(hit for _, hit in bucket) / len(bucket))
        for bucket in buckets.values()
    )
    return {
        "matches": n,
        "log_loss": round(log_loss / n, 4),
        "brier": round(brier / n, 4),
        "accuracy": round(correct / n, 4),
        "ece": round(ece, 4),
    }


def walk_forward_validation(
    matches: list[dict],
    holdout_start: date | None = None,
    write: bool = False,
) -> dict:
    """Evaluate only predictions knowable before each holdout fixture.

    This is a launch gate, not a tuning notebook. Ratings advance in date
    order, a prediction is recorded before that match updates either nation,
    and results are reported by competition as well as overall. A bookmaker
    benchmark remains mandatory for approval and cannot be fabricated from
    the results list, which carries no closing 1X2 prices.
    """
    ordered = sorted(matches, key=lambda m: (m["date"], _match_key(m)))
    if not ordered:
        raise ValueError("cannot validate an empty international history")
    cutoff = holdout_start or date(2025, 1, 1)
    training_matches = [m for m in ordered if m["date"].date() < cutoff]
    home_advantages = estimate_home_advantages(training_matches)
    draw_table = estimate_draw_table(training_matches, home_advantages)
    elo: dict[str, float] = defaultdict(lambda: BASE_ELO)
    played: dict[str, int] = defaultdict(int)
    rows: list[dict] = []
    train_outcomes = [0, 0, 0]

    for match in ordered:
        home, away = match["home"], match["away"]
        rh, ra = elo[home], elo[away]
        advantage = (
            0.0 if match.get("neutral_site")
            else home_advantages.get(match["comp"], HOME_ADVANTAGE)
        )
        gap = rh - ra + advantage
        exp_home = 1.0 / (1.0 + 10 ** (-gap / 400))
        p_draw = _draw_prob(abs(gap), draw_table)
        probs = (exp_home * (1 - p_draw), p_draw,
                 (1 - exp_home) * (1 - p_draw))
        goals_home = int(match["home_goals"])
        goals_away = int(match["away_goals"])
        actual = 0 if goals_home > goals_away else (1 if goals_home == goals_away else 2)

        if match["date"].date() < cutoff:
            train_outcomes[actual] += 1
        elif played[home] >= MIN_MATCHES and played[away] >= MIN_MATCHES:
            rows.append({"comp": match["comp"], "probs": probs, "actual": actual})

        expected_home = 1.0 / (1.0 + 10 ** ((ra - rh - advantage) / 400))
        score_home = 1.0 if goals_home > goals_away else (
            0.5 if goals_home == goals_away else 0.0)
        k = INTL_COMPS[match["comp"]]["k"] * _goal_multiplier(goals_home - goals_away)
        delta = k * (score_home - expected_home)
        elo[home] = rh + delta
        elo[away] = ra - delta
        played[home] += 1
        played[away] += 1

    total_train = sum(train_outcomes)
    if total_train == 0:
        raise ValueError("holdout leaves no training outcomes for the baseline")
    base_probs = tuple(count / total_train for count in train_outcomes)
    base_rows = [{**row, "probs": base_probs} for row in rows]
    by_comp: dict[str, dict] = {}
    for comp in sorted({row["comp"] for row in rows}):
        comp_rows = [row for row in rows if row["comp"] == comp]
        by_comp[comp] = _metric_summary(comp_rows)

    model_metrics = _metric_summary(rows)
    baseline_metrics = _metric_summary(base_rows)
    enough_evidence = model_metrics["matches"] >= 250
    beats_baseline = bool(
        model_metrics["log_loss"] is not None
        and model_metrics["log_loss"] < baseline_metrics["log_loss"]
        and model_metrics["brier"] < baseline_metrics["brier"]
    )
    report = {
        "model_version": MODEL_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "holdout_start": cutoff.isoformat(),
        "overall": model_metrics,
        "base_rate_baseline": baseline_metrics,
        "home_advantage_by_competition": home_advantages,
        "draw_probability_by_gap": draw_table,
        "by_competition": by_comp,
        "launch_gate": {
            "enough_walk_forward_evidence": enough_evidence,
            "beats_base_rate_baseline": beats_baseline,
            "bookmaker_benchmark_available": False,
            "bookmaker_benchmark_passed": False,
            "automated_picks_approved": False,
            "reason": (
                "A licensed or authorised closing-odds dataset is still "
                "required for the bookmaker benchmark."
            ),
        },
    }
    if write:
        _atomic_write_json(VALIDATION_PATH, report)
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Refresh and validate international ratings")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("refresh", help="refresh result ledger and ratings")
    validate = commands.add_parser("validate", help="run walk-forward launch checks")
    validate.add_argument("--holdout-start", default="2025-01-01")
    args = parser.parse_args()

    if args.command == "refresh":
        result = refresh_international_data()
        print(json.dumps(result, indent=2))
        return 0

    history = load_results_snapshot()
    start = date.fromisoformat(args.holdout_start)
    report = walk_forward_validation(history, holdout_start=start, write=True)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
