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

Fitted on the 2,024 internationals before 2026-01-01, evaluated on the 269
after it, which the rating walk never saw:

                                log-loss    Brier   accuracy
    this model                    0.9852   0.5864      54.6%
    base rates only               1.0388   0.6252          -

Better than the base-rate baseline on both proper scoring rules. For scale,
the club model on the same measures reads 0.9491 / 59.5% — international
football is genuinely harder to predict than league football, and the numbers
here should not be expected to match it.

Two variants were tried and REJECTED because they scored worse, not because
they felt wrong: shrinking the rating spread toward the mean (x0.85 -> 0.9867,
x0.5 -> 1.0026) and halving K (0.9957). The spread looks too confident to the
eye — Nigeria is 74% at home to Ghana — and the held-out data says the eye is
wrong. Re-run the backtest before tuning either knob.
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
RATINGS_PATH = ROOT / "data" / "international_elos.json"

ESPN_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/soccer/{slug}/scoreboard?dates={month}"


#: Competitions we read, with the two knobs that matter per competition.
#:
#: `k`       how far one result may move a rating. Competitive qualifiers move
#:           it most, a continental league phase slightly less, a friendly
#:           least. Weighting by importance is long-established practice; the
#:           values are the usual bands, not a fitted result, and they are the
#:           first thing to revisit if the ratings look sluggish or jumpy.
#: `publish` whether a fixture in this competition may become a published pick.
INTL_COMPS: dict[str, dict] = {
    "WCQ_UEFA":     {"espn": "fifa.worldq.uefa",      "name": "World Cup Qualifying — UEFA",      "flag": "🌍", "k": 40, "publish": True},
    "WCQ_CAF":      {"espn": "fifa.worldq.caf",       "name": "World Cup Qualifying — CAF",       "flag": "🌍", "k": 40, "publish": True},
    "WCQ_CONMEBOL": {"espn": "fifa.worldq.conmebol",  "name": "World Cup Qualifying — CONMEBOL",  "flag": "🌍", "k": 40, "publish": True},
    "NATIONS":      {"espn": "uefa.nations",          "name": "UEFA Nations League",              "flag": "🇪🇺", "k": 35, "publish": True},
    "AFCONQ":       {"espn": "caf.nations_qual",      "name": "AFCON Qualifying",                 "flag": "🌍", "k": 35, "publish": True},
    "AFCON":        {"espn": "caf.nations",           "name": "Africa Cup of Nations",            "flag": "🌍", "k": 40, "publish": True},
    "FRIENDLY":     {"espn": "fifa.friendly",         "name": "International Friendly",           "flag": "🤝", "k": 15, "publish": False},
}

PUBLISHABLE = {c for c, m in INTL_COMPS.items() if m["publish"]}

#: Starting rating for a nation we have never seen.
BASE_ELO = 1500.0

#: Home advantage, in Elo points.
#:
#: MEASURED, not assumed, on the 2,293 completed internationals in the four
#: years to September 2026:
#:
#:     home win 47.1%   draw 24.1%   away win 28.9%
#:
#: Solving the Elo expectation for a home score share of (W + 0.5D)/N gives
#: 63.9 points. Club football in this repo uses 65
#: (cross_league.HOME_ADVANTAGE), so the two are nearly identical — which is
#: worth knowing, because the assumption that internationals have a much
#: larger home edge does not survive this sample.
#:
#: Recheck with `measure_home_advantage(fetch_results())` rather than trusting
#: this line; it is a measurement with a date on it, not a law.
#:
#: LIMITATION: ESPN does not populate `neutralSite` on these events, so a
#: tournament tie on neutral ground is rated as though the nominal home side
#: had home advantage. AFCON finals inflate that slightly. Recheck if a
#: neutral-venue signal ever appears in the payload.
HOME_ADVANTAGE = 63.9

#: Matches a nation needs before we will price it.
#:
#: Below this the rating is mostly still BASE_ELO and says nothing. San Marino
#: and São Tomé have genuinely played few matches in the window, and a
#: confident-looking number derived from three results is worse than declining
#: to price the fixture — the same rule cross_league.py applies when it drops a
#: UEFA tie with an unrated side.
MIN_MATCHES = 8

#: How much history the rating pass reads.
DEFAULT_MONTHS_BACK = 48


# ---------------------------------------------------------------------------
# Names
# ---------------------------------------------------------------------------
#: ESPN's display names, mapped where they differ from the common form.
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
}


def canonical_nation(name: str) -> str:
    """One spelling per nation, so a rating is not split across two keys."""
    n = (name or "").strip()
    return _ALIASES.get(n, n)


# ---------------------------------------------------------------------------
# Reading results
# ---------------------------------------------------------------------------
def _months(back: int) -> list[str]:
    """YYYYMM strings, newest first.

    ESPN answers HTTP 400 to a ranged date query on this endpoint and returns
    only the current matchday when given no dates, so one calendar month per
    request is the only form that covers a window. Learned the hard way: the
    ranged form silently emptied every UEFA competition for a fortnight.
    """
    out, cursor = [], date.today().replace(day=1)
    for _ in range(max(1, back)):
        out.append(cursor.strftime("%Y%m"))
        cursor = (cursor - timedelta(days=1)).replace(day=1)
    return out


def _events(slug: str, month: str, timeout: float = 15.0) -> list[dict]:
    try:
        r = requests.get(ESPN_SCOREBOARD.format(slug=slug, month=month), timeout=timeout)
        r.raise_for_status()
        return (r.json() or {}).get("events") or []
    except Exception as e:                       # noqa: BLE001
        # Logged, never swallowed into an empty list without a word — a dead
        # feed and a quiet month must not look identical.
        print(f"! [international] {slug} {month}: {e}")
        return []


def _parse(ev: dict, comp_code: str) -> dict | None:
    """One ESPN event -> a flat match dict, or None if unusable."""
    comps = ev.get("competitions") or []
    if not comps:
        return None
    c = comps[0]
    home = away = None
    hs = as_ = None
    for side in c.get("competitors") or []:
        team = canonical_nation(((side.get("team") or {}).get("displayName")) or "")
        try:
            score = int(side.get("score")) if side.get("score") is not None else None
        except (TypeError, ValueError):
            score = None
        if side.get("homeAway") == "home":
            home, hs = team, score
        elif side.get("homeAway") == "away":
            away, as_ = team, score
    if not (home and away):
        return None
    try:
        kickoff = datetime.fromisoformat((ev.get("date") or "").replace("Z", "+00:00"))
    except ValueError:
        return None
    completed = bool((((ev.get("status") or {}).get("type")) or {}).get("completed"))
    return {
        "id": ev.get("id"),
        "comp": comp_code,
        "date": kickoff,
        "home": home,
        "away": away,
        "home_goals": hs,
        "away_goals": as_,
        "completed": completed and hs is not None and as_ is not None,
    }


def fetch_results(months_back: int = DEFAULT_MONTHS_BACK,
                  comps: list[str] | None = None) -> list[dict]:
    """Completed internationals, oldest first — the rating pass input.

    Friendlies are INCLUDED here on purpose. They are real results and they
    inform the rating; `publish` keeps them out of picks, not out of history.
    """
    codes = comps or list(INTL_COMPS)
    seen: set = set()
    out: list[dict] = []
    for code in codes:
        slug = INTL_COMPS[code]["espn"]
        for month in _months(months_back):
            for ev in _events(slug, month):
                m = _parse(ev, code)
                if not m or not m["completed"]:
                    continue
                key = m["id"] or (m["date"], m["home"], m["away"])
                if key in seen:
                    continue
                seen.add(key)
                out.append(m)
    out.sort(key=lambda m: m["date"])
    return out


# ---------------------------------------------------------------------------
# Rating
# ---------------------------------------------------------------------------
#: Which confederation a competition belongs to. Friendlies belong to none —
#: they are the only fixtures that cross.
_COMP_CONFEDERATION = {
    "WCQ_CAF": "CAF", "AFCONQ": "CAF", "AFCON": "CAF",
    "WCQ_UEFA": "UEFA", "NATIONS": "UEFA",
    "WCQ_CONMEBOL": "CONMEBOL",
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


def build_ratings(months_back: int = DEFAULT_MONTHS_BACK,
                  matches: list[dict] | None = None,
                  write: bool = True) -> dict[str, dict]:
    """Walk the history forward and produce a rating per nation.

    Forward, never backward: a rating is what we would have known at the time,
    so the table can be rebuilt from scratch and give the same answer.
    """
    history = matches if matches is not None else fetch_results(months_back)
    elo: dict[str, float] = defaultdict(lambda: BASE_ELO)
    played: dict[str, int] = defaultdict(int)
    last: dict[str, str] = {}

    for m in history:
        h, a = m["home"], m["away"]
        rh, ra = elo[h], elo[a]
        exp_h = 1.0 / (1.0 + 10 ** ((ra - rh - HOME_ADVANTAGE) / 400))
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
        RATINGS_PATH.parent.mkdir(parents=True, exist_ok=True)
        RATINGS_PATH.write_text(json.dumps({
            "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "source": "ESPN scoreboard, per-competition K weighting",
            "matches_rated": len(history),
            "home_advantage": HOME_ADVANTAGE,
            "min_matches_to_price": MIN_MATCHES,
            "nations": table,
        }, indent=2))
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


# ---------------------------------------------------------------------------
# Prediction
# ---------------------------------------------------------------------------
#: Draw frequency by rating gap, MEASURED on the same 2,293 matches the
#: ratings are built from, walking forward so each gap is the one we would
#: have known before kickoff:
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
    (25, 0.28), (75, 0.26), (150, 0.23), (250, 0.22),
    (400, 0.11), (600, 0.07), (10_000, 0.05),
]


def _draw_prob(abs_gap: float) -> float:
    for boundary, prob in _DRAW_TABLE:
        if abs_gap <= boundary:
            return prob
    return _DRAW_TABLE[-1][1]


def predict_international(home: str, away: str,
                          home_advantage: float = HOME_ADVANTAGE) -> dict | None:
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

    # Refuse a fixture whose two sides are rated in different sub-pools.
    #
    # THIS IS THE LIMITATION THAT MATTERS. Measured on the 2,293-match history:
    # only 4.3% of matches cross confederations, and every single one of those
    # is a friendly. The rating graph is therefore three weakly-connected
    # islands joined by a handful of the lowest-weight fixtures we read, so a
    # CAF rating and a UEFA rating are not on a common scale — the table has
    # Morocco above Spain and France, which is an artefact of CAF sides
    # playing far more matches inside a separate pool, not a claim about
    # football.
    #
    # Within a competition this cancels: every publishable competition is
    # intra-confederation (measured: zero cross-confederation fixtures in any
    # of them), so both sides carry the same pool offset and the DIFFERENCE is
    # sound. That is what the prediction uses.
    #
    # The guard makes that guarantee enforced instead of incidental. If an
    # intercontinental playoff ever appears in a publishable competition, this
    # declines to price it rather than quietly comparing two different scales.
    cf_h, cf_a = confederation_of(home), confederation_of(away)
    if cf_h and cf_a and cf_h != cf_a:
        return None

    rh, _ = ch
    ra, _ = ca

    gap = rh - ra + home_advantage
    exp_h = 1.0 / (1.0 + 10 ** (-gap / 400))
    p_draw = _draw_prob(abs(gap))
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
def fetch_international_fixtures(days_ahead: int = 21,
                                 publishable_only: bool = True) -> list[dict]:
    """Upcoming internationals both sides of which we can price.

    `publishable_only` is the product half of the friendly rule. It defaults to
    True so no caller has to remember; pass False only to inspect what is being
    withheld, never to publish it.
    """
    now = datetime.now(timezone.utc)
    end = now + timedelta(days=max(1, days_ahead))
    codes = [c for c in INTL_COMPS if (c in PUBLISHABLE or not publishable_only)]

    # EVERY calendar month the window touches, not just its two ends.
    #
    # This was {now, end}, which silently skipped the middle: at days_ahead=90
    # it queried September and December and never asked for October or
    # November, so a WIDER window returned FEWER fixtures — 150 at 21 days
    # against 96 at 90, ending 29 Sep instead of 6 Oct. International football
    # runs in windows a month or more apart, so the skipped months are exactly
    # where the fixtures are.
    months: list[str] = []
    cursor = now.replace(day=1)
    while cursor <= end:
        months.append(cursor.strftime("%Y%m"))
        nxt = cursor.replace(day=28) + timedelta(days=4)
        cursor = nxt.replace(day=1)

    out, seen = [], set()
    for code in codes:
        meta = INTL_COMPS[code]
        for month in months:
            for ev in _events(meta["espn"], month):
                m = _parse(ev, code)
                if not m or m["completed"]:
                    continue
                if not (now <= m["date"] <= end):
                    continue
                key = m["id"] or (m["date"], m["home"], m["away"])
                if key in seen:
                    continue
                # Both sides must be priceable, or there is nothing to say.
                if national_team_elo(m["home"]) is None or national_team_elo(m["away"]) is None:
                    continue
                seen.add(key)
                out.append({
                    "code": code,
                    "name": meta["name"],
                    "flag": meta["flag"],
                    "date": m["date"],
                    "home": m["home"],
                    "away": m["away"],
                })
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
