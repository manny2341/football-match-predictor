"""
Cross-league prediction — for competitions where teams come from different
domestic leagues (UCL/UEL/UECL qualifiers, Club World Cup, international
friendlies, Copa Libertadores, etc.).

Per-league models only know teams from that league. For a match like Molde
(Norway) vs Ferencváros (Hungary), neither model has both teams' features.

Our workaround: use **Elo-only prediction**. We already maintain a global
team-Elo registry via `cross_league_priors.py` — 574+ teams from 18 leagues.
For any two teams both in the registry, we can apply the standard Elo
formula to get win/draw/loss probabilities.

Limitations vs full model:
  - No Poisson attack/defence lambdas → no BTTS / Over-Under / Correct Score
  - Just 1X2 + Double Chance (derived from p_home/p_draw/p_away)
  - Lower baseline confidence — surfaces get flagged with "Elo-only" tag
  - Only covers matches where BOTH teams are in our registry (~40-60% of
    typical UEFA qualifier ties this window)
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from pathlib import Path

import requests

from club.build_features import PRIORS_PATH


# ---------------------------------------------------------------------------
# Elo lookup
# ---------------------------------------------------------------------------
_ELO_REGISTRY: dict[str, float] | None = None


def _load_registry() -> dict[str, float]:
    """Flatten {team: {league: elo}} → {team: best_elo} for fast lookup."""
    global _ELO_REGISTRY
    if _ELO_REGISTRY is not None:
        return _ELO_REGISTRY
    if not PRIORS_PATH.exists():
        _ELO_REGISTRY = {}
        return _ELO_REGISTRY
    try:
        raw = json.loads(PRIORS_PATH.read_text())
    except (json.JSONDecodeError, OSError):
        _ELO_REGISTRY = {}
        return _ELO_REGISTRY
    # If a team appears in multiple leagues, take their highest Elo — reflects
    # their strongest recent form. This is a heuristic; a proper cross-league
    # calibration would weight by league strength.
    flat: dict[str, float] = {}
    for team, entries in raw.items():
        if not entries:
            continue
        flat[team] = float(max(entries.values()))
    _ELO_REGISTRY = flat
    return flat


# ESPN uses different team names in its UEFA competition feeds than in its
# domestic league feeds (e.g. "FC Twente" in UEL vs "Twente" in Eredivisie).
# Map UEFA-feed names to whatever our Elo registry actually has. Teams from
# leagues we don't cover (Slovak, Cypriot, Ukrainian, etc.) are omitted —
# they get silently skipped in the both-teams-known filter, which is the
# right behaviour (no data = no prediction).
UEFA_TEAM_ALIASES: dict[str, str] = {
    # No shared identity word with the registry name, so the token fallback
    # cannot reach these. Both play in leagues we model, so the Elo is there —
    # only the spelling differs.
    "Sporting CP":    "Sp Lisbon",
    "Sporting Lisbon": "Sp Lisbon",
    "Stade Rennais":  "Rennes",
    # "Inter Milan" contains both "Inter" and "Milan", two different Serie A
    # clubs, so the token fallback correctly refuses to pick between them.
    "Inter Milan":    "Inter",
    # Dutch — from N1
    "FC Twente":         "Twente",
    "PSV Eindhoven":     "PSV Eindhoven",
    "AZ Alkmaar":        "AZ Alkmaar",
    "Feyenoord":         "Feyenoord",
    "Ajax":              "Ajax",
    "FC Utrecht":        "Utrecht",
    # Swedish — from SWE
    "Mjällby AIF":       "Mjallby",
    "Hammarby IF":       "Hammarby",
    "Malmö FF":          "Malmo FF",
    "IF Elfsborg":       "Elfsborg",
    "IFK Göteborg":      "Goteborg",
    "BK Häcken":         "Hacken",
    "Djurgården":        "Djurgarden",
    # Norwegian — from NOR
    "SK Brann":          "Brann",
    "Bodø/Glimt":        "Bodo/Glimt",
    "Molde":             "Molde",
    "Viking FK":         "Viking",
    "Vålerenga":         "Valerenga",
    # Belgian — from B1
    "Union Saint-Gilloise": "St. Gilloise",
    "Sint Truiden":         "St Truiden",
    "Sint-Truiden":         "St Truiden",
    "Royale Union SG":      "St. Gilloise",
    # Turkish — from T1 (Fenerbahce/Besiktas already match)
    "Galatasaray":       "Galatasaray",
    # Portuguese — from P1 (Benfica already matches)
    # The registry spells it "Sp Braga"; "Braga" was never in it, so this
    # alias resolved nothing and every Braga tie went unpriced.
    "SC Braga":          "Sp Braga",
    "FC Porto":          "Porto",
    "Vitória de Guimarães": "Guimaraes",
    # Scottish — from SC0
    "Rangers":           "Rangers",
    "Celtic":            "Celtic",
    "Heart of Midlothian": "Hearts",
    # Polish — from POL (added Jul 2026 for UCLQ/UELQ coverage)
    "Lech Poznan":       "Lech Poznan",
    "Gornik Zabrze":     "Gornik Zabrze",
    "Legia Warsaw":      "Legia Warszawa",
    "Rakow Czestochowa": "Rakow Czestochowa",
    "Jagiellonia Bialystok": "Jagiellonia",
    # Swiss — from SWZ
    "FC Thun":           "Thun",
    "St. Gallen":        "St. Gallen",
    "Young Boys":        "Young Boys",
    "FC Basel":          "Basel",
    "Servette FC":       "Servette",
    # Austrian — from AUT
    "SK Sturm Graz":     "Sturm Graz",
    "Red Bull Salzburg": "Salzburg",
    "Rapid Vienna":      "Rapid Wien",
    "Austria Vienna":    "Austria Wien",
    "LASK Linz":         "LASK",
    # Danish — from DNK
    "AGF":               "Aarhus",
    "FC Midtjylland":    "Midtjylland",
    "FC Copenhagen":     "FC Copenhagen",
    "Brondby IF":        "Brondby",
    "Nordsjaelland":     "Nordsjaelland",
    # Romanian — from ROU (added Jul 2026)
    "CSU Craiova":       "U Craiova 1948",   # newer club
    "Universitatea Craiova": "Univ. Craiova",  # older, more historically covered
    "CFR 1907 Cluj":     "CFR Cluj",
    "FCSB":              "FCSB",
    "Rapid Bucuresti":   "FC Rapid Bucuresti",
    # French — from F1
    "Paris Saint-Germain": "Paris SG",
    # The Odds API drops the hyphen, and without this the token fallback
    # reaches "Paris FC" (every word of "Paris FC" bar the club word is in
    # "Paris Saint Germain"): a PSG tie priced as Paris FC.
    "Paris Saint Germain": "Paris SG",
    "Olympique Lyonnais":  "Lyon",
    "Olympique Marseille": "Marseille",
    # Italian — from I1
    "Internazionale":    "Inter",
    "AC Milan":          "Milan",
    "AS Roma":           "Roma",
    # Spanish — from SP1
    "Atlético Madrid":   "Ath Madrid",
    "Athletic Bilbao":   "Ath Bilbao",
    "Real Betis":        "Betis",
    # German — from D1
    "Bayer 04 Leverkusen": "Leverkusen",
    "Bayern München":    "Bayern Munich",
    # English — from E0/E1
    "Manchester City":   "Man City",
    "Manchester United": "Man United",
    "Newcastle United":  "Newcastle",
    "Tottenham Hotspur": "Tottenham",
}


#: Clubs from leagues we don't rate whose names contain a rated club's whole
#: name, so the token fallback would price them as that club. Never resolved:
#: their ties are skipped, which is the right outcome for a team we can't rate.
UEFA_UNRATED: frozenset[str] = frozenset({
    "Inter Club d'Escaldes",     # Andorra, not Inter (Serie A)
    "Inter Club d’Escaldes",
    "Lincoln Red Imps",          # Gibraltar, not Lincoln City (E1)
    "Lincoln Red Imps FC",
    "Red Star Belgrade",         # Serbia, not Red Star (French Ligue 2)
    "Crvena Zvezda",
    "FK Crvena Zvezda",
})


#: Words that describe what a club IS rather than which club it is. Dropping
#: them lets ESPN's "AFC Bournemouth" reach the registry's "Bournemouth".
#: Identity words are never listed here — removing "Sporting" from
#: "Sporting CP" would be how you end up predicting Sporting Kansas City.
_CLUB_WORDS = {
    "fc", "afc", "cf", "sc", "ac", "as", "ss", "ssc", "bsc", "vfl", "vfb",
    "tsg", "fsv", "sv", "sk", "if", "ik", "bk", "nk", "hnk", "fk", "cd",
    "ud", "rcd", "cp", "kv", "rc", "sd", "ca", "club", "de", "the",
    "kaa", "krc", "rsc", "spvgg", "tsv",
}

_TOKEN_INDEX: list[tuple[str, frozenset[str]]] | None = None


def _tokens(name: str) -> frozenset[str]:
    """Identity words in a club name, accent- and punctuation-insensitive."""
    flat = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    flat = re.sub(r"[^A-Za-z0-9 ]", " ", flat).lower()
    return frozenset(t for t in flat.split() if t and t not in _CLUB_WORDS)


def _token_index() -> list[tuple[str, frozenset[str]]]:
    global _TOKEN_INDEX
    if _TOKEN_INDEX is None:
        _TOKEN_INDEX = [(name, _tokens(name)) for name in _load_registry()]
    return _TOKEN_INDEX


def _resolve_by_tokens(team: str) -> str | None:
    """Match ESPN's fuller name to the registry's shorter one.

    A registry entry matches when all of its identity words appear in the
    ESPN name: "Dortmund" matches "Borussia Dortmund", "Celta" matches
    "Celta Vigo". Where several entries match, the most specific wins, and a
    genuine tie returns None.

    Refusing to guess is the whole point. This runs unsupervised against every
    European fixture, and a wrong match does not fail loudly — it publishes a
    confident prediction about the wrong football team.
    """
    espn = _tokens(team)
    if not espn:
        return None
    matches = [name for name, toks in _token_index() if toks and toks <= espn]
    if not matches:
        return None
    longest = max(len(_tokens(m)) for m in matches)
    best = [m for m in matches if len(_tokens(m)) == longest]
    return best[0] if len(best) == 1 else None


def resolve_team_name(team: str) -> str:
    """Return the canonical registry name for a team.

    Three passes, most trustworthy first: exact hit, hand-curated alias, then
    the token fallback. The fallback exists because the curated map needed a
    new entry for every European tie — it sat at 68 entries and still missed
    Dortmund, Leverkusen and Stuttgart, so half of a Champions League round
    silently produced no picks at all.
    """
    reg = _load_registry()
    if team in UEFA_UNRATED:
        return team
    if team in reg:
        return team
    aliased = UEFA_TEAM_ALIASES.get(team)
    if aliased and aliased in reg:
        return aliased
    return _resolve_by_tokens(team) or team


def get_team_elo(team: str) -> float | None:
    """Return the team's best known Elo, or None if unregistered."""
    reg = _load_registry()
    return reg.get(resolve_team_name(team))


# ---------------------------------------------------------------------------
# Cross-league strength calibration
# ---------------------------------------------------------------------------
# WHY THIS EXISTS
#
# harvest_league() runs add_elo() over one league at a time, and Elo is
# zero-sum inside a closed population: every point won is a point lost by an
# opponent in the same division. So every league's ratings centre on 1500 no
# matter how strong the league is. Measured 2026-09-08:
#
#     Portugal  top team 1904        England   top team 1815
#     Turkey    top team 1880        Spain     top team 1836
#
# Read literally that says Portugal's best side outranks England's by ~90 Elo.
# For domestic prediction it does not matter — every comparison is inside one
# league, where the baseline cancels. For a European tie it is the whole
# problem: the model priced Benfica to beat Milan 55/24 purely because Benfica
# dominates a weaker division.
#
# HOW THESE NUMBERS WERE DERIVED
#
# Not UEFA country coefficients. Those are the obvious reference and were the
# brief's suggestion, but the project holds no coefficient dataset, and
# transcribing published values from memory would put unverifiable constants at
# the centre of every European price. These are fitted instead from results the
# project already trusts, which has the added benefit of estimating exactly the
# quantity needed — an Elo offset — rather than a proxy that must itself be
# converted.
#
#   Source      1,729 completed UCL/UEL/UECL matches, ESPN scoreboard API,
#               seasons 2022-23 through 2025-26. 869 had both teams in the
#               registry before their season began.
#   Elo         Point-in-time: for a match in season S, team ratings come from
#               build_registry(as_of=f"{S}-08-01"), so no result from the
#               season under test informs its own prediction.
#   Fit         One offset per league, chosen to minimise multinomial log-loss
#               of this module's own probability model (Elo expectation +
#               HOME_ADVANTAGE + _DRAW_TABLE), L2-regularised, then centred so
#               the mean offset is zero. Only differences are identifiable.
#   Shrinkage   offset x n/(n+40), where n is that league's appearances in the
#               fit set. Championship sat at +152 on six matches; shrinkage
#               pulls it to +22. This was validated, not assumed — on held-out
#               data k=40 beat no shrinkage on log-loss (0.9449 vs 0.9491) and
#               accuracy (60.0% vs 59.5%).
#   Validation  Fitted on seasons <= 2024, evaluated on 2025+ (n=210, never
#               seen by the fit): log-loss 1.0206 -> 0.9491, Brier
#               0.6163 -> 0.5589, accuracy 47.1% -> 59.5%. Improved in all
#               three competitions individually.
#
# The table below is refitted on all four seasons, which is correct for
# predicting future matches and is NOT what the held-out numbers above were
# measured on. Production calibration and backtest calibration are deliberately
# separate; see scripts/fit_league_offsets.py.
#
# MAINTENANCE
# Refit once a season, after the European group stage completes. League
# strength drifts, and a table fitted on 2022-26 will not describe 2030.
# A league absent from this table has no measured strength, and
# calibrated_team_elo() returns None for it rather than assuming neutral —
# an unmeasured league is unknown, not average.
UEFA_LEAGUE_STRENGTH_OFFSETS: dict[str, float] = {
    "E0":   201,   # England, Premier League      n=228
    "D1":   153,   # Germany, Bundesliga          n=163
    "SP1":  122,   # Spain, La Liga               n=178
    "I1":   112,   # Italy, Serie A               n=232
    "F1":    88,   # France, Ligue 1              n=160
    "D2":    66,   # Germany, 2. Bundesliga       n=21
    "SP2":   46,   # Spain, Segunda               n=20
    "E1":    22,   # England, Championship        n=6
    "B1":    20,   # Belgium, Pro League          n=100
    "F2":    13,   # France, Ligue 2              n=8
    "SWZ":   -8,   # Switzerland                  n=48
    "T1":   -11,   # Turkey, Super Lig            n=58
    "SC1":  -14,   # Scotland, Championship       n=4
    "POL":  -26,   # Poland, Ekstraklasa          n=48
    "P1":   -32,   # Portugal, Primeira Liga      n=101
    "DNK":  -34,   # Denmark, Superliga           n=23
    "SC0":  -93,   # Scotland, Premiership        n=43
    "NOR":  -54,   # Norway, Eliteserien          n=58
    "N1":   -64,   # Netherlands, Eredivisie      n=124
    "ROU":  -93,   # Romania, Liga I              n=23
    "SWE":  -95,   # Sweden, Allsvenskan          n=29
    "AUT": -132,   # Austria, Bundesliga          n=63
}

_RAW_REGISTRY: dict[str, dict[str, float]] | None = None


def _load_league_registry() -> dict[str, dict[str, float]]:
    """{team: {league: elo}} — the registry before leagues are flattened away."""
    global _RAW_REGISTRY
    if _RAW_REGISTRY is None:
        try:
            _RAW_REGISTRY = json.loads(PRIORS_PATH.read_text()) if PRIORS_PATH.exists() else {}
        except (json.JSONDecodeError, OSError):
            _RAW_REGISTRY = {}
    return _RAW_REGISTRY


def calibrated_team_elo(team: str) -> tuple[float, str] | None:
    """Return (comparable Elo, league) for a team, or None if it cannot be
    stated with confidence.

    calibrated = domestic_elo + UEFA_LEAGUE_STRENGTH_OFFSETS[league]

    Returns None when the team is unregistered, when its name is ambiguous, or
    when its league carries no measured offset. That last case is the one worth
    stating plainly: treating an unmeasured league as neutral would silently
    price a Cypriot side as the equal of a Bundesliga side, which is exactly
    the failure this module exists to remove. No offset means no prediction.
    """
    entries = _load_league_registry().get(resolve_team_name(team))
    if not entries:
        return None
    rated = [(elo + UEFA_LEAGUE_STRENGTH_OFFSETS[lg], lg)
             for lg, elo in entries.items()
             if lg in UEFA_LEAGUE_STRENGTH_OFFSETS]
    if not rated:
        return None
    # A team in two leagues is judged on its strongest CALIBRATED rating.
    # Comparing raw Elo across leagues is the bug this whole section fixes, so
    # the tie-break must not reintroduce it.
    return max(rated)


# ---------------------------------------------------------------------------
# Elo → prediction
# ---------------------------------------------------------------------------
HOME_ADVANTAGE = 65.0
# Empirical draw probability at each |Elo diff| bucket, calibrated from
# our full model's outputs on ~40k historical matches. Draws are more likely
# in tight matches, rare in mismatches.
_DRAW_TABLE = [
    (0,   0.29),   # Elo diff 0-50 → 29% draws
    (50,  0.27),
    (100, 0.24),
    (150, 0.21),
    (200, 0.17),
    (300, 0.13),
    (500, 0.08),
    (999, 0.05),
]


def _draw_prob(abs_elo_diff: float) -> float:
    for boundary, prob in _DRAW_TABLE:
        if abs_elo_diff <= boundary:
            return prob
    return _DRAW_TABLE[-1][1]


def predict_cross_league(home: str, away: str,
                          home_advantage: float = HOME_ADVANTAGE) -> dict | None:
    """Elo-only prediction. Returns None if either team is unregistered.

    Output shape mirrors `predict.predict_match` enough that downstream
    consumers (multi_market_picks._extract_markets) can process it, but with
    Poisson-derived markets omitted (no BTTS/Over-Under/CS).
    """
    # Calibrated, not raw. Raw domestic Elo is not comparable between leagues
    # (see UEFA_LEAGUE_STRENGTH_OFFSETS), and this function only ever gets
    # asked about teams from different ones. Returns None when either side is
    # unregistered, ambiguous, or plays in a league with no measured strength.
    ch = calibrated_team_elo(home)
    ca = calibrated_team_elo(away)
    if ch is None or ca is None:
        return None
    rh, _lh = ch
    ra, _la = ca

    # Standard Elo win expectation with home advantage.
    exp_h = 1.0 / (1.0 + 10 ** ((ra - rh - home_advantage) / 400))
    # exp_h is P(home doesn't lose). Split remaining probability into draw+away
    # using the empirical draw curve.
    p_draw = _draw_prob(abs(rh - ra + home_advantage))
    # Rescale exp_h and (1 - exp_h) proportionally to leave room for the draw.
    p_home = exp_h * (1 - p_draw)
    p_away = (1 - exp_h) * (1 - p_draw)

    # Rough scoreline guess from Elo diff — used for the display "expected
    # score" chip. Not calibrated Poisson, just a heuristic.
    diff = rh - ra + home_advantage
    if diff >= 200:   score = (2, 0)
    elif diff >= 50:  score = (2, 1)
    elif diff >= -50: score = (1, 1)
    elif diff >= -200: score = (1, 2)
    else:             score = (0, 2)

    return {
        "p_home": float(p_home),
        "p_draw": float(p_draw),
        "p_away": float(p_away),
        "lambda_home": 1.4 if diff >= 0 else 1.0,
        "lambda_away": 1.4 if diff < 0 else 1.0,
        "most_likely_score": {"h": score[0], "a": score[1]},
        "top_scores": [{"h": score[0], "a": score[1], "p": 0.15}],
        # Poisson-derived markets — set to 0.0 so _extract_markets' MIN_PROB
        # filter drops them cleanly. Without full attack/defence lambdas we
        # can only produce trustworthy 1X2 + Double Chance from raw Elo.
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
# UEFA qualifier competitions
# ---------------------------------------------------------------------------
# ESPN calls these "leagues" in their URL scheme but they're really rolling
# knockout tournaments. Codes chosen to avoid collision with our real
# domestic league codes.
UEFA_COMPS: dict[str, dict] = {
    # UCLQ and UELQ (the qualifying rounds) were removed on 2026-09-11.
    # They run for a few weeks each summer and sit dormant the rest of the
    # season, so out of window they cluttered the predictor's league list with
    # competitions that had no fixtures. Nothing was ever committed under
    # either code. Their ESPN paths are deliberately kept in
    # club/fetch_fixtures.py so any pick that ever was published under them
    # remains gradable — a competition can stop being offered without its
    # history becoming unreadable.
    "UECL": {
        "name":  "UEFA Europa Conference League",
        "flag":  "🥈",
        "espn":  "uefa.europa.conf",
    },
    # Enabled 2026-09-08, once cross-league Elo became comparable. Held back
    # while raw domestic Elo was still being compared across borders: the
    # league phases are the most scrutinised football of the season and the
    # uncalibrated model priced Benfica over Milan on nothing but Portuguese
    # league dominance.
    "UCL": {
        "name":  "UEFA Champions League",
        "flag":  "🏆",
        "espn":  "uefa.champions",
    },
    "UEL": {
        "name":  "UEFA Europa League",
        "flag":  "🥇",
        "espn":  "uefa.europa",
    },
}

#: Nothing is waiting on calibration any more. Kept as the documented place to
#: stage a competition that is fetchable but not yet trustworthy — the pool
#: iterates UEFA_COMPS, so anything parked here cannot reach production.
UEFA_COMPS_PENDING_CALIBRATION: dict[str, dict] = {}

#: ESPN's scoreboard, queried ONE CALENDAR MONTH at a time (dates=YYYYMM).
#:
#: This used to request a range, dates=YYYYMMDD-YYYYMMDD. ESPN now answers
#: HTTP 400 to any ranged query on this endpoint, and the caller turned that
#: into an empty list, so every UEFA competition silently reported "no
#: fixtures" — 124 upcoming ties across the Champions League, Europa League
#: and Conference League, including matches kicking off the same evening.
#:
#: Verified against the live API: dates=20260916-20261016 -> 400,
#: dates=20260916 -> 200 with 0 events, no dates -> 200 with only the current
#: matchday, dates=202609 -> 200 with all 18 of that month's fixtures. The
#: month form is the only one that covers a future window in one call.
ESPN_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/soccer/{slug}/scoreboard?dates={month}"


#: How far ahead UEFA fixtures are looked for, everywhere.
#:
#: This was a bare default of 14 on fetch_uefa_qualifier_fixtures() while
#: api/main.py passed its own 90, so the two disagreed: /leagues advertised
#: European competitions as having fixtures while the picks pool, which took
#: the default, found none and printed "0 fixtures with both teams known".
#:
#: 14 days cannot work for UEFA regardless. Matchdays are two to three weeks
#: apart, and during an international break the next tie is further out still
#: — on 2026-09-22 the next UCL tie was 21 days away, so every European pick
#: silently disappeared from the product for the duration of the break.
UEFA_FIXTURE_HORIZON_DAYS = 90


#: The Odds API sport keys for the European competitions (its /events list,
#: fixtures and kick-off times only, costs no request credits).
ODDS_API_UEFA_SPORTS: dict[str, str] = {
    "UCL":  "soccer_uefa_champs_league",
    "UEL":  "soccer_uefa_europa_league",
    "UECL": "soccer_uefa_europa_conference_league",
}
ODDS_API_EVENTS_URL = "https://api.the-odds-api.com/v4/sports/{sport}/events"

#: Fetched events per (competition, months), with the time they were fetched.
#: /leagues, /teams, /fixtures and the picks pool each ask for every European
#: competition, and each ask used to cost a dozen ESPN calls. From 2 Dec 2026
#: ESPN answered Railway with 403 on every one, and the rate from one IP is a
#: plausible cause, so results are held briefly. A failed fetch is held for
#: less time than a good one, so a recovered source is picked up quickly.
_UEFA_EVENTS_CACHE: dict[tuple, tuple[float, list[dict]]] = {}
UEFA_CACHE_TTL_S = 15 * 60
UEFA_CACHE_FAIL_TTL_S = 5 * 60


def _espn_uefa_events(comp: dict, months: list[str]) -> tuple[list[dict], bool]:
    """ESPN scoreboard events as {id, date, home, away}, and whether at least
    one month was fetched (False means ESPN failed outright)."""
    events: list[dict] = []
    any_ok = False
    for month in months:
        url = ESPN_SCOREBOARD.format(slug=comp["espn"], month=month)
        try:
            r = requests.get(url, timeout=15)
            r.raise_for_status()
            raw = (r.json() or {}).get("events") or []
            any_ok = True
        except Exception as e:
            # Logged, not swallowed. Returning [] silently is what let a 400
            # read as "there is no European football on" for weeks.
            print(f"! [cross_league] {comp['espn']} {month}: fixture fetch failed ({e})")
            continue
        for ev in raw:
            comps = ev.get("competitions") or []
            if not comps:
                continue
            home = away = None
            for c in comps[0].get("competitors") or []:
                name = ((c.get("team") or {}).get("displayName")) or ""
                if c.get("homeAway") == "home":
                    home = name
                elif c.get("homeAway") == "away":
                    away = name
            events.append({"id": ev.get("id"), "date": ev.get("date"),
                           "home": home, "away": away})
    return events, any_ok


def _odds_api_uefa_events(code: str, *, api_key: str | None = None,
                          get=None) -> list[dict] | None:
    """The Odds API's upcoming events for a European competition as
    {id, date, home, away}; None when there is no key or the call fails."""
    import os
    sport = ODDS_API_UEFA_SPORTS.get(code)
    key = api_key if api_key is not None else os.environ.get("ODDS_API_KEY", "").strip()
    if not sport or not key:
        return None
    get = get or requests.get
    try:
        r = get(ODDS_API_EVENTS_URL.format(sport=sport),
                params={"apiKey": key, "dateFormat": "iso"}, timeout=20)
        r.raise_for_status()
        raw = r.json()
    except Exception as e:
        # The URL carries the key, so log the type only.
        print(f"! [cross_league] {code} (odds-api): fixture fetch failed ({type(e).__name__})")
        return None
    if not isinstance(raw, list):
        return None
    return [{"id": f"oa:{ev.get('id')}", "date": ev.get("commence_time"),
             "home": ev.get("home_team"), "away": ev.get("away_team")}
            for ev in raw if isinstance(ev, dict)]


def _uefa_events(code: str, comp: dict, months: list[str]) -> list[dict]:
    """ESPN first; The Odds API when every ESPN call fails. Cached briefly."""
    import time
    key = (code, tuple(months))
    hit = _UEFA_EVENTS_CACHE.get(key)
    if hit is not None:
        fetched_at, events = hit
        ttl = UEFA_CACHE_TTL_S if events else UEFA_CACHE_FAIL_TTL_S
        if time.time() - fetched_at < ttl:
            return events
    events, espn_ok = _espn_uefa_events(comp, months)
    if not espn_ok:
        fallback = _odds_api_uefa_events(code)
        if fallback is not None:
            print(f"[cross_league] {code}: ESPN unavailable, {len(fallback)} events from The Odds API")
            events = fallback
    _UEFA_EVENTS_CACHE[key] = (time.time(), events)
    return events


def fetch_uefa_qualifier_fixtures(
    code: str, days_ahead: int = UEFA_FIXTURE_HORIZON_DAYS
) -> list[dict]:
    """Pull upcoming fixtures for a UEFA competition (ESPN, or The Odds API
    when ESPN is unreachable), filter to matches where BOTH teams have known Elo, return simple dicts
    ready to feed into a prediction loop."""
    import pandas as pd

    comp = UEFA_COMPS.get(code)
    if not comp:
        return []
    now = pd.Timestamp.utcnow()
    today = now.normalize()
    end = today + pd.Timedelta(days=days_ahead)

    # Every calendar month the window touches, since ESPN answers per month.
    months: list[str] = []
    cursor = today.replace(day=1)
    while cursor <= end:
        months.append(cursor.strftime("%Y%m"))
        cursor = (cursor + pd.Timedelta(days=32)).replace(day=1)

    events = _uefa_events(code, comp, months)
    out: list[dict] = []
    seen_ids: set = set()
    for ev in events:
        # Month queries overlap at the edges and return past fixtures too.
        ev_id = ev.get("id")
        if ev_id is not None:
            if ev_id in seen_ids:
                continue
            seen_ids.add(ev_id)
        kickoff = pd.to_datetime(ev.get("date"), errors="coerce", utc=True)
        if pd.isna(kickoff) or kickoff < now or kickoff > end:
            continue
        home_name, away_name = ev.get("home"), ev.get("away")
        if not (home_name and away_name):
            continue
        # Both teams must be in the Elo registry — otherwise skip cleanly.
        if (calibrated_team_elo(home_name) is None
                or calibrated_team_elo(away_name) is None):
            continue
        # Resolve to canonical registry names so downstream predict + display
        # match what's in `elo_latest` (avoids KeyError deep in the pipeline).
        out.append({
            "code":  code,
            "name":  comp["name"],
            "flag":  comp["flag"],
            # Full kickoff timestamp, not just the calendar date: the
            # date-only value made every UEFA tie look like a 00:00 kickoff,
            # which the kicked-off filters treat as lasting all day.
            "date":  kickoff,
            "home":  resolve_team_name(home_name),
            "away":  resolve_team_name(away_name),
            "home_display": home_name,   # the feed's own name, for display
            "away_display": away_name,
        })
    return out
