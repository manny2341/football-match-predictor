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
from club.odds_api_scores import ODDS_API_SCORE_SPORTS, get_events

ROOT = Path(__file__).resolve().parent
FIXTURES_URL = "https://www.football-data.co.uk/fixtures.csv"

# Schedule feeds use full official team names ("Inter Miami CF", "Chicago Fire FC")
# but our model uses shorter historical names ("Inter Miami", "Chicago Fire")
# because the training data came from football-data.co.uk's older schema.
# Map feed → model. Missing team = skip that fixture (better than crashing).
# Tokens that carry no identity and may be dropped when matching an official
# feed name to football-data's short form ("Blackburn Rovers" -> "Blackburn").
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


def resolve_team_name(feed_name: str, known: set[str], aliases: dict) -> str | None:
    """Map a feed's team name onto the model's team vocabulary.

    Exists because the explicit alias map could never keep up: every promotion,
    relegation and rebrand silently dropped fixtures, and a dropped fixture is
    invisible — the league just looks like it has no matches. Falling back to a
    structural match means new clubs work without a code change.

    Returns None when there is no confident match. None is a real answer here:
    guessing wrong attaches a prediction to the wrong club.
    """
    if feed_name in aliases:
        return aliases[feed_name]
    if feed_name in known:
        return feed_name
    by_norm: dict[str, list[str]] = {}
    for k in known:
        by_norm.setdefault(_norm_name(k), []).append(k)
    exact = by_norm.get(_norm_name(feed_name), [])
    if len(exact) == 1:
        return exact[0]
    et = _name_tokens(feed_name)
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


FEED_TEAM_ALIASES: dict[str, dict[str, str]] = {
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
    # football-data.co.uk uses shorter names; feeds use full official names.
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
    # 2. Bundesliga — feeds use long official names ("SV Darmstadt 98"),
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
    # cross-check and the league produces nothing — feeds use full official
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


def fetch_fd_season_fixtures(code: str, season: str = "2627") -> Path | None:
    """For leagues no schedule feed covers (SC2, SC3): pull the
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
    for them at all.

    The team names are football-data's own, so nothing needs aliasing, and the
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
# lists. It does not list Romania, the National League or the Scottish
# Championship; the last two come from football-data's bundle.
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


def _saved_schedule(code: str) -> tuple[pd.DataFrame, set[str], Path, pd.Timestamp]:
    """(saved upcoming matches, the model's club names, file, start of today)."""
    try:
        from club.predict import load_artifacts
        known = set((load_artifacts(code) or {}).get("elo_latest", {}).keys())
    except Exception:
        known = set()
    today = pd.Timestamp.now(tz="UTC").normalize()
    path = league_data_dir(code, ROOT) / "fixtures.csv"
    saved = pd.DataFrame(columns=["Date", "HomeTeam", "AwayTeam"])
    if path.exists():
        saved = pd.read_csv(path)
        saved["Date"] = pd.to_datetime(saved["Date"], errors="coerce", utc=True)
        saved = saved[saved["Date"] >= today]
    return saved, known, path, today


def _save_schedule(code: str, saved: pd.DataFrame, fresh: list[dict],
                   out_path: Path, label: str) -> Path:
    df = (_merge_events(saved, fresh, label)
          .drop_duplicates(subset=["Date", "HomeTeam", "AwayTeam"]).sort_values("Date"))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(out_path, index=False)
    info = league_info(code)
    print(f"  → {info['flag']} {info['name']} {label}: {len(fresh)} listed, "
          f"{len(df)} upcoming matches saved")
    return out_path


def fetch_odds_api_fixtures(code: str, *, api_key: str | None = None,
                            get=None) -> Path | None:
    """Merge The Odds API's upcoming events into a league's saved schedule.

    Team names are mapped onto the model's with resolve_team_name, the same
    structural matcher used everywhere else. An event with a club that cannot be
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
    saved, known, out_path, today = _saved_schedule(code)
    has_schedule = not saved.empty

    aliases = {**FEED_TEAM_ALIASES.get(code, {}), **ODDS_API_TEAM_ALIASES.get(code, {})}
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
    return _save_schedule(code, saved, fresh, out_path, label)


# Leagues scheduled only from football-data.co.uk's per-season CSV.
FD_ONLY_LEAGUES = ["SC2", "SC3"]


def bundle_leagues() -> list[str]:
    """Leagues in football-data's fixtures bundle that we schedule."""
    return [c for c in all_codes() if c not in FD_ONLY_LEAGUES
            and league_info(c).get("source") != "new_leagues_single_file"]


def merge_bundle_fixtures(code: str, bundle: pd.DataFrame) -> Path | None:
    """Lay football-data's upcoming matches over a league's saved schedule.

    For leagues The Odds API does not list (the National League and the
    Scottish Championship). The bundle covers a few days ahead, so later saved
    matches are kept. Its times are UK clock time and its names the model's.
    """
    rows = bundle[bundle["Div"] == code]
    label = f"{code} (football-data)"
    when = pd.to_datetime(rows["Date"].astype(str) + " " + rows["Time"].astype(str),
                          format="%d/%m/%Y %H:%M", errors="coerce")
    when = when.dt.tz_localize("Europe/London", ambiguous="NaT",
                               nonexistent="NaT").dt.tz_convert("UTC")
    if when.isna().any():
        print(f"  ! {label}: skipped {int(when.isna().sum())} row(s) with no usable kick-off")
    saved, known, out_path, today = _saved_schedule(code)
    fresh = [_schedule_row(t, h, h, a, a, known, code)
             for t, h, a in zip(when, rows["HomeTeam"], rows["AwayTeam"])
             if pd.notna(t) and t >= today and isinstance(h, str) and isinstance(a, str)]
    if not fresh:
        print(f"  · {label}: no upcoming matches in the bundle")
        return None
    return _save_schedule(code, saved, fresh, out_path, label)


#: Pre-match prices carried from football-data's fixtures bundle onto the
#: fixture rows. Bet365 1X2 and Over/Under 2.5 are what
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

    The schedule feeds carry no prices, and without one a pick's return can
    never be measured. Rows are matched on (home, away) with kickoff dates
    within a day, since schedules are in UTC and football-data gives a UK
    calendar date. Both sides use football-data's team names.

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
    """Refresh every league's fixtures.csv: The Odds API where it lists the
    league, football-data.co.uk elsewhere. European and national-team
    competitions are not stored; they are read live. Returns a summary dict
    so the log shows how many leagues got fresh fixtures.
    """
    result: dict = {"odds_api": 0, "bundle": 0, "new_league": 0,
                    "fd_season": 0, "priced": 0, "failed": []}
    bundle = download_bundle()
    for code in ODDS_API_SPORTS:
        try:
            if fetch_odds_api_fixtures(code) is not None:
                result["odds_api"] += 1
        except Exception as e:
            print(f"  ! {code} (odds-api): {type(e).__name__}")
            result["failed"].append(code)

    if bundle is not None:
        for code in [c for c in bundle_leagues() if c not in ODDS_API_SPORTS]:
            try:
                if merge_bundle_fixtures(code, bundle) is not None:
                    result["bundle"] += 1
            except Exception as e:
                print(f"  ! {code} (football-data): {e}")
                result["failed"].append(code)

        # Prices, after the schedules are written — not before, or the next
        # schedule write would replace the priced file with an unpriced one.
        for code in bundle_leagues():
            try:
                result["priced"] += attach_bundle_odds(code, bundle)
            except Exception as e:                  # noqa: BLE001 - never fatal
                print(f"  ! {code}: could not attach prices ({e})")
        print(f"→ attached bookmaker prices to {result['priced']} fixtures")

    for code in [c for c in all_codes()
                 if league_info(c).get("source") == "new_leagues_single_file"]:
        try:
            if _has_upcoming_fixtures(code):
                # Prices only. The bundle has a date but no kick-off time, so
                # its rows laid beside saved kick-offs would list matches twice.
                rows = _new_league_rows(code)
                if rows is not None:
                    result["priced"] += attach_bundle_odds(
                        code, rows.assign(Div=code), NEW_LEAGUE_ODDS_COLS)
            elif fetch_new_league_fixtures(code) is not None:
                result["new_league"] += 1
        except Exception as e:
            print(f"  ! {code} (new-league bundle): {e}")

    for code in FD_ONLY_LEAGUES:
        try:
            if fetch_fd_season_fixtures(code) is not None:
                result["fd_season"] += 1
        except Exception as e:
            print(f"  ! {code} (fd-season): {e}")
            result["failed"].append(code)

    print(f"\n→ fetch_all_fixtures: {result['odds_api']} odds-api + "
          f"{result['bundle']} football-data + {result['new_league']} new-league-bundle + "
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
        if code in ODDS_API_SPORTS:
            fetch_odds_api_fixtures(code)
        elif league_info(code).get("source") == "new_leagues_single_file":
            fetch_new_league_fixtures(code)
        elif code in FD_ONLY_LEAGUES:
            fetch_fd_season_fixtures(code)
        else:
            bundle = download_bundle()
            if bundle is not None:
                merge_bundle_fixtures(code, bundle)
    else:
        fetch_all_fixtures()

    print("\n→ Next: python -m club.simulate_season --league <code>")


if __name__ == "__main__":
    main()
