"""The names people search for, for teams whose feed name is an abbreviation.

football-data.co.uk names clubs the way a results table does: "Man City",
"Ath Bilbao", "Ein Frankfurt", "M'gladbach". Those names are the keys of
every model, CSV and graded pick, and they must not change. But the public
match pages are titled and addressed by them, so the page answering
"manchester city vs fulham prediction" was called "Man City vs Fulham
Prediction" at /predictions/man-city-vs-fulham, and the one for "athletic
bilbao vs espanyol" was "Ath Bilbao vs Espanol".

This map is display only: titles, headings, URLs and structured data on the
public fixture pages. Model inputs, picks and grading keep the feed name.
Hand-written rather than derived from ESPN's names because ESPN's are not
always the searched form either ("Internazionale", "Athletic Club").

A name missing here is shown as the feed has it, which is right for most
clubs ("Arsenal", "Napoli", "Ajax"). Add an entry only where the feed name
is an abbreviation or a spelling nobody searches.
"""
from __future__ import annotations

SEARCH_NAMES: dict[str, str] = {
    # England
    "Man City": "Manchester City",
    "Man United": "Manchester United",
    "Nott'm Forest": "Nottingham Forest",
    "Sheffield Weds": "Sheffield Wednesday",
    "Peterboro": "Peterborough",
    "Bristol Rvs": "Bristol Rovers",
    "Milton Keynes Dons": "MK Dons",
    "Boston Utd": "Boston United",
    # Scotland
    "Inverness C": "Inverness Caledonian Thistle",
    "Raith Rvs": "Raith Rovers",
    # Spain
    "Ath Bilbao": "Athletic Bilbao",
    "Ath Madrid": "Atletico Madrid",
    "Espanol": "Espanyol",
    "Vallecano": "Rayo Vallecano",
    "Betis": "Real Betis",
    "Sociedad": "Real Sociedad",
    "Sociedad B": "Real Sociedad B",
    "Celta": "Celta Vigo",
    "Sp Gijon": "Sporting Gijon",
    "Oviedo": "Real Oviedo",
    "Valladolid": "Real Valladolid",
    # These keep the schedule feed's spelling, because their match pages were
    # published at those addresses before the names were matched to our data.
    "Santander": "Racing Santander",
    "La Coruna": "Deportivo",
    "Celta B": "RC Celta Fortuna",
    # Germany
    "Paderborn": "SC Paderborn 07",
    "Cottbus": "Energie Cottbus",
    "M'gladbach": "Borussia Monchengladbach",
    "Ein Frankfurt": "Eintracht Frankfurt",
    "Leverkusen": "Bayer Leverkusen",
    "Dortmund": "Borussia Dortmund",
    # Italy
    "Inter": "Inter Milan",
    "Milan": "AC Milan",
    "Verona": "Hellas Verona",
    # France
    "Paris SG": "PSG",
    "St Etienne": "Saint-Etienne",
    # Portugal
    "Sp Lisbon": "Sporting Lisbon",
    "Sp Braga": "Braga",
    "Guimaraes": "Vitoria Guimaraes",
    # Netherlands
    "For Sittard": "Fortuna Sittard",
    "Nijmegen": "NEC Nijmegen",
    "Den Haag": "ADO Den Haag",
    "Zwolle": "PEC Zwolle",
    # Belgium
    "St Truiden": "Sint-Truiden",
    "St. Gilloise": "Union Saint-Gilloise",
    "Waregem": "Zulte Waregem",
    # Turkey
    "Buyuksehyr": "Istanbul Basaksehir",
    "Goztep": "Goztepe",
    "Amedspor": "Amed SFK",
    # Austria
    "SK Rapid": "Rapid Vienna",
    "A. Lustenau": "Austria Lustenau",
    # Romania
    "Univ. Craiova": "Universitatea Craiova",
    # Argentina. The fixture feed (ESPN) names this club in full and its
    # pages were addressed that way; the results feed abbreviates it, so once
    # its fixtures ran out /predictions/team/independiente-rivadavia found no
    # results and 404'd (Search Console, 9 Dec 2026), and its result pages
    # moved to ind-rivadavia-vs-... away from their preview URLs.
    "Ind. Rivadavia": "Independiente Rivadavia",
    # Mexico
    "Atl. San Luis": "Atletico San Luis",
    # Brazil
    "Athletico-PR": "Athletico Paranaense",
    "Atletico-MG": "Atletico Mineiro",
    "Flamengo RJ": "Flamengo",
    "Botafogo RJ": "Botafogo",
    "Chapecoense-SC": "Chapecoense",
}


def display_name(team: str) -> str:
    """The searched name for a feed team name; the feed name if none is set."""
    return SEARCH_NAMES.get(team, team)


def display_selection(selection: str, home: str, away: str) -> str:
    """A pick's selection ("Buyuksehyr or Draw") with the two clubs' feed
    names swapped for their display names ("Istanbul Basaksehir or Draw"),
    so a published pick reads the same as the fixture shown above it.

    Only the two clubs of that match are replaced, as whole names, longest
    first in one pass, so neither name can be rewritten inside the other."""
    import re
    names = {t: display_name(t) for t in (home, away) if t and display_name(t) != t}
    if not selection or not names:
        return selection
    pattern = "|".join(re.escape(t) for t in sorted(names, key=len, reverse=True))
    return re.sub(rf"(?<!\w)(?:{pattern})(?!\w)", lambda m: names[m.group(0)], selection)
