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
    "Royale Union SG":      "St. Gilloise",
    # Turkish — from T1 (Fenerbahce/Besiktas already match)
    "Galatasaray":       "Galatasaray",
    # Portuguese — from P1 (Benfica already matches)
    "Sporting Lisbon":   "Sp Lisbon",
    "SC Braga":          "Braga",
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
    rh = get_team_elo(home)
    ra = get_team_elo(away)
    if rh is None or ra is None:
        return None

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
    "UCLQ": {
        "name":  "UEFA Champions League Qualifying",
        "flag":  "🏆",
        "espn":  "uefa.champions_qual",
    },
    "UELQ": {
        "name":  "UEFA Europa League Qualifying",
        "flag":  "🥇",
        "espn":  "uefa.europa_qual",
    },
    "UECL": {
        "name":  "UEFA Europa Conference League",
        "flag":  "🥈",
        "espn":  "uefa.europa.conf",
    },
}

#: Ready to publish, deliberately NOT published yet.
#:
#: rank_diverse_pool() iterates UEFA_COMPS directly, so moving either entry up
#: into that dict is all it takes to go live. They are held here because
#: cross-league Elo is not yet comparable across leagues.
#:
#: harvest_league() runs add_elo() per league in isolation, and Elo is
#: zero-sum inside a closed league, so EVERY league centres on exactly 1500.
#: The consequence, measured 2026-09-08:
#:
#:     Portugal  top team 1904        England   top team 1815
#:     Turkey    top team 1880        Spain     top team 1836
#:
#: The model therefore rates Portugal's best side ~90 Elo above England's,
#: and predicts Benfica to beat Milan 55/24 on that basis. Every cross-league
#: tie is biased toward whoever dominates the weaker division.
#:
#: The qualifiers above already carry this bias, but they are obscure ties in
#: small volumes. A Champions League league phase is the most scrutinised
#: football on the calendar, and publishing confidently wrong prices on it
#: would cost more credibility than the extra picks are worth.
#:
#: Unblock by giving each league a strength offset — UEFA country
#: coefficients are the obvious public source — then move these across.
UEFA_COMPS_PENDING_CALIBRATION: dict[str, dict] = {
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

ESPN_SCOREBOARD = "http://site.api.espn.com/apis/site/v2/sports/soccer/{slug}/scoreboard?dates={date_range}"


def fetch_uefa_qualifier_fixtures(code: str, days_ahead: int = 14) -> list[dict]:
    """Pull upcoming fixtures for a UEFA qualifier competition from ESPN,
    filter to matches where BOTH teams have known Elo, return simple dicts
    ready to feed into a prediction loop."""
    import pandas as pd

    comp = UEFA_COMPS.get(code)
    if not comp:
        return []
    today = pd.Timestamp.utcnow().normalize()
    end = today + pd.Timedelta(days=days_ahead)
    date_range = f"{today.strftime('%Y%m%d')}-{end.strftime('%Y%m%d')}"
    url = ESPN_SCOREBOARD.format(slug=comp["espn"], date_range=date_range)
    try:
        r = requests.get(url, timeout=15)
        r.raise_for_status()
        payload = r.json() or {}
    except Exception:
        return []

    events = payload.get("events") or []
    out: list[dict] = []
    for ev in events:
        date_iso = (ev.get("date") or "")[:10]
        comps = ev.get("competitions") or []
        if not comps:
            continue
        competitors = comps[0].get("competitors") or []
        home_name = away_name = None
        for c in competitors:
            name = ((c.get("team") or {}).get("displayName")) or ""
            if c.get("homeAway") == "home":
                home_name = name
            elif c.get("homeAway") == "away":
                away_name = name
        if not (home_name and away_name and date_iso):
            continue
        # Both teams must be in the Elo registry — otherwise skip cleanly.
        if get_team_elo(home_name) is None or get_team_elo(away_name) is None:
            continue
        # Resolve to canonical registry names so downstream predict + display
        # match what's in `elo_latest` (avoids KeyError deep in the pipeline).
        out.append({
            "code":  code,
            "name":  comp["name"],
            "flag":  comp["flag"],
            "date":  pd.to_datetime(date_iso, errors="coerce"),
            "home":  resolve_team_name(home_name),
            "away":  resolve_team_name(away_name),
            "home_display": home_name,   # original ESPN name for user-facing display
            "away_display": away_name,
        })
    return out
