"""Shared pieces for the X cards: club badges and percentages that add to 100.

Badges are our own drawing (a three-letter code on the club's colours), not a
crest: the ESPN crests were removed for licensing, and a crest is a trademark.
Colours and codes are keyed by the display name the posts use (club/display_names
plus the UEFA feed's spellings). A club missing here gets a neutral badge with a
code made from its name, so a new or lower-league side never breaks a card.
"""
from __future__ import annotations

import re
import unicodedata

# name: (code, main colour, ring colour or None)
BADGES: dict[str, tuple[str, str, str | None]] = {
    # England
    "Arsenal": ("ARS", "#EF0107", None),
    "Aston Villa": ("AVL", "#670E36", "#95BFE5"),
    "Bournemouth": ("BOU", "#DA291C", "#000000"),
    "Brentford": ("BRE", "#E30613", None),
    "Brighton": ("BHA", "#0057B8", "#FFFFFF"),
    "Burnley": ("BUR", "#6C1D45", "#99D6EA"),
    "Chelsea": ("CHE", "#034694", None),
    "Crystal Palace": ("CRY", "#1B458F", "#C4122E"),
    "Everton": ("EVE", "#003399", None),
    "Fulham": ("FUL", "#FFFFFF", "#000000"),
    "Leeds": ("LEE", "#FFFFFF", "#1D428A"),
    "Leicester": ("LEI", "#003090", None),
    "Liverpool": ("LIV", "#C8102E", None),
    "Manchester City": ("MCI", "#6CABDD", None),
    "Manchester United": ("MUN", "#DA291C", "#FBE122"),
    "Newcastle": ("NEW", "#241F20", "#FFFFFF"),
    "Nottingham Forest": ("NFO", "#DD0000", None),
    "Sunderland": ("SUN", "#EB172B", "#FFFFFF"),
    "Tottenham": ("TOT", "#132257", "#FFFFFF"),
    "West Ham": ("WHU", "#7A263A", "#1BB1E7"),
    "Wolves": ("WOL", "#FDB913", "#231F20"),
    "Ipswich": ("IPS", "#0044A9", None),
    "Southampton": ("SOU", "#D71920", "#FFFFFF"),
    "Birmingham": ("BIR", "#0E3B8C", None),
    "Blackburn": ("BLB", "#009EE0", "#FFFFFF"),
    "Bolton": ("BOL", "#FFFFFF", "#1B1F5E"),
    "Bristol City": ("BRC", "#E21A23", None),
    "Cardiff": ("CAR", "#0070B5", None),
    "Charlton": ("CHA", "#D4021D", None),
    "Coventry": ("COV", "#6CC5F0", None),
    "Derby": ("DER", "#FFFFFF", "#000000"),
    "Hull": ("HUL", "#F18A01", "#000000"),
    "Luton": ("LUT", "#F78F1E", "#002D62"),
    "Middlesbrough": ("MID", "#E11B22", None),
    "Millwall": ("MIL", "#001D5E", None),
    "Norwich": ("NOR", "#00A650", "#FFF200"),
    "Portsmouth": ("POM", "#001489", None),
    "Preston": ("PNE", "#FFFFFF", "#002D62"),
    "QPR": ("QPR", "#1D5BA4", "#FFFFFF"),
    "Sheffield United": ("SHU", "#EE2737", "#000000"),
    "Sheffield Wednesday": ("SHW", "#0E00F7", "#FFFFFF"),
    "Stoke": ("STK", "#E03A3E", "#FFFFFF"),
    "Swansea": ("SWA", "#FFFFFF", "#000000"),
    "Watford": ("WAT", "#FBEE23", "#ED2127"),
    "West Brom": ("WBA", "#122F67", "#FFFFFF"),
    "Wrexham": ("WRE", "#D71920", None),
    # Spain
    "Real Madrid": ("RMA", "#FFFFFF", "#FEBE10"),
    "Barcelona": ("BAR", "#A50044", "#004D98"),
    "Atletico Madrid": ("ATM", "#CB3524", "#272E61"),
    "Athletic Bilbao": ("ATH", "#EE2523", "#FFFFFF"),
    "Real Sociedad": ("RSO", "#0067B1", "#FFFFFF"),
    "Villarreal": ("VIL", "#FFE667", "#005187"),
    "Real Betis": ("BET", "#0BB363", "#FFFFFF"),
    "Sevilla": ("SEV", "#FFFFFF", "#D81920"),
    "Valencia": ("VAL", "#FFFFFF", "#EE3524"),
    "Celta Vigo": ("RCC", "#8AC3EE", None),
    "Girona": ("GIR", "#CD2534", "#FFFFFF"),
    "Osasuna": ("OSA", "#D91A21", "#0A346F"),
    "Getafe": ("GET", "#004FA3", None),
    "Mallorca": ("MLL", "#E20613", "#000000"),
    "Rayo Vallecano": ("RAY", "#FFFFFF", "#E53027"),
    "Espanyol": ("ESP", "#007FC8", "#FFFFFF"),
    "Alaves": ("ALA", "#0761AF", "#FFFFFF"),
    "Elche": ("ELC", "#FFFFFF", "#05642C"),
    "Levante": ("LEV", "#B4053F", "#004D98"),
    "Real Oviedo": ("OVI", "#0057A8", None),
    "Las Palmas": ("LPA", "#FFE400", "#0055A5"),
    "Leganes": ("LEG", "#0055A4", "#FFFFFF"),
    "Real Valladolid": ("VLL", "#5C2D91", "#FFFFFF"),
    # Italy
    "Inter Milan": ("INT", "#0068A8", "#000000"),
    "AC Milan": ("MIL", "#FB090B", "#000000"),
    "Juventus": ("JUV", "#000000", "#FFFFFF"),
    "Napoli": ("NAP", "#12A0D7", None),
    "Roma": ("ROM", "#8E1F2F", "#F0BC42"),
    "Lazio": ("LAZ", "#87D8F7", None),
    "Atalanta": ("ATA", "#1E71B8", "#000000"),
    "Fiorentina": ("FIO", "#482E92", None),
    "Bologna": ("BFC", "#1A2F48", "#A21C26"),
    "Torino": ("TOR", "#8A1E03", None),
    "Como": ("COM", "#1F5FAE", "#FFFFFF"),
    "Genoa": ("GEN", "#A6192E", "#002E5D"),
    "Udinese": ("UDI", "#000000", "#FFFFFF"),
    "Cagliari": ("CAG", "#A6192E", "#002350"),
    "Lecce": ("LEC", "#FFED00", "#D71920"),
    "Parma": ("PAR", "#FFD200", "#1B4DA0"),
    "Hellas Verona": ("VER", "#002F6C", "#FFD100"),
    "Sassuolo": ("SAS", "#00A752", "#000000"),
    "Cremonese": ("CRE", "#C8102E", "#9D9D9C"),
    "Pisa": ("PIS", "#0A1E3C", None),
    "Empoli": ("EMP", "#005BAC", None),
    "Monza": ("MON", "#E2001A", "#FFFFFF"),
    # Germany
    "Bayern Munich": ("FCB", "#DC052D", None),
    "Borussia Dortmund": ("BVB", "#FDE100", "#000000"),
    "Bayer Leverkusen": ("B04", "#E32221", "#000000"),
    "RB Leipzig": ("RBL", "#FFFFFF", "#DD0741"),
    "Eintracht Frankfurt": ("SGE", "#E1000F", "#000000"),
    "Stuttgart": ("VFB", "#FFFFFF", "#E32219"),
    "Freiburg": ("SCF", "#000000", "#E2001A"),
    "Wolfsburg": ("WOB", "#65B32E", "#FFFFFF"),
    "Borussia Monchengladbach": ("BMG", "#FFFFFF", "#000000"),
    "Werder Bremen": ("SVW", "#1D9053", "#FFFFFF"),
    "Union Berlin": ("FCU", "#EB1923", "#FFD900"),
    "Hoffenheim": ("TSG", "#1C63B7", "#FFFFFF"),
    "Mainz": ("M05", "#ED1C24", "#FFFFFF"),
    "Augsburg": ("FCA", "#BA3733", "#46714D"),
    "Heidenheim": ("FCH", "#E30613", "#003B79"),
    "St Pauli": ("STP", "#624839", "#FFFFFF"),
    "FC Koln": ("KOE", "#FFFFFF", "#ED1C24"),
    "Hamburg": ("HSV", "#FFFFFF", "#0A3F86"),
    "Bochum": ("BOC", "#005BA4", "#FFFFFF"),
    # France
    "PSG": ("PSG", "#004170", "#DA291C"),
    "Marseille": ("MAR", "#2FAEE0", "#FFFFFF"),
    "Monaco": ("ASM", "#E7182C", "#FFFFFF"),
    "Lyon": ("LYO", "#FFFFFF", "#DA0812"),
    "Lille": ("LIL", "#E01E13", "#20325F"),
    "Lens": ("RCL", "#FFE800", "#E20613"),
    "Nice": ("NIC", "#E30613", "#000000"),
    "Rennes": ("REN", "#E13327", "#000000"),
    "Strasbourg": ("STR", "#009FE3", "#FFFFFF"),
    "Nantes": ("NAN", "#FCD405", "#00813C"),
    "Brest": ("SB2", "#E30613", "#FFFFFF"),
    "Toulouse": ("TFC", "#5B2D8E", "#FFFFFF"),
    "Auxerre": ("AUX", "#FFFFFF", "#0069B4"),
    "Angers": ("ANG", "#FFFFFF", "#000000"),
    "Le Havre": ("HAC", "#00A6E4", "#002855"),
    "Lorient": ("LOR", "#F58113", "#000000"),
    "Metz": ("MET", "#8D1B3D", None),
    "Paris FC": ("PFC", "#233E7F", None),
    "Saint-Etienne": ("STE", "#00843D", "#FFFFFF"),
    # Elsewhere, the European regulars
    "Celtic": ("CEL", "#018749", "#FFFFFF"),
    "Rangers": ("RAN", "#1B458F", "#FFFFFF"),
    "Ajax": ("AJA", "#D2122E", "#FFFFFF"),
    "PSV Eindhoven": ("PSV", "#ED1C24", "#FFFFFF"),
    "Feyenoord": ("FEY", "#FF0000", "#000000"),
    "Benfica": ("BEN", "#E83030", None),
    "Porto": ("FCP", "#00428C", "#FFFFFF"),
    "Sporting Lisbon": ("SCP", "#008057", "#FFFFFF"),
    "Braga": ("SCB", "#E21B23", None),
    "Galatasaray": ("GAL", "#A90432", "#FDB912"),
    "Fenerbahce": ("FEN", "#002D72", "#FFED00"),
    "Besiktas": ("BJK", "#000000", "#FFFFFF"),
    "Club Brugge": ("BRU", "#0067CE", "#000000"),
}

# Other spellings that reach the cards: feed names, the UEFA feed, accents.
ALIASES = {
    "Man City": "Manchester City", "Man United": "Manchester United", "Nott'm Forest": "Nottingham Forest",
    "Ath Madrid": "Atletico Madrid", "Atlético Madrid": "Atletico Madrid", "Atletico de Madrid": "Atletico Madrid",
    "Ath Bilbao": "Athletic Bilbao", "Athletic Club": "Athletic Bilbao", "Betis": "Real Betis",
    "Sociedad": "Real Sociedad", "Celta": "Celta Vigo", "Vallecano": "Rayo Vallecano", "Espanol": "Espanyol",
    "Inter": "Inter Milan", "Internazionale": "Inter Milan", "Milan": "AC Milan", "Verona": "Hellas Verona",
    "Dortmund": "Borussia Dortmund", "Leverkusen": "Bayer Leverkusen", "Ein Frankfurt": "Eintracht Frankfurt",
    "M'gladbach": "Borussia Monchengladbach", "Bayern Munchen": "Bayern Munich", "Bayern München": "Bayern Munich",
    "Paris SG": "PSG", "Paris Saint-Germain": "PSG", "St Etienne": "Saint-Etienne", "PSV": "PSV Eindhoven",
    "Sp Lisbon": "Sporting Lisbon", "Sporting CP": "Sporting Lisbon", "Sp Braga": "Braga",
    "Tottenham Hotspur": "Tottenham", "Newcastle United": "Newcastle", "Brighton & Hove Albion": "Brighton",
    "Wolverhampton Wanderers": "Wolves", "West Ham United": "West Ham", "AFC Bournemouth": "Bournemouth",
}

NEUTRAL = ("#2A3332", "#3A4544")
_STOP = {"fc", "afc", "cf", "sc", "ac", "as", "ss", "us", "sv", "vfl", "vfb", "rc", "cd", "ud", "sd", "fk", "sk", "the"}


def _plain(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()


_INDEX = {_plain(k).lower(): k for k in BADGES}
_INDEX.update({_plain(k).lower(): v for k, v in ALIASES.items()})


def _code_from_name(name: str) -> str:
    words = [w for w in re.findall(r"[A-Za-z]+", _plain(name)) if w.lower() not in _STOP]
    if not words:
        return (_plain(name)[:3] or "?").upper()
    if len(words) > 1 and len(words[0]) < 4:
        return "".join(w[0] for w in words[:3]).upper()  # Go Ahead Eagles -> GAE
    return words[0][:3].upper()


def text_on(hex_col: str) -> str:
    r, g, b = (int(hex_col[i:i + 2], 16) for i in (1, 3, 5))
    return "#090C0C" if (0.299 * r + 0.587 * g + 0.114 * b) > 150 else "#FFFFFF"


def badge(name: str) -> dict:
    """{code, bg, fg, ring, known} for a club name, a neutral badge if unknown."""
    key = _INDEX.get(_plain(name).strip().lower())
    if key:
        code, bg, ring = BADGES[key]
        return {"code": code, "bg": bg, "fg": text_on(bg), "ring": ring or "rgba(255,255,255,.10)", "known": True}
    return {"code": _code_from_name(name), "bg": NEUTRAL[0], "fg": "#E4DDD3", "ring": NEUTRAL[1], "known": False}


# The shorter name a row has room for. The big match card keeps the full one.
SHORT = {
    "Manchester City": "Man City", "Manchester United": "Man United", "Nottingham Forest": "Nott'm Forest",
    "Borussia Monchengladbach": "Gladbach", "Borussia Dortmund": "Dortmund", "Bayer Leverkusen": "Leverkusen",
    "Eintracht Frankfurt": "Frankfurt", "Athletic Bilbao": "Athletic Club", "Sheffield Wednesday": "Sheff Wed",
    "Sheffield United": "Sheff Utd", "Paris Saint-Germain": "PSG", "Inverness Caledonian Thistle": "Inverness",
    "Universitatea Craiova": "U Craiova", "Istanbul Basaksehir": "Basaksehir",
}


def short(name: str) -> str:
    return SHORT.get(name, name)


def split100(*probs: float) -> list[int]:
    """Whole percentages that add up to exactly 100 (largest remainder).

    Rounding each of 0.255 / 0.222 / 0.523 on its own gives 26 + 22 + 53 = 101,
    which is what the 29 Nov Everton v Liverpool card showed.
    """
    total = sum(probs) or 1.0
    raw = [p * 100 / total for p in probs]
    out = [int(x) for x in raw]
    order = sorted(range(len(raw)), key=lambda i: raw[i] - out[i], reverse=True)
    for i in order[:100 - sum(out)]:
        out[i] += 1
    return out
