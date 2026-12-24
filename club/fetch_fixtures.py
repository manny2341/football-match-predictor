"""
Try to fetch real upcoming-season fixtures from football-data.co.uk.

The site publishes future fixtures at:
    https://www.football-data.co.uk/fixtures.csv

That file bundles ALL leagues (E0, SP1, D1, I1, F1, ...) into one CSV,
identified by the `Div` column. We split it out per league and write to
club/data/{CODE}/fixtures.csv.

Also merges with completed matches from the current season (the {CODE}_2627.csv
if it exists) so already-played games contribute to the starting table.

Run once ahead of a season, and again mid-season to refresh played results.
"""
from __future__ import annotations

import argparse
import re
import unicodedata
from pathlib import Path

import pandas as pd
import requests

from club.leagues import all_codes, league_data_dir, league_info
from club.odds_api_scores import ODDS_API_SCORE_SPORTS, get_events, replaces_espn

ROOT = Path(__file__).resolve().parent
FIXTURES_URL = "https://www.football-data.co.uk/fixtures.csv"

# ESPN unofficial scoreboard API. Free, no key required, well-maintained.
# Used for leagues that football-data.co.uk's bundle doesn't cover (MLS).
# Path segment maps to competition: "usa.1" = MLS, "mex.1" = Liga MX, etc.
# LICENSING — known and accepted risk, reviewed 2026-07-29.
#
# This is ESPN's undocumented internal scoreboard endpoint. It supplies fixtures
# for 25 of our 34 leagues, and there is no agreement covering commercial use.
#
# Why it stays, for now:
#   · What we take is factual — kick-off times and team names. Facts are not
#     copyrightable in the UK, US or Nigeria, so the exposure is a possible
#     breach of ESPN's Terms of Use, not IP infringement. That is a
#     cease-and-desist risk, not a damages one. This is materially different
#     from the club crests we removed, which were copyrighted images AND
#     registered trademarks.
#   · No FREE licensed alternative covers the leagues we actually publish from.
#     football-data.org's free tier is ~12 top competitions; of our in-season
#     summer leagues it carries Brasileirao only — ARG, MEX, MLS, NOR, SWE, JPN,
#     RUS, AUT, DNK, ROU, POL and SWZ are all paid-tier or absent.
#
# Exit path when this is revisited:
#   1. Email daniel@football-data.org — one-person project, invites custom
#      packages. Ask (a) does a paid plan permit commercial use in a paid
#      subscription product, (b) price for the 12 leagues listed above.
#   2. Price API-Football (api-football.com) — likely covers all 34, terms are
#      documented, but the pricing page blocks automated fetching.
# Replace fetch_espn_fixtures() and cross_league.py's ESPN_SCOREBOARD together;
# they use the same endpoint.
#: Queried ONE CALENDAR MONTH at a time (dates=YYYYMM).
#:
#: This used to request dates=YYYYMMDD-YYYYMMDD. ESPN answers HTTP 400 to any
#: ranged query on this endpoint, and the caller turned that into "no events",
#: so whole leagues silently reported an empty fixture list — B1, RUS, AUT,
#: DNK and SWZ were 400ing on every refresh while the run still printed
#: success. The month form is the only one that covers a future window.
#:
#: Month queries are NOT bounded by the caller's window: they return the whole
#: month, including fixtures already played, and consecutive months overlap at
#: the edges. The event loop below therefore dedupes on event id and filters
#: each kickoff to [now, end] — the ranged query used to do both server-side.
ESPN_SCOREBOARD_URL = (
    "https://site.api.espn.com/apis/site/v2/sports/soccer/{path}/scoreboard?dates={month}"
)
ESPN_LEAGUE_PATHS = {
    # UEFA competitions. Grading reads this map too, so a European pick that
    # is committed but whose code is missing here can never be settled — it
    # would sit at correct IS NULL for ever, exactly like the 137 ungraded
    # rows this pipeline already had to dig out once.
    "UCL":  "uefa.champions",
    "UEL":  "uefa.europa",
    "UECL": "uefa.europa.conf",
    "UCLQ": "uefa.champions_qual",
    "UELQ": "uefa.europa_qual",

    "MLS": "usa.1",
    "BRA": "bra.1",         # Brasileirão Série A
    "MEX": "mex.1",         # Liga MX
    "ARG": "arg.1",         # Argentine Primera División
    "JPN": "jpn.1",         # J1 League
    "SWE": "swe.1",         # Allsvenskan
    "NOR": "nor.1",         # Eliteserien
    # Veikkausliiga. Slug resolves but ESPN has NEVER returned an event for
    # it — re-verified 2026-09-22 across 202607..202611, all HTTP 200 with 0
    # events. fetch_new_league_fixtures() is this league's real source; the
    # entry stays so grading can still resolve the code.
    "FIN": "fin.1",
    # European top-5 — added because football-data.co.uk's fixtures bundle
    # doesn't publish next-season fixtures until a week before kickoff.
    # ESPN carries the pre-season schedules earlier, so users can see
    # August-onwards fixtures for E0/D1/SP1/I1/F1 as soon as they're drawn.
    "E0":  "eng.1",         # English Premier League
    "D1":  "ger.1",         # German Bundesliga
    "SP1": "esp.1",         # Spanish La Liga
    "I1":  "ita.1",         # Italian Serie A
    "F1":  "fra.1",         # French Ligue 1
    # Second- and third-tier European leagues — ESPN covers them all.
    "E1":  "eng.2",         # EFL Championship
    "E2":  "eng.3",         # EFL League One
    "E3":  "eng.4",         # EFL League Two
    "EC":  "eng.5",         # National League
    "D2":  "ger.2",         # 2. Bundesliga
    "SP2": "esp.2",         # Segunda División
    "I2":  "ita.2",         # Serie B
    "F2":  "fra.2",         # Ligue 2
    "SC1": "sco.2",         # Scottish Championship (ESPN has some coverage)
    # Top flights that were in LEAGUES (so selectable in the UI) but had no
    # fixture route at all, and therefore ALWAYS rendered "no scheduled
    # fixtures" no matter the time of year. All verified live before adding.
    "N1":  "ned.1",         # Eredivisie             (90 events in next 90d)
    "P1":  "por.1",         # Primeira Liga          (81)
    "T1":  "tur.1",         # Turkish Süper Lig      (81)
    "SC0": "sco.1",         # Scottish Premiership   (60)
    "B1":  "bel.1",         # Belgian Pro League     (81) — previously stuck on
                            # a single 31/05/2026 row from the old season.
    # SC2 / SC3 removed — ESPN's sco.3 / sco.4 endpoints return no events
    # for the pre-season window. Fall back to football-data.co.uk's per-season
    # CSV via FD_ONLY_LEAGUES so those tiers auto-populate the moment the
    # 26-27 file is published (usually the first week of August).
    #
    # "new leagues" (single-file source) that had NO fixture route at all:
    # fetch_all_fixtures() skips them in the football-data bundle loop, and
    # they had no ESPN path, so they could never produce a fixtures.csv and
    # were silently absent from every pick and accumulator. Verified against
    # the live ESPN scoreboard before adding.
    "RUS": "rus.1",         # Russian Premier League  (32 fixtures in next 30d)
    "AUT": "aut.1",         # Austrian Bundesliga     (24)
    "DNK": "den.1",         # Danish Superliga        (22)
    # Swiss Super League. Same dead-slug story as FIN, re-verified 2026-09-22:
    # 202607..202611 all HTTP 200 with 0 events. Served by the new-league
    # bundle instead.
    "SWZ": "sui.1",
                            # right now; populates when ESPN publishes.
    # NOT added, and they need a different source:
    #   POL — ESPN has no Ekstraklasa endpoint (pol.1 / pol.ekstraklasa / pol.2
    #         all return HTTP 400).
    #   ROU — ESPN knows the league ('Romanian Liga 1') but publishes no
    #         fixtures even on a 60-day window, despite ROU being in season.
    # football-data's single-file CSVs carry played matches only, so they can't
    # fill the gap either.
}

# ESPN uses full official team names ("Inter Miami CF", "Chicago Fire FC")
# but our model uses shorter historical names ("Inter Miami", "Chicago Fire")
# because the training data came from football-data.co.uk's older schema.
# Map ESPN → model. Missing team = skip that fixture (better than crashing).
# Tokens that carry no identity and may be dropped when matching an official
# ESPN name to football-data's short form ("Blackburn Rovers" -> "Blackburn").
# Deliberately narrow: only generic club-type words. A word that distinguishes
# two real clubs must never appear here — dropping "Rivadavia" would collapse
# Independiente Rivadavia onto Independiente, two different clubs.
_DROPPABLE = {
    "rovers", "wanderers", "town", "city", "united", "county", "athletic",
    "albion", "alexandra", "stanley", "harriers", "moors", "argyle",
    "thistle", "north", "end", "hotspur", "borough", "rangers",
}
# Corporate/legal-form prefixes that appear on one side only.
_NOISE_TOKENS = {
    "fc", "afc", "sc", "cf", "ac", "as", "sv", "vfb", "vfl", "tsg", "ssc",
    "us", "ud", "cd", "rc", "sd", "club", "de", "cp", "sk", "if", "bk",
    "fk", "sfk", "ksv", "kfc", "kaa", "kvc", "kv", "sv",
}


def _norm_name(s: str) -> str:
    """Casefold, strip accents and punctuation. 'Málaga' -> 'malaga'."""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", s.lower())).strip()


def _name_tokens(s: str) -> list[str]:
    return [t for t in _norm_name(s).split() if t not in _NOISE_TOKENS]


def resolve_team_name(espn_name: str, known: set[str], aliases: dict) -> str | None:
    """Map an ESPN display name onto the model's team vocabulary.

    Exists because the explicit alias map could never keep up: every promotion,
    relegation and rebrand silently dropped fixtures, and a dropped fixture is
    invisible — the league just looks like it has no matches. Falling back to a
    structural match means new clubs work without a code change.

    Returns None when there is no confident match. None is a real answer here:
    guessing wrong attaches a prediction to the wrong club.
    """
    if espn_name in aliases:
        return aliases[espn_name]
    if espn_name in known:
        return espn_name
    by_norm: dict[str, list[str]] = {}
    for k in known:
        by_norm.setdefault(_norm_name(k), []).append(k)
    exact = by_norm.get(_norm_name(espn_name), [])
    if len(exact) == 1:
        return exact[0]
    et = _name_tokens(espn_name)
    if not et:
        return None
    cands = []
    for k in known:
        kt = _name_tokens(k)
        if not kt:
            continue
        if kt == et[:len(kt)] and set(et[len(kt):]) <= _DROPPABLE:
            cands.append(k)
        elif et == kt[:len(et)] and set(kt[len(et):]) <= _DROPPABLE:
            cands.append(k)
    return cands[0] if len(cands) == 1 else None


ESPN_TEAM_ALIASES: dict[str, dict[str, str]] = {
    "MLS": {
        "Atlanta United FC":     "Atlanta Utd",
        "CF Montréal":           "CF Montreal",
        "Charlotte FC":          "Charlotte",
        "Chicago Fire FC":       "Chicago Fire",
        "D.C. United":           "DC United",
        "Houston Dynamo FC":     "Houston Dynamo",
        "Inter Miami CF":        "Inter Miami",
        "LAFC":                  "Los Angeles FC",
        "LA Galaxy":             "Los Angeles Galaxy",
        "Minnesota United FC":   "Minnesota United",
        "New York City FC":      "New York City",
        "Red Bull New York":     "New York Red Bulls",
        "Orlando City SC":       "Orlando City",
        "Seattle Sounders FC":   "Seattle Sounders",
        "St. Louis CITY SC":     "St. Louis City",
    },
    "BRA": {
        "Atlético-MG":           "Atletico-MG",
        "Botafogo":              "Botafogo RJ",
        "Chapecoense":           "Chapecoense-SC",
        "Flamengo":              "Flamengo RJ",
        "Grêmio":                "Gremio",
        "Red Bull Bragantino":   "Bragantino",
        "São Paulo":             "Sao Paulo",
        "Vasco da Gama":         "Vasco",
        "Vitória":               "Vitoria",
    },
    "MEX": {
        "América":               "Club America",
        "Atlético de San Luis":  "Atl. San Luis",
        "FC Juarez":             "Juarez",
        "Guadalajara":           "Guadalajara Chivas",
        "León":                  "Club Leon",
        "Pumas UNAM":            "UNAM Pumas",
        "Querétaro":             "Queretaro",
        "Santos":                "Santos Laguna",
        "Tijuana":               "Club Tijuana",
    },
    "ARG": {
        "Argentinos Juniors":                        "Argentinos Jrs",
        "Atlético Tucumán":                          "Atl. Tucuman",
        "Belgrano (Córdoba)":                        "Belgrano",
        "Central Córdoba (Santiago del Estero)":     "Central Cordoba",
        "Deportivo Riestra":                         "Dep. Riestra",
        "Estudiantes de La Plata":                   "Estudiantes L.P.",
        "Estudiantes de Río Cuarto":                 "Estudiantes Rio Cuarto",
        "Gimnasia (Mendoza)":                        "Gimnasia Mendoza",
        "Gimnasia La Plata":                         "Gimnasia L.P.",
        "Huracán":                                   "Huracan",
        # A distinct club from Independiente (of Avellaneda): never shorten it
        # to that. Our data has carried it as "Ind. Rivadavia" since its
        # promotion, so it is priceable under its own name.
        "Independiente Rivadavia":                   "Ind. Rivadavia",
        "Instituto (Córdoba)":                       "Instituto",
        "Lanús":                                     "Lanus",
        "Newell's Old Boys":                         "Newells Old Boys",
        "Sarmiento (Junín)":                         "Sarmiento Junin",
        "Talleres (Córdoba)":                        "Talleres Cordoba",
        "Unión (Santa Fe)":                          "Union de Santa Fe",
        "Vélez Sarsfield":                           "Velez Sarsfield",
    },
    "JPN": {
        "Fagiano Okayama":       "Okayama",
        "Kyoto Sanga":           "Kyoto",
        "Machida Zelvia":        "Machida",
        "Urawa Red Diamonds":    "Urawa Reds",
        # Not aliased (no historical data in our snapshot):
        # "JEF United Ichihara-Chiba", "Mito Hollyhock", "Tokyo Verdy 1969"
    },
    "SWE": {
        "BK Häcken":             "Hacken",
        "Degerfors IF":          "Degerfors",
        "Djurgården":            "Djurgarden",
        "Halmstads BK":          "Halmstad",
        "Hammarby IF":           "Hammarby",
        "IF Brommapojkarna":     "Brommapojkarna",
        "IF Elfsborg":           "Elfsborg",
        "IFK Göteborg":          "Goteborg",
        "IK Sirius":             "Sirius",
        "Kalmar FF":             "Kalmar",
        "Malmö FF":              "Malmo FF",
        "Mjällby AIF":           "Mjallby",
        "Västerås SK":           "Vasteras SK",
        "Örgryte IS":            "Orgryte",
    },
    "NOR": {
        "Hamarkameratene":       "HamKam",
        "IK Start":              "Start",
        "Kristiansund BK":       "Kristiansund",
        "SK Brann":              "Brann",
        "Sarpsborg FK":          "Sarpsborg 08",
        "Viking FK":             "Viking",
        "Vålerenga":             "Valerenga",
    },
    # ---- Euro top-5 ----
    # football-data.co.uk uses shorter names; ESPN uses full official names.
    # Unmapped teams (e.g. newly promoted with no history in our parquet) fall
    # through unchanged and will be silently skipped by the predictor if we
    # have no features for them — better than crashing the fixture load.
    # Names the structural resolver cannot reach, because football-data's short
    # form is not a prefix of the official name ("QPR", "Wolves", "Hearts").
    "E1": {
        "Queens Park Rangers":   "QPR",
        "West Bromwich Albion":  "West Brom",
        "West Ham United":       "West Ham",
        "Wolverhampton Wanderers": "Wolves",
    },
    "E2": {
        "Peterborough United":   "Peterboro",
        "Sheffield Wednesday":   "Sheffield Weds",
    },
    "E3": {
        "Bristol Rovers":        "Bristol Rvs",
    },
    "EC": {
        "Boston United":         "Boston Utd",
    },
    "SC0": {
        "Heart of Midlothian":   "Hearts",
    },
    "SC1": {
        "Greenock Morton":            "Morton",
        "Inverness Caledonian Thistle": "Inverness C",
        "Queen's Park":               "Queens Park",
        "Raith Rovers":               "Raith Rvs",
    },
    "N1": {
        "ADO Den Haag":          "Den Haag",
        "Ajax Amsterdam":        "Ajax",
        "Feyenoord Rotterdam":   "Feyenoord",
        "Fortuna Sittard":       "For Sittard",
        "NEC Nijmegen":          "Nijmegen",
        "PEC Zwolle":            "Zwolle",
    },
    "P1": {
        "Braga":                 "Sp Braga",
        "C.D. Nacional":         "Nacional",
        "Sporting CP":           "Sp Lisbon",
        "Vitória de Guimaraes":  "Guimaraes",
    },
    "T1": {
        # Başakşehir's football-data name is still the old
        # İstanbul Büyükşehir Belediyespor spelling.
        "Istanbul Basaksehir":   "Buyuksehyr",
        "Caykur Rizespor":       "Rizespor",
        "Goztepe":               "Goztep",
        "Amed SFK":              "Amedspor",
    },
    "B1": {
        "KAA Gent":              "Gent",
        "KV Kortrijk":           "Kortrijk",
        "KV Mechelen":           "Mechelen",
        "KVC Westerlo":          "Westerlo",
        "OH Leuven":             "Oud-Heverlee Leuven",
        "Racing Genk":           "Genk",
        "Royal Charleroi SC":    "Charleroi",
        "Sint-Truidense":        "St Truiden",
        "Standard Liege":        "Standard",
        "Union St.-Gilloise":    "St. Gilloise",
        "Zulte-Waregem":         "Waregem",
    },
    "E0": {
        "AFC Bournemouth":       "Bournemouth",
        "Brighton & Hove Albion":"Brighton",
        "Coventry City":         "Coventry",
        "Hull City":             "Hull",
        "Ipswich Town":          "Ipswich",
        "Leeds United":          "Leeds",
        "Manchester City":       "Man City",
        "Manchester United":     "Man United",
        "Newcastle United":      "Newcastle",
        "Nottingham Forest":     "Nott'm Forest",
        "Tottenham Hotspur":     "Tottenham",
    },
    "D1": {
        "1. FC Union Berlin":    "Union Berlin",
        "Bayer Leverkusen":      "Leverkusen",
        "Borussia Dortmund":     "Dortmund",
        "Borussia Mönchengladbach": "M'gladbach",
        "Eintracht Frankfurt":   "Ein Frankfurt",
        "FC Augsburg":           "Augsburg",
        "FC Cologne":            "FC Koln",
        "Hamburg SV":            "Hamburg",
        "SC Freiburg":           "Freiburg",
        "SC Paderborn 07":       "Paderborn",
        "TSG Hoffenheim":        "Hoffenheim",
        "VfB Stuttgart":         "Stuttgart",
    },
    "SP1": {
        "Alavés":                "Alaves",
        "Athletic Club":         "Ath Bilbao",
        "Atlético Madrid":       "Ath Madrid",
        "Celta Vigo":            "Celta",
        "Espanyol":              "Espanol",
        "Rayo Vallecano":        "Vallecano",
        "Real Betis":            "Betis",
        "Real Sociedad":         "Sociedad",
        "Deportivo La Coruña":   "La Coruna",
        "Deportivo":             "La Coruna",
        "Racing Santander":      "Santander",
    },
    "SP2": {
        "Deportivo":             "La Coruna",
        "Racing Santander":      "Santander",
        "RC Celta Fortuna":      "Celta B",
        "Real Oviedo":           "Oviedo",
        "Real Sociedad II":      "Sociedad B",
        "Real Valladolid":       "Valladolid",
        "Sporting Gijón":        "Sp Gijon",
    },
    "I2": {
        "Hellas Verona":         "Verona",
    },
    "F2": {
        "AS Nancy Lorraine":     "Nancy",
        "Clermont Foot":         "Clermont",
        "Dijon FCO":             "Dijon",
        "Red Star FC 93":        "Red Star",
        "Rodez Aveyron":         "Rodez",
        "Saint-Étienne":         "St Etienne",
        "Stade Laval":           "Laval",
        "Stade de Reims":        "Reims",
    },
    "I1": {
        "AC Milan":              "Milan",
        "AS Roma":               "Roma",
        "Internazionale":        "Inter",
    },
    "F1": {
        "AJ Auxerre":            "Auxerre",
        "AS Monaco":             "Monaco",
        "Le Havre AC":           "Le Havre",
        "Paris Saint-Germain":   "Paris SG",
        "Stade Rennais":         "Rennes",
    },
    # 2. Bundesliga — ESPN uses long official names ("SV Darmstadt 98"),
    # football-data.co.uk uses short forms ("Darmstadt"). Unmapped teams
    # (e.g. Wolfsburg appears via a Pokal fixture) get dropped by the
    # per-fixture model-cross-check downstream, not by falling through.
    "D2": {
        "1. FC Heidenheim 1846":     "Heidenheim",
        "1. FC Magdeburg":           "Magdeburg",
        "1. FC Nürnberg":            "Nurnberg",
        "Arminia Bielefeld":         "Bielefeld",
        "Dynamo Dresden":            "Dresden",
        "Energie Cottbus":           "Cottbus",
        "Hannover 96":               "Hannover",
        "Hertha Berlin":             "Hertha",
        "Karlsruher SC":             "Karlsruhe",
        "SC Paderborn 07":           "Paderborn",
        "SV Darmstadt 98":           "Darmstadt",
        "SpVgg Greuther Fürth":      "Greuther Furth",
        "St. Pauli":                 "St Pauli",
        "TSV Eintracht Braunschweig":"Braunschweig",
        "VfL Bochum":                "Bochum",
        "VfL Osnabruck":             "Osnabruck",
    },
    # Newly-wired leagues. Without these every fixture fails the team-name
    # cross-check and the league produces nothing — ESPN uses full official
    # names ("SK Sturm Graz", "Brøndby IF"), the model uses football-data's
    # shorter historical ones ("Sturm Graz", "Brondby"). Generated by fuzzy
    # match against each league's processed.parquet, then hand-checked against
    # last season's squad list.
    "RUS": {
        "Akron Tolyatti":            "Akron Togliatti",
        "Dinamo Moscow":             "Dynamo Moscow",
        "Krylia Sovetov":            "Krylya Sovetov",
        "Rostov":                    "FK Rostov",
        "FC Baltika Kaliningrad":    "Baltika",
        "Gazovik Orenburg":          "Orenburg",
        "Zenit St Petersburg":       "Zenit",
    },
    "AUT": {
        "Austria Lustenau":          "A. Lustenau",
        "RB Salzburg":               "Salzburg",
        "SK Sturm Graz":             "Sturm Graz",
        "TSV Hartberg":              "Hartberg",
        "Wolfsberger":               "Wolfsberger AC",
        "LASK Linz":                 "LASK",
        "Rapid Vienna":              "SK Rapid",
        "SC Rheindorf Altach":       "Altach",
        "SV Josko Ried":             "Ried",
        "WSG Swarovski Tirol":       "Tirol",
    },
    "DNK": {
        "AC Horsens":                "Horsens",
        "Brøndby IF":                "Brondby",
        "FC Midtjylland":            "Midtjylland",
        "FC Nordsjælland":           "Nordsjaelland",
        "Silkeborg IF":              "Silkeborg",
        "Viborg FF":                 "Viborg",
        "AGF":                       "Aarhus",
        "F.C. København":            "FC Copenhagen",
        "Lyngby Boldklub":           "Lyngby",
        "Odense Boldklub":           "Odense",
        "Sønderjyske Fodbold":       "Sonderjyske",
    },
}


def download_bundle() -> pd.DataFrame | None:
    print(f"→ Downloading {FIXTURES_URL}…")
    try:
        r = requests.get(FIXTURES_URL, timeout=45)
        r.raise_for_status()
    except Exception as e:
        print(f"  ! {e}")
        return None
    if len(r.content) < 512:
        print("  ! response empty — season may not have released fixtures yet.")
        return None
    tmp = ROOT / "data" / "_fixtures_bundle.csv"
    tmp.parent.mkdir(exist_ok=True, parents=True)
    tmp.write_bytes(r.content)
    df = pd.read_csv(tmp, encoding="utf-8-sig")  # utf-8-sig strips the BOM
    if "Div" not in df.columns:
        print(f"  ! response missing 'Div' column; got: {list(df.columns)[:8]}…")
        return None
    divs = sorted(df["Div"].dropna().unique().tolist())
    print(f"  ↓ {len(df)} rows spanning divs: {divs}")
    if not any(d in divs for d in ("E0", "SP1", "D1", "I1", "F1")):
        print("  ! bundle has no top-5 leagues right now (mid-summer off-season).")
    return df


def split_and_save(bundle: pd.DataFrame, code: str) -> Path | None:
    sub = bundle[bundle["Div"] == code].copy()
    if sub.empty:
        print(f"  ! {code}: no rows in fixtures bundle.")
        return None
    sub["Date"] = pd.to_datetime(sub["Date"], dayfirst=True, errors="coerce")
    sub = sub.dropna(subset=["Date", "HomeTeam", "AwayTeam"])
    sub = sub.sort_values("Date")

    # Optionally union with already-played matches from the current season CSV.
    # Convention: 2026/27 → file suffix "2627".
    current_season = "2627"
    played_path = league_data_dir(code, ROOT) / f"{code}_{current_season}.csv"
    played_frames = []
    if played_path.exists():
        played = pd.read_csv(played_path, encoding="latin-1")
        played["Date"] = pd.to_datetime(played["Date"], dayfirst=True, errors="coerce")
        played = played.dropna(subset=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG"])
        played_frames.append(played[["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]])
        print(f"  · merging {len(played)} already-played matches from {played_path.name}")

    # Carry the pre-match odds through. The football-data fixtures bundle ships
    # B365/Pinnacle/Avg prices at ~100% coverage for upcoming matches, but this
    # used to select only Date/HomeTeam/AwayTeam, so every upcoming pick reached
    # the ranker with no market to price against — edge, EV and Kelly all pinned
    # at 0, and picks ranked on raw model confidence instead of value.
    ODDS_COLS = ["B365H", "B365D", "B365A", "PSH", "PSD", "PSA",
                 "AvgH", "AvgD", "AvgA", "MaxH", "MaxD", "MaxA"]
    fixtures_only_cols = ["Date", "HomeTeam", "AwayTeam"]
    keep_odds = [c for c in ODDS_COLS if c in sub.columns]
    unplayed_frames = [sub[fixtures_only_cols + keep_odds]]
    if keep_odds:
        print(f"  · carrying {len(keep_odds)} odds column(s) into fixtures.csv")

    out_df = pd.concat(unplayed_frames + played_frames, ignore_index=True).sort_values("Date")
    out_df = out_df.drop_duplicates(subset=["Date", "HomeTeam", "AwayTeam"], keep="first")

    out_path = league_data_dir(code, ROOT) / "fixtures.csv"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_df.to_csv(out_path, index=False)
    info = league_info(code)

    n_played = int(out_df["FTHG"].notna().sum()) if "FTHG" in out_df.columns else 0
    print(f"  → {info['flag']} {info['name']}: saved {out_path.relative_to(ROOT)} "
          f"({len(out_df)} matches, {n_played} played)")
    return out_path



# Per-league lookahead override. Americas + Nordics play weekly year-round so
# 14 days is plenty; Euro top-5 needs a longer horizon to catch pre-season
# fixtures released well before the August kickoff (EPL 26-27 kicks Aug 21).
ESPN_DAYS_AHEAD_BY_LEAGUE: dict[str, int] = {
    "E0": 90, "D1": 90, "SP1": 90, "I1": 90, "F1": 90,
    # Lower-tier Euro leagues follow the same summer→autumn schedule.
    "E1": 90, "E2": 90, "E3": 90, "EC": 90,
    "D2": 90, "SP2": 90, "I2": 90, "F2": 90,
    "SC1": 90,
    # Same summer→autumn calendar as the rest of Europe.
    "N1": 90, "P1": 90, "T1": 90, "SC0": 90, "B1": 90,
}


def _borrowable(name: str | None, known: set[str], code: str) -> bool:
    """Can this club be priced from a lower division? Cold-start fixtures
    are offered in the manual predictor, flagged, and excluded from picks."""
    if not name or name in known:
        return False
    try:
        from club.predict import borrow_team_state
        return borrow_team_state(name, code) is not None
    except Exception:
        return False


def _schedule_row(when, home_raw: str, home: str | None, away_raw: str,
                  away: str | None, known: set[str], code: str) -> dict:
    """One fixtures.csv row. ``home``/``away`` are the resolved names, or None."""
    return {
        "Date": when,
        # Unresolved names keep the feed's spelling so the fixture is still
        # readable on the schedule; Predictable marks it unpriceable.
        "HomeTeam": home or home_raw,
        "AwayTeam": away or away_raw,
        # Predictability is model COVERAGE, not name resolution. An alias
        # can give the right label for a club the model has never seen —
        # Coventry maps cleanly and is still unpriceable in the Premier
        # League, having just come up.
        "Predictable": (not known) or bool(
            home and away and home in known and away in known),
        # Which side(s) the model has no history for. Carried through to
        # the UI so it can name the club instead of guessing a reason —
        # "newly promoted" is true for Coventry and false for a non-league
        # cup entrant or an All-Star XI.
        "UnpricedTeams": "; ".join(
            (r or n) for n, r in ((home_raw, home), (away_raw, away))
            if not r or (known and r not in known)),
        # Priceable only via a lower-division record. Stays out of
        # Predictable so the automated picks are untouched.
        "Provisional": "; ".join(r for r in (home, away) if _borrowable(r, known, code)),
    }


def fetch_espn_fixtures(code: str, days_ahead: int | None = None) -> Path | None:
    """Pull next N days of fixtures for a league from ESPN's free scoreboard
    API. Window defaults to 14 days but is overridden by
    ESPN_DAYS_AHEAD_BY_LEAGUE for leagues whose fixtures are drawn months in
    advance (Euro top-5).
    """
    path = ESPN_LEAGUE_PATHS.get(code)
    if not path:
        return None
    if days_ahead is None:
        # 45, not 14. An international break is longer than a fortnight, so a
        # 14-day window fell entirely inside one and the league reported "no
        # fixtures" rather than "none this week". Measured on 2026-09-22, the
        # gap to the next domestic fixture was AUT 17 days, DNK 16, RUS 16 —
        # all outside a 14-day window, all inside a 45-day one. Euro leagues
        # override to 90 above; 45 is the floor that survives a break.
        days_ahead = ESPN_DAYS_AHEAD_BY_LEAGUE.get(code, 45)
    now = pd.Timestamp.utcnow()
    today = now.normalize()
    end = today + pd.Timedelta(days=days_ahead)

    # Every calendar month the window touches, since ESPN answers per month.
    months: list[str] = []
    cursor = today.replace(day=1)
    while cursor <= end:
        months.append(cursor.strftime("%Y%m"))
        cursor = (cursor + pd.Timedelta(days=32)).replace(day=1)

    print(f"→ Fetching {code} fixtures from ESPN ({days_ahead}-day window, "
          f"{len(months)} month call(s))…")
    events: list[dict] = []
    failures = 0
    for month in months:
        url = ESPN_SCOREBOARD_URL.format(path=path, month=month)
        try:
            r = requests.get(url, timeout=20)
            r.raise_for_status()
            events.extend((r.json() or {}).get("events") or [])
        except Exception as e:
            # Logged per month, not swallowed into a bare "no events": a 400 on
            # every month is a broken query, not an empty calendar.
            failures += 1
            print(f"  ! {code} {month}: {e}")
            continue

    if failures == len(months):
        print(f"  ! {code}: every month query failed — fixtures not refreshed")
        return None
    if not events:
        print(f"  ! {code}: ESPN returned no events for the window")
        return None

    aliases = ESPN_TEAM_ALIASES.get(code, {})
    # Resolve against the model's vocabulary where it exists, so the structural
    # fallback can catch promoted clubs the alias map has never seen.
    try:
        from club.predict import load_artifacts
        known_teams = set((load_artifacts(code) or {}).get("elo_latest", {}).keys())
    except Exception:
        known_teams = set()

    rows: list[dict] = []
    # club name -> every ESPN spelling that resolved onto it. More than one
    # means the shortening merged two real clubs (the failure mode that would
    # silently attach Independiente Rivadavia's fixtures to Independiente).
    resolution_of: dict[str, set[str]] = {}
    seen_ids: set = set()
    for ev in events:
        # Month queries overlap at the edges and include matches already
        # played, so the window the caller asked for is enforced here.
        ev_id = ev.get("id")
        if ev_id is not None:
            if ev_id in seen_ids:
                continue
            seen_ids.add(ev_id)
        kickoff = pd.to_datetime(ev.get("date"), errors="coerce", utc=True)
        if pd.isna(kickoff) or kickoff < now or kickoff > end:
            continue
        # Preserve the FULL timezone-aware kickoff timestamp. Truncating to
        # YYYY-MM-DD caused a subtle bug: a Saturday 23:30 UTC MLS kickoff is
        # already Sunday 00:30 WAT for Nigerian users, so labeling it "Tomorrow"
        # on a Friday viewing session felt wrong. Full ISO lets the browser's
        # Date() convert to the viewer's actual local weekday.
        date_iso = ev.get("date") or ""
        comps = ev.get("competitions") or []
        if not comps:
            continue
        competitors = comps[0].get("competitors") or []
        home_espn = away_espn = None
        for c in competitors:
            name = ((c.get("team") or {}).get("displayName")) or ""
            if c.get("homeAway") == "home":
                home_espn = name
            elif c.get("homeAway") == "away":
                away_espn = name
        if not (home_espn and away_espn and date_iso):
            continue
        home = resolve_team_name(home_espn, known_teams, aliases)
        away = resolve_team_name(away_espn, known_teams, aliases)
        for espn_name, resolved in ((home_espn, home), (away_espn, away)):
            if resolved:
                resolution_of.setdefault(resolved, set()).add(espn_name)
        rows.append(_schedule_row(pd.to_datetime(date_iso, errors="coerce", utc=True),
                                  home_espn, home, away_espn, away, known_teams, code))

    if not rows:
        print(f"  ! {code}: all events dropped after cleaning")
        return None

    collisions = {k: v for k, v in resolution_of.items() if len(v) > 1}
    if collisions:
        # Loud, and the affected rows are demoted to schedule-only rather than
        # being priced against whichever club won the race.
        for club, spellings in collisions.items():
            print(f"  ‼ {code}: {sorted(spellings)} all resolved to {club!r} — "
                  f"add an explicit alias; these fixtures are not predictable")
        merged = set(collisions)
        for r in rows:
            if r["HomeTeam"] in merged or r["AwayTeam"] in merged:
                r["Predictable"] = False

    df = pd.DataFrame(rows).dropna(subset=["Date"]).sort_values("Date")

    # A fixture the model can't price is still a fixture. Dropping those rows
    # used to delete them from the SCHEDULE too, which is how Arsenal's opener
    # went missing: newly promoted Coventry isn't in the Premier League model,
    # so the whole match vanished and the league looked like it had no games.
    # Keep the row, mark it, and let the pick pipelines filter on the flag.
    unresolved = df[~df["Predictable"]]
    if not unresolved.empty:
        names = sorted({
            n for s in unresolved["UnpricedTeams"] for n in s.split("; ") if n
        })
        print(f"  · {len(unresolved)} fixture(s) kept but not predictable "
              f"— no model history for: {', '.join(names[:6])}"
              + (f" … +{len(names) - 6} more" if len(names) > 6 else ""))

    df = df[["Date", "HomeTeam", "AwayTeam", "Predictable",
             "UnpricedTeams", "Provisional"]].drop_duplicates(
        subset=["Date", "HomeTeam", "AwayTeam"]
    )

    if df.empty:
        print(f"  ! {code}: no fixtures survived cleaning")
        return None

    out_path = league_data_dir(code, ROOT) / "fixtures.csv"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(out_path, index=False)
    info = league_info(code)
    print(f"  → {info['flag']} {info['name']}: saved {out_path.relative_to(ROOT)} "
          f"({len(df)} upcoming matches, {df['Date'].min().date()} → {df['Date'].max().date()})")
    return out_path


def fetch_fd_season_fixtures(code: str, season: str = "2627") -> Path | None:
    """Fallback for leagues ESPN doesn't cover (e.g. SC2, SC3): pull the
    football-data.co.uk per-season CSV directly and extract the unplayed
    rows.

    Their bundled `fixtures.csv` is unreliable pre-season (only contains
    end-of-last-season leftovers until a week before kickoff), but the
    per-season files at mmz4281/{season}/{code}.csv include future rows
    with FTHG empty as soon as the schedule is drawn.

    Returns None (silently) when the CSV doesn't exist yet — the file
    404s from football-data.co.uk as a redirect to the home page, which
    manifests as a small HTML payload we can detect by size.
    """
    url = f"https://www.football-data.co.uk/mmz4281/{season}/{code}.csv"
    print(f"→ Fetching {code} {season} from football-data.co.uk…")
    try:
        r = requests.get(url, timeout=30)
        r.raise_for_status()
    except Exception as e:
        print(f"  ! {code}: {e}")
        return None
    if len(r.content) < 1024:
        print(f"  ! {code}: {season} CSV not published yet")
        return None

    # Parse the CSV, keep only rows without a played score (unplayed = future).
    from io import BytesIO
    try:
        df = pd.read_csv(BytesIO(r.content))
    except Exception as e:
        print(f"  ! {code}: parse failed: {e}")
        return None
    if "FTHG" in df.columns:
        df = df[df["FTHG"].isna()]
    if df.empty or "HomeTeam" not in df.columns or "AwayTeam" not in df.columns:
        print(f"  ! {code}: no unplayed rows in {season}")
        return None
    df["Date"] = pd.to_datetime(df.get("Date"), errors="coerce", dayfirst=True, utc=True)
    df = df.dropna(subset=["Date", "HomeTeam", "AwayTeam"]).sort_values("Date")
    df = df[["Date", "HomeTeam", "AwayTeam"]].drop_duplicates()

    if df.empty:
        print(f"  ! {code}: 0 fixtures after date parse")
        return None

    out_path = league_data_dir(code, ROOT) / "fixtures.csv"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(out_path, index=False)
    info = league_info(code)
    date_range = f"{df['Date'].min().date()} → {df['Date'].max().date()}"
    print(f"  → {info['flag']} {info['name']}: saved {out_path.relative_to(ROOT)} "
          f"({len(df)} upcoming matches, {date_range})")
    return out_path


NEW_LEAGUE_FIXTURES_URL = "https://www.football-data.co.uk/new_league_fixtures.csv"


def _new_league_rows(code: str) -> "pd.DataFrame | None":
    """This league's rows of football-data's new-league bundle, or None."""
    info = league_info(code)
    if info.get("source") != "new_leagues_single_file":
        return None
    country = info.get("country")
    if not country:
        return None

    print(f"→ Fetching {code} fixtures from football-data.co.uk new-league bundle…")
    try:
        r = requests.get(NEW_LEAGUE_FIXTURES_URL, timeout=30)
        r.raise_for_status()
    except Exception as e:
        print(f"  ! {code}: {e}")
        return None

    from io import BytesIO
    try:
        df = pd.read_csv(BytesIO(r.content), encoding="latin-1")
    except Exception as e:
        print(f"  ! {code}: parse failed: {e}")
        return None

    # The file ships with a UTF-8 BOM, so the first column reads as
    # "﻿Country" and a plain df["Country"] lookup raises KeyError.
    df = df.rename(columns={c: c.lstrip("﻿ï»¿").strip() for c in df.columns})
    if "Country" not in df.columns:
        print(f"  ! {code}: bundle has no Country column")
        return None

    sub = df[df["Country"].astype(str).str.strip() == country].copy()
    if sub.empty:
        print(f"  · {code}: no {country} rows in the bundle")
        return None

    sub = sub.rename(columns={"Home": "HomeTeam", "Away": "AwayTeam"})
    sub["Date"] = pd.to_datetime(sub["Date"], errors="coerce", dayfirst=True)
    sub = sub.dropna(subset=["Date", "HomeTeam", "AwayTeam"])
    if sub.empty:
        print(f"  ! {code}: 0 fixtures after date parse")
        return None

    return sub


def fetch_new_league_fixtures(code: str) -> Path | None:
    """Fixtures for the single-file leagues, from football-data.co.uk.

    The `new_leagues_single_file` leagues (Nordics, Americas, Poland, Romania…)
    keep their fixtures in a separate bundle from the European one — the
    `mmz4281/` per-season path used by fetch_fd_season_fixtures does not exist
    for them at all, so ESPN was their only fixture source.

    That is a single point of failure, and Finland is where it showed: ESPN's
    fin.1 endpoint answers with league metadata but has never returned a single
    event, in any date window, while the league is demonstrably playing. A
    league that trains fine and prices fine then shows "no scheduled fixtures"
    forever.

    Two things make this bundle the better source for these leagues anyway:
    the team names are football-data's own, so nothing needs aliasing, and the
    rows carry pre-match Pinnacle and max prices — so picks reach the ranker
    with a market to price against instead of falling back to raw confidence.

    Returns None when the league isn't in the bundle (Japan and Russia aren't)
    or has no upcoming rows.
    """
    sub = _new_league_rows(code)
    if sub is None:
        return None
    info = league_info(code)

    # Same odds columns the European path carries, so downstream value
    # ranking behaves identically for these leagues.
    keep_odds = [c for c in NEW_LEAGUE_ODDS_COLS if c in sub.columns]
    out_df = (sub[["Date", "HomeTeam", "AwayTeam"] + keep_odds]
              .drop_duplicates(subset=["Date", "HomeTeam", "AwayTeam"])
              .sort_values("Date"))
    if keep_odds:
        print(f"  · carrying {len(keep_odds)} odds column(s) into fixtures.csv")

    out_path = league_data_dir(code, ROOT) / "fixtures.csv"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    # MERGE rather than overwrite. This bundle is a very short rolling window —
    # it held 117 rows across 14 countries one day and 3 Argentine rows the
    # next — so a straight overwrite deletes good future fixtures every time
    # the window happens to be thin, which is most days. Accumulating instead
    # means each run can only add.
    #
    # Rows already kicked off are dropped on the way out: without that the file
    # grows without bound and feeds played matches back into the upcoming pool.
    if out_path.exists():
        try:
            prev = pd.read_csv(out_path)
            prev["Date"] = pd.to_datetime(prev["Date"], errors="coerce", utc=True)
            prev = prev.dropna(subset=["Date"])
            merged = pd.concat([prev, out_df.assign(
                Date=pd.to_datetime(out_df["Date"], utc=True))], ignore_index=True)
            # Keep the freshest copy of a fixture — later rows carry newer odds.
            out_df = (merged.drop_duplicates(subset=["Date", "HomeTeam", "AwayTeam"],
                                             keep="last")
                            .sort_values("Date"))
        except Exception as e:
            print(f"  · {code}: couldn't merge previous fixtures ({e}) — writing fresh")

    out_df["Date"] = pd.to_datetime(out_df["Date"], errors="coerce", utc=True)
    out_df = out_df.dropna(subset=["Date"])
    out_df = out_df[out_df["Date"] >= pd.Timestamp.utcnow().normalize()]
    if out_df.empty:
        print(f"  · {code}: nothing upcoming after merge — leaving file untouched")
        return None
    out_df.to_csv(out_path, index=False)
    date_range = f"{out_df['Date'].min().date()} → {out_df['Date'].max().date()}"
    print(f"  → {info['flag']} {info['name']}: saved {out_path.relative_to(ROOT)} "
          f"({len(out_df)} upcoming matches, {date_range})")
    return out_path


# The Odds API (the-odds-api.com). Its /events list (fixtures and kick-off
# times, no prices) does not count against the request quota, so the free plan
# covers it, and its terms permit commercial use in a user-facing product.
# Added 30 Nov 2026 for the Polish and Swiss leagues, which no free source
# scheduled; since 24 Dec 2026 it is the schedule source for every league it
# lists, because ESPN refuses the server and its copies had stopped updating.
# It does not list Romania, the National League or the Scottish Championship.
# Off until ODDS_API_KEY is set on the server.
ODDS_API_SPORTS = {
    **{c: s for c, s in ODDS_API_SCORE_SPORTS.items() if c in all_codes()},
    "FIN": "soccer_finland_veikkausliiga",
}
#: Provider spellings the structural matcher cannot place on football-data's
#: short names. An unmatched club is still listed, just never priced.
ODDS_API_TEAM_ALIASES: dict[str, dict[str, str]] = {
    # Every entry below was read off the provider's list on 24 Dec 2026 and
    # matched to our saved fixture with the same kick-off and opponent. Until
    # then these clubs' results were dropped by grading and by team form, too.
    "E0": {"Brighton and Hove Albion": "Brighton"},
    "SP1": {"Athletic Bilbao": "Ath Bilbao", "CA Osasuna": "Osasuna",
            "Real Racing Club de Santander": "Santander"},
    "SP2": {"Real Sociedad B": "Sociedad B", "Real Valladolid CF": "Valladolid",
            "Celta Fortuna": "Celta B", "AD Ceuta FC": "Ceuta"},
    "I1": {"Inter Milan": "Inter", "Atalanta BC": "Atalanta"},
    "I2": {"US Catanzaro 1929": "Catanzaro"},
    "D1": {"FSV Mainz 05": "Mainz", "1. FC Köln": "FC Koln", "Hamburger SV": "Hamburg",
           "Borussia Monchengladbach": "M'gladbach"},
    "D2": {"1. FC Heidenheim": "Heidenheim", "Eintracht Braunschweig": "Braunschweig",
           "1. FC Kaiserslautern": "Kaiserslautern", "FC Energie Cottbus": "Cottbus"},
    "F1": {"Paris Saint Germain": "Paris SG"},
    "F2": {"USL Dunkerque": "Dunkerque", "Rodez AF": "Rodez",
           "Saint Etienne": "St Etienne", "Stade Lavallois": "Laval"},
    "N1": {"FC Twente Enschede": "Twente"},
    "P1": {"Sporting Lisbon": "Sp Lisbon", "CS Maritimo": "Maritimo"},
    "B1": {"Leuven": "Oud-Heverlee Leuven", "SK Beveren": "Waasland-Beveren",
           "Union Saint-Gilloise": "St. Gilloise", "Sint Truiden": "St Truiden",
           "Royal Antwerp": "Antwerp", "SV Zulte-Waregem": "Waregem"},
    "SC0": {"Dundee FC": "Dundee", "Falkirk F.C.": "Falkirk"},
    "T1": {"Gazişehir Gaziantep": "Gaziantep", "Çaykur Rizespor": "Rizespor",
           "Torku Konyaspor": "Konyaspor", "Amed SK": "Amedspor",
           "Basaksehir": "Buyuksehyr", "Besiktas JK": "Besiktas"},
    "AUT": {"Austria Wien": "Austria Vienna", "Rheindorf Altach": "Altach",
            "WSG Tirol": "Tirol", "Rapid Wien": "SK Rapid"},
    "POL": {
        "Legia Warsaw": "Legia", "Legia Warszawa": "Legia",
        "Rakow Czestochowa": "Rakow", "Raków Częstochowa": "Rakow",
        "Jagiellonia Bialystok": "Jagiellonia", "Jagiellonia Białystok": "Jagiellonia",
        "Cracovia Krakow": "Cracovia", "KS Cracovia": "Cracovia",
        "Zaglebie Lubin": "Zaglebie", "Zagłębie Lubin": "Zaglebie",
        "Termalica Nieciecza": "Termalica B-B.", "Bruk-Bet Termalica Nieciecza": "Termalica B-B.",
        "Wisla Krakow": "Wisla", "Wisła Kraków": "Wisla",
        # The provider's own spellings, read from its events list on 3 Dec
        # 2026. Ł and ł have no accent-free decomposition, so the structural
        # matcher cannot reach "Widzew Lodz" from "Widzew Łódź".
        "Cracovia Kraków": "Cracovia", "Widzew Łódź": "Widzew Lodz",
        "Wisła Płock": "Wisla Plock", "Śląsk Wrocław": "Slask Wroclaw",
    },
    "SWZ": {
        "Lausanne-Sport": "Lausanne", "FC Lausanne-Sport": "Lausanne",
        "Stade Lausanne-Ouchy": "Lausanne Ouchy", "FC Stade Lausanne Ouchy": "Lausanne Ouchy",
        "Neuchatel Xamax": "Xamax",
        "BSC Young Boys": "Young Boys", "Grasshopper Zürich": "Grasshoppers",
        "Grasshopper Zurich": "Grasshoppers",
    },
}


def _has_upcoming_fixtures(code: str) -> bool:
    path = league_data_dir(code, ROOT) / "fixtures.csv"
    if not path.exists():
        return False
    try:
        dates = pd.to_datetime(pd.read_csv(path, usecols=["Date"])["Date"], errors="coerce", utc=True)
    except Exception:
        return False
    return bool((dates >= pd.Timestamp.utcnow().normalize()).any())


#: A provider kick-off this close to a saved one is the same meeting, moved.
_SAME_MEETING = pd.Timedelta(days=10)


def _merge_events(saved: pd.DataFrame, fresh: list[dict], label: str) -> pd.DataFrame:
    """Provider fixtures laid over the saved schedule.

    The provider lists only what is close (often the next round or two), so a
    saved match it does not mention is kept: silence is not a cancellation.
    A pairing it does list replaces the saved kick-off, including one weeks
    earlier that was postponed. An event for a club that already has another
    match that day is a naming mistake, not a fixture, and is skipped."""
    rows = saved.to_dict("records")
    horizon = max((f["Date"] for f in fresh), default=pd.Timestamp.min.tz_localize("UTC"))
    listed = {(f["Date"], f["HomeTeam"], f["AwayTeam"]) for f in fresh}
    moved = 0
    for f in sorted(fresh, key=lambda r: r["Date"]):
        same = [r for r in rows
                if (r["HomeTeam"], r["AwayTeam"]) == (f["HomeTeam"], f["AwayTeam"])
                and (abs(r["Date"] - f["Date"]) <= _SAME_MEETING or r["Date"] <= horizon)
                and (r["Date"] == f["Date"]
                     or (r["Date"], r["HomeTeam"], r["AwayTeam"]) not in listed)]
        if same:
            keep = min(same, key=lambda r: abs(r["Date"] - f["Date"]))
            rows = [r for r in rows if r is keep or not any(r is s for s in same)]
            if keep["Date"] != f["Date"]:
                moved += 1
                if abs(keep["Date"] - f["Date"]) >= pd.Timedelta(days=1):
                    # A price quoted for the old date is not a price for this one.
                    for c in {*BUNDLE_ODDS_COLS, *NEW_LEAGUE_ODDS_COLS}:
                        if c in keep:
                            keep[c] = float("nan")
            keep.update(f)
            continue
        clubs = {f["HomeTeam"], f["AwayTeam"]}
        if any(clubs & {r["HomeTeam"], r["AwayTeam"]}
               and abs(r["Date"] - f["Date"]) < pd.Timedelta(hours=24) for r in rows):
            print(f"  ! {label}: skipped {f['HomeTeam']} v {f['AwayTeam']}, "
                  "a club already plays that day")
            continue
        rows.append(dict(f))
    if moved:
        print(f"  · {label}: {moved} kick-off(s) moved")
    return pd.DataFrame(rows)


def fetch_odds_api_fixtures(code: str, *, api_key: str | None = None,
                            get=None) -> Path | None:
    """Merge The Odds API's upcoming events into a league's saved schedule.

    Team names are mapped onto the model's with resolve_team_name, the same
    structural matcher the ESPN path uses. An event with a club that cannot be
    placed is skipped, with a log line, when the league already has a saved
    schedule: that match is probably there under our own spelling, and adding
    it would list it twice. With no saved schedule it is listed under the
    provider's spelling and marked not predictable.
    """
    import os
    sport = ODDS_API_SPORTS.get(code)
    key = api_key if api_key is not None else os.environ.get("ODDS_API_KEY", "").strip()
    if not sport or not key:
        return None
    label = f"{code} (odds-api)"
    try:
        events = get_events(sport, key, get=get or requests.get)
    except Exception as e:
        # The URL carries the key, so log the type only.
        print(f"  ! {label}: {type(e).__name__}")
        return None
    if not events:
        print(f"  · {label}: no events listed")
        return None
    try:
        from club.predict import load_artifacts
        known = set((load_artifacts(code) or {}).get("elo_latest", {}).keys())
    except Exception:
        known = set()

    today = pd.Timestamp.now(tz="UTC").normalize()
    out_path = league_data_dir(code, ROOT) / "fixtures.csv"
    saved = pd.DataFrame(columns=["Date", "HomeTeam", "AwayTeam"])
    if out_path.exists():
        saved = pd.read_csv(out_path)
        saved["Date"] = pd.to_datetime(saved["Date"], errors="coerce", utc=True)
        saved = saved[saved["Date"] >= today]
    has_schedule = not saved.empty

    aliases = {**ESPN_TEAM_ALIASES.get(code, {}), **ODDS_API_TEAM_ALIASES.get(code, {})}
    # Saved names count too: a promoted club is on the schedule before the
    # model has any history for it.
    names = known | set(saved["HomeTeam"]) | set(saved["AwayTeam"])
    fresh, unplaced = [], set()
    for ev in events:
        home_raw, away_raw = str(ev.get("home_team") or ""), str(ev.get("away_team") or "")
        when = pd.to_datetime(ev.get("commence_time"), errors="coerce", utc=True)
        if not home_raw or not away_raw or pd.isna(when) or when < today:
            continue
        home = resolve_team_name(home_raw, names, aliases)
        away = resolve_team_name(away_raw, names, aliases)
        if not home or not away:
            unplaced |= {n for n, r in ((home_raw, home), (away_raw, away)) if not r}
            if has_schedule:
                continue
        row = _schedule_row(when, home_raw, home, away_raw, away, known, code)
        row["Predictable"] = bool(home and away and row["Predictable"])
        fresh.append(row)
    if unplaced:
        print(f"  ! {label}: unknown club name(s), add to ODDS_API_TEAM_ALIASES: "
              + ", ".join(sorted(unplaced)))
    if not fresh:
        print(f"  ! {label}: no usable events")
        return None
    df = (_merge_events(saved, fresh, label)
          .drop_duplicates(subset=["Date", "HomeTeam", "AwayTeam"]).sort_values("Date"))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(out_path, index=False)
    info = league_info(code)
    print(f"  → {info['flag']} {info['name']} (odds-api): {len(fresh)} listed, "
          f"{len(df)} upcoming matches saved")
    return out_path


# Leagues that have no ESPN coverage — fall back to football-data.co.uk's
# per-season CSV. Order in fetch_all_fixtures: ESPN first, then this list
# for anything ESPN skipped.
FD_ONLY_LEAGUES = ["SC2", "SC3"]


#: Pre-match prices carried from football-data's fixtures bundle onto the
#: ESPN fixture rows. Bet365 1X2 and Over/Under 2.5 are what
#: multi_market_picks._book_table reads to compute edge and EV; the market
#: averages are kept alongside so a price is never a single bookmaker's word.
BUNDLE_ODDS_COLS = ["B365H", "B365D", "B365A", "B365>2.5", "B365<2.5",
                    "AvgH", "AvgD", "AvgA", "Avg>2.5", "Avg<2.5"]


#: The new-league bundle's price columns (Pinnacle and best price as well).
NEW_LEAGUE_ODDS_COLS = ["B365H", "B365D", "B365A", "PSH", "PSD", "PSA",
                        "AvgH", "AvgD", "AvgA", "MaxH", "MaxD", "MaxA"]


def attach_bundle_odds(code: str, bundle: "pd.DataFrame | None",
                       columns: "list[str] | None" = None) -> int:
    """Copy football-data's pre-match prices onto this league's fixtures.

    Every pick in the record had an empty book_odds, so ROI could not be
    measured at all. The cause was here: European leagues take their
    schedule from ESPN, which carries no prices, and the football-data
    bundle — which does — is skipped for any league ESPN covers. The prices
    were downloaded on every refresh and thrown away.

    Rows are matched on (home, away) with kickoff dates within a day, since
    ESPN gives a UTC timestamp and football-data a UK calendar date. Team
    names need no aliasing: ESPN rows are resolved to the model's own
    vocabulary, which is football-data's. Measured on 2026-10-30: all 92
    bundle team names, and 358 of 364 ESPN fixture names, are model names;
    the six that are not are newly promoted clubs the model cannot price.

    Returns the number of fixtures priced. Never raises on a bad row.
    """
    path = league_data_dir(code, ROOT) / "fixtures.csv"
    if bundle is None or "Div" not in bundle.columns or not path.exists():
        return 0
    rows = bundle[bundle["Div"] == code]
    cols = [c for c in (columns or BUNDLE_ODDS_COLS) if c in rows.columns]
    if rows.empty or not cols:
        return 0
    fx = pd.read_csv(path)
    if fx.empty or not {"HomeTeam", "AwayTeam", "Date"} <= set(fx.columns):
        return 0

    fx_day = (pd.to_datetime(fx["Date"], errors="coerce", utc=True)
                .dt.tz_localize(None).dt.normalize())
    b_day = pd.to_datetime(rows["Date"], dayfirst=True, errors="coerce").dt.normalize()
    lookup: dict[tuple[str, str], list] = {}
    for (_, r), d in zip(rows.iterrows(), b_day):
        lookup.setdefault((r["HomeTeam"], r["AwayTeam"]), []).append((d, r))

    for c in cols:
        if c not in fx.columns:
            fx[c] = float("nan")

    priced = 0
    for pos, (h, a, d) in enumerate(zip(fx["HomeTeam"], fx["AwayTeam"], fx_day)):
        for bd, r in lookup.get((h, a), []):
            if pd.isna(bd) or pd.isna(d) or abs((d - bd).days) > 1:
                continue
            wrote = False
            for c in cols:
                v = pd.to_numeric(r[c], errors="coerce")
                if pd.notna(v) and v > 1.0:
                    fx.at[fx.index[pos], c] = float(v)
                    wrote = True
            priced += int(wrote)
            break

    if priced:
        fx.to_csv(path, index=False)
    return priced


def fetch_all_fixtures() -> dict:
    """Refresh every league's fixtures.csv. Runs the football-data.co.uk
    bundle for European leagues + ESPN's scoreboard per-league for others
    (MLS today, more later). Returns a summary dict so the cron log shows
    how many leagues got fresh fixtures.
    """
    result: dict = {"european": 0, "espn": 0, "fd_season": 0, "failed": []}
    bundle = download_bundle()
    if bundle is not None:
        for code in all_codes():
            info = league_info(code)
            # Non-European leagues have their own fetcher below.
            if info.get("source") == "new_leagues_single_file":
                continue
            if code in ESPN_LEAGUE_PATHS or code in FD_ONLY_LEAGUES:
                continue
            try:
                if split_and_save(bundle, code) is not None:
                    result["european"] += 1
            except Exception as e:
                print(f"  ! {code} (european): {e}")
                result["failed"].append(code)

    espn_empty: list[str] = []
    # UCL/UEL/UECL (and the qualifier codes) live in ESPN_LEAGUE_PATHS so that
    # GRADING can resolve them, but they are not domestic leagues: they have no
    # entry in the league registry, so league_data_dir() raises "Unknown league"
    # and the run reported three failures on every refresh. Their fixtures come
    # from cross_league.fetch_uefa_qualifier_fixtures(), which serves them
    # correctly — 83 ties across the three competitions on 2026-09-22. Fetching
    # them here as though they were leagues can only ever fail.
    domestic = set(all_codes())
    for code in [c for c in ESPN_LEAGUE_PATHS if c in domestic]:
        if replaces_espn(code):
            continue
        try:
            if fetch_espn_fixtures(code) is not None:
                result["espn"] += 1
            else:
                espn_empty.append(code)
        except Exception as e:
            print(f"  ! {code} (espn): {e}")
            result["failed"].append(code)
            espn_empty.append(code)

    for code in [c for c in ODDS_API_SPORTS if replaces_espn(c)]:
        try:
            if fetch_odds_api_fixtures(code) is not None:
                result["odds_api"] = result.get("odds_api", 0) + 1
        except Exception as e:
            print(f"  ! {code} (odds-api): {type(e).__name__}")

    # Prices, after the schedules are written — not before, or the next
    # schedule write would replace the priced file with an unpriced one.
    if bundle is not None:
        priced = 0
        for code in [c for c in ESPN_LEAGUE_PATHS if c in domestic]:
            try:
                priced += attach_bundle_odds(code, bundle)
            except Exception as e:                  # noqa: BLE001 - never fatal
                print(f"  ! {code}: could not attach prices ({e})")
        result["priced"] = priced
        print(f"→ attached bookmaker prices to {priced} fixtures")

    # Single-file leagues fall back to football-data's new-league bundle when
    # ESPN gives us nothing — either because it has no path for them (POL, ROU)
    # or because it answers with an empty event list forever, which is what
    # fin.1 does. Only leagues ESPN failed on are retried here, so the ones it
    # serves well keep their existing source and behaviour.
    single_file = [c for c in all_codes()
                   if league_info(c).get("source") == "new_leagues_single_file"]
    for code in [c for c in single_file
                 if replaces_espn(c) or c in espn_empty or c not in ESPN_LEAGUE_PATHS]:
        try:
            if replaces_espn(code) and _has_upcoming_fixtures(code):
                # Prices only. The bundle has a date but no kick-off time, so
                # its rows laid beside saved kick-offs would list matches twice.
                rows = _new_league_rows(code)
                if rows is not None:
                    result["priced"] = (result.get("priced", 0)
                                        + attach_bundle_odds(code, rows.assign(Div=code),
                                                             NEW_LEAGUE_ODDS_COLS))
            elif fetch_new_league_fixtures(code) is not None:
                result["new_league"] = result.get("new_league", 0) + 1
                if code in result["failed"]:
                    result["failed"].remove(code)
        except Exception as e:
            print(f"  ! {code} (new-league bundle): {e}")

    # Per-season CSV fallback for anything ESPN doesn't cover.
    for code in FD_ONLY_LEAGUES:
        try:
            if fetch_fd_season_fixtures(code) is not None:
                result["fd_season"] += 1
        except Exception as e:
            print(f"  ! {code} (fd-season): {e}")
            result["failed"].append(code)

    print(f"\n→ fetch_all_fixtures: {result['european']} european + "
          f"{result['espn']} espn + {result.get('odds_api', 0)} odds-api + {result.get('new_league', 0)} new-league-bundle + "
          f"{result['fd_season']} fd-season leagues refreshed")
    return result


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--league", default=None,
                   help="Filter to one league (e.g. E0/SP1/D1/I1/F1/MLS/BRA)")
    args = p.parse_args()

    if args.league:
        # Single-league mode: pick the right source and run just that one.
        code = args.league
        if replaces_espn(code) and code in ODDS_API_SPORTS:
            fetch_odds_api_fixtures(code)
        elif code in ESPN_LEAGUE_PATHS and not replaces_espn(code):
            # Fall through to the new-league bundle when ESPN yields nothing,
            # so a single-league run behaves like the full refresh.
            if fetch_espn_fixtures(code) is None:
                fetch_new_league_fixtures(code)
        elif league_info(code).get("source") == "new_leagues_single_file":
            fetch_new_league_fixtures(code)
        elif code in FD_ONLY_LEAGUES:
            fetch_fd_season_fixtures(code)
        else:
            bundle = download_bundle()
            if bundle is not None:
                split_and_save(bundle, code)
    else:
        # All-league mode: bundle for European (non-ESPN) + ESPN for the rest.
        fetch_all_fixtures()

    print("\n→ Next: python -m club.simulate_season --league <code>")


if __name__ == "__main__":
    main()
