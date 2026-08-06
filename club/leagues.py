"""
League registry — one config entry per supported football-data.co.uk league.

Each league has:
  - code:            football-data.co.uk file prefix (E0, SP1, D1, I1, F1)
  - name:            display name
  - country:         country flag emoji for UI
  - seasons:         list of "YYYY" season codes to try downloading
  - teams_per_season: for the season simulator (default 20; Bundesliga = 18)

Add a new league by appending an entry — nothing else needs changing.
"""
from __future__ import annotations

from pathlib import Path

# football-data.co.uk hosts back to ~1993, but we cap at 2014/15 (10 seasons)
# for consistency with the parent EPL project and to keep training runs fast.
# The CURRENT season must be in this list or nothing from it is ever
# downloaded — which silently breaks grading, not just training: backfill
# looks up a match in the newest local CSV, and without 2627 the newest was
# 2025/26, so no fixture played this season could be found at all.
# football-data publishes a season file from its first matchday; a code that
# isn't out yet 404s and is skipped, so listing it early is safe.
COMMON_SEASONS = ["1415", "1516", "1617", "1718", "1819", "1920",
                  "2021", "2122", "2223", "2324", "2425", "2526", "2627"]


LEAGUES: dict[str, dict] = {
    "E0": {
        "name": "Premier League",
        "country": "England",
        "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 20,
    },
    "SP1": {
        "name": "La Liga",
        "country": "Spain",
        "flag": "🇪🇸",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 20,
    },
    "D1": {
        "name": "Bundesliga",
        "country": "Germany",
        "flag": "🇩🇪",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 18,
    },
    "I1": {
        "name": "Serie A",
        "country": "Italy",
        "flag": "🇮🇹",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 20,
    },
    "F1": {
        "name": "Ligue 1",
        "country": "France",
        "flag": "🇫🇷",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 20,
    },
    "N1": {
        "name": "Eredivisie",
        "country": "Netherlands",
        "flag": "🇳🇱",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 18,
    },
    "P1": {
        "name": "Primeira Liga",
        "country": "Portugal",
        "flag": "🇵🇹",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 18,
    },
    "E1": {
        "name": "EFL Championship",
        "country": "England",
        "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 24,
    },
    "SC0": {
        "name": "Scottish Premiership",
        "country": "Scotland",
        "flag": "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 12,
    },
    "B1": {
        "name": "Belgian Pro League",
        "country": "Belgium",
        "flag": "🇧🇪",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 18,
    },
    "T1": {
        "name": "Turkish Süper Lig",
        "country": "Turkey",
        "flag": "🇹🇷",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 20,
    },
    "MLS": {
        # football-data.co.uk/new/USA.csv — single file, all seasons combined.
        # Different column schema: Home/Away/HG/AG/Res instead of HomeTeam/…/FTR.
        "name": "MLS",
        "country": "USA",
        "flag": "🇺🇸",
        "seasons": [],   # ignored — MLS uses single-file download path
        "teams_per_season": 30,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/USA.csv",
    },
    # ---- Summer-in-season fill-in leagues (added Jul 2026) ----
    # All use the same single-file schema as MLS. Calendar-year seasons so
    # currently mid-competition and dropping fresh weekly picks even while
    # European domestic leagues are on pre-season.
    "BRA": {
        "name": "Brasileirão Série A",
        "country": "Brazil",
        "flag": "🇧🇷",
        "seasons": [],
        "teams_per_season": 20,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/BRA.csv",
    },
    "MEX": {
        "name": "Liga MX",
        "country": "Mexico",
        "flag": "🇲🇽",
        "seasons": [],
        "teams_per_season": 18,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/MEX.csv",
    },
    "ARG": {
        "name": "Argentine Primera División",
        "country": "Argentina",
        "flag": "🇦🇷",
        "seasons": [],
        "teams_per_season": 28,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/ARG.csv",
    },
    "JPN": {
        "name": "J1 League",
        "country": "Japan",
        "flag": "🇯🇵",
        "seasons": [],
        "teams_per_season": 20,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/JPN.csv",
    },
    "SWE": {
        "name": "Allsvenskan",
        "country": "Sweden",
        "flag": "🇸🇪",
        "seasons": [],
        "teams_per_season": 16,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/SWE.csv",
    },
    "NOR": {
        "name": "Eliteserien",
        "country": "Norway",
        "flag": "🇳🇴",
        "seasons": [],
        "teams_per_season": 16,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/NOR.csv",
    },
    "FIN": {
        "name": "Veikkausliiga",
        "country": "Finland",
        "flag": "🇫🇮",
        "seasons": [],
        # 12 clubs, and the season runs April-October like the other Nordics,
        # so it is in-season over the European summer break.
        "teams_per_season": 12,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/FIN.csv",
    },
    # ---- UEFA qualifier feeder leagues (added Jul 2026 for UELQ/UCLQ coverage) ----
    # These leagues supply teams that regularly appear in European qualifying rounds.
    # Adding them expands the cross-league Elo registry and unlocks predictions for
    # matches like Hearts vs Sturm Graz, Midtjylland vs Besiktas, Lech Poznan vs AGF.
    "POL": {
        "name": "Ekstraklasa",
        "country": "Poland",
        "flag": "🇵🇱",
        "seasons": [],
        "teams_per_season": 18,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/POL.csv",
    },
    "SWZ": {
        "name": "Swiss Super League",
        "country": "Switzerland",
        "flag": "🇨🇭",
        "seasons": [],
        "teams_per_season": 12,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/SWZ.csv",
    },
    "AUT": {
        "name": "Austrian Bundesliga",
        "country": "Austria",
        "flag": "🇦🇹",
        "seasons": [],
        "teams_per_season": 12,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/AUT.csv",
    },
    "DNK": {
        "name": "Danish Superliga",
        "country": "Denmark",
        "flag": "🇩🇰",
        "seasons": [],
        "teams_per_season": 12,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/DNK.csv",
    },
    "RUS": {
        "name": "Russian Premier League",
        "country": "Russia",
        "flag": "🇷🇺",
        "seasons": [],
        "teams_per_season": 16,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/RUS.csv",
    },
    "ROU": {
        "name": "SuperLiga Romaniei",
        "country": "Romania",
        "flag": "🇷🇴",
        "seasons": [],
        "teams_per_season": 16,
        "source": "new_leagues_single_file",
        "source_url": "https://www.football-data.co.uk/new/ROU.csv",
    },
    # --- Second- and third-tier European leagues ---
    # football-data.co.uk covers all English tiers down to Conference, plus the
    # second tiers of the big-5 European nations and Scotland's full pyramid.
    # Lower divisions have less bookmaker coverage so some edge/EV columns
    # will be sparser, but the base model (Elo + Poisson + xG proxy) trains
    # normally on them.
    "E2": {
        "name": "EFL League One",
        "country": "England",
        "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 24,
    },
    "E3": {
        "name": "EFL League Two",
        "country": "England",
        "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 24,
    },
    "EC": {
        "name": "National League",
        "country": "England",
        "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 24,
    },
    "D2": {
        "name": "2. Bundesliga",
        "country": "Germany",
        "flag": "🇩🇪",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 18,
    },
    "SP2": {
        "name": "Segunda División",
        "country": "Spain",
        "flag": "🇪🇸",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 22,
    },
    "I2": {
        "name": "Serie B",
        "country": "Italy",
        "flag": "🇮🇹",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 20,
    },
    "F2": {
        "name": "Ligue 2",
        "country": "France",
        "flag": "🇫🇷",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 20,
    },
    "SC1": {
        "name": "Scottish Championship",
        "country": "Scotland",
        "flag": "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 10,
    },
    "SC2": {
        "name": "Scottish League One",
        "country": "Scotland",
        "flag": "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 10,
    },
    "SC3": {
        "name": "Scottish League Two",
        "country": "Scotland",
        "flag": "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
        "seasons": COMMON_SEASONS,
        "teams_per_season": 10,
    },
}

DEFAULT_LEAGUE = "E0"


def league_info(code: str) -> dict:
    if code not in LEAGUES:
        raise KeyError(f"Unknown league '{code}'. Options: {list(LEAGUES)}")
    return LEAGUES[code]


def league_data_dir(code: str, root: Path) -> Path:
    return root / "data" / code


def league_models_dir(code: str, root: Path) -> Path:
    return root / "models" / code


def all_codes() -> list[str]:
    return list(LEAGUES.keys())
