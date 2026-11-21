"""Check a member's own bookmaker slip against the model.

Slip Scan reads a screenshot into legs and the member corrects them. This
module answers the question that comes next: what does BankerAI's model think
each of those selections is worth? For every leg it

  1. finds the fixture in BankerAI's upcoming schedule (league, both teams,
     home and away the right way round),
  2. turns the bookmaker's market and selection text into one of the model's
     own market keys ("Over 2.5", "GG", "1X", "1 & GG", ...), and
  3. reads the model's probability for that key.

Anything it cannot do honestly it says so, leg by leg, rather than guessing:
a team it cannot match, a match that is not on the schedule, a market the
model does not price. A guessed probability is worse than none, because the
member will bet on it.

Nothing here is a published pick. Slip legs are the member's personal data:
they are never written to picks_history and never touch the Track Record.
"""
from __future__ import annotations

import csv
import math
import re
import time
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

CLUB_ROOT = Path(__file__).resolve().parents[1] / "club"

#: How far ahead a slip leg may be. Bookmaker slips are for this week.
FIXTURE_HORIZON_DAYS = 21


# ---------------------------------------------------------------------------
# Text normalisation
# ---------------------------------------------------------------------------
def _fold(text: str) -> str:
    """Casefold, strip accents, turn separators into words."""
    s = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode()
    s = s.lower().replace("/", " or ").replace("&", " & ").replace("+", " +")
    s = re.sub(r"[^a-z0-9.+\-&: ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _sub_teams(text: str, home_names: list[str], away_names: list[str]) -> str:
    """Replace team names in a selection with the words `home` / `away`."""
    out = f" {text} "
    for word, names in (("home", home_names), ("away", away_names)):
        for name in sorted({_fold(n) for n in names if n}, key=len, reverse=True):
            if len(name) < 3:
                continue
            out = re.sub(rf"(?<![a-z0-9]){re.escape(name)}(?![a-z0-9])", f" {word} ", out)
    out = out.replace(" home team ", " home ").replace(" away team ", " away ")
    return re.sub(r"\s+", " ", out).strip()


# ---------------------------------------------------------------------------
# Market parsing
# ---------------------------------------------------------------------------
_HOME = r"(?:1|home|home win|home to win|home wins|win home|w1)"
_DRAW = r"(?:x|draw|tie)"
_AWAY = r"(?:2|away|away win|away to win|away wins|win away|w2)"

GOAL_LINES = {"1.5": "1_5", "2.5": "2_5", "3.5": "3_5"}
TEAM_GOAL_LINES = {"0.5": "0_5", "1.5": "1_5", "2.5": "2_5"}
CORNER_LINES = {"8.5": "8_5", "9.5": "9_5", "10.5": "10_5"}
CARD_LINES = {"3.5": "3_5", "4.5": "4_5"}


@dataclass
class ParsedSelection:
    key: str | None
    reason: str | None = None


def _result(text: str) -> str | None:
    t = text.strip()
    if re.fullmatch(_HOME, t):
        return "home"
    if re.fullmatch(_DRAW, t):
        return "draw"
    if re.fullmatch(_AWAY, t):
        return "away"
    return None


def _double_chance(text: str) -> str | None:
    t = text.replace(" ", "")
    if t in {"1x", "x1", "homeordraw", "draworhome", "1orx", "xor1"}:
        return "1x"
    if t in {"x2", "2x", "draworaway", "awayordraw", "xor2", "2orx"}:
        return "x2"
    if t in {"12", "21", "homeoraway", "awayorhome", "1or2", "2or1"}:
        return "12"
    return None


def _over_under(text: str) -> tuple[str, str] | None:
    m = re.search(r"\b(over|under|o|u)\s*\(?\s*(\d+(?:\.\d+)?)\s*\)?", text)
    if not m:
        return None
    side = "over" if m.group(1) in {"over", "o"} else "under"
    return side, m.group(2)


def _ou_pick(selection: str, market: str) -> tuple[str, str] | None:
    """Over/under side and line for a leg.

    Bookmakers often put the line in the market ("Over/Under 2.5") and only
    the side in the selection ("Over"). Reading the joined text instead found
    "under 2.5" inside "over or under 2.5" and priced an Over pick as Under:
    caught live on 21 Nov 2026 on a scanned Feyenoord v Excelsior leg. The side
    must come from the selection; only the line may come from the market.
    """
    ou = _over_under(selection)
    if ou:
        return ou
    side = re.search(r"\b(over|under)\b", selection)
    line = re.search(r"(\d+\.\d+)", market) or re.search(r"\b(\d+)\b", market)
    if side and line:
        return side.group(1), line.group(1)
    return None


def _btts(text: str, market: str) -> str | None:
    t = text.strip()
    if t in {"gg", "g g", "both teams to score", "btts yes", "both to score", "goal goal"}:
        return "gg"
    if t in {"ng", "n g", "no goal", "btts no", "not both teams to score"}:
        return "ng"
    btts_market = re.search(r"both teams|btts|\bgg\b|\bng\b|goal goal|gg or ng", market)
    if btts_market and t in {"yes", "y"}:
        return "gg"
    if btts_market and t in {"no", "n"}:
        return "ng"
    return None


def _goals_part(text: str, market: str) -> str | None:
    """A goals-side token for combos: gg, ng, over_2_5, under_3_5..."""
    b = _btts(text, market)
    if b:
        return b
    ou = _over_under(text)
    if ou and ou[1] in GOAL_LINES:
        return f"{ou[0]}_{GOAL_LINES[ou[1]]}"
    return None


def parse_selection(market: str, selection: str,
                    home_names: list[str], away_names: list[str]) -> ParsedSelection:
    """Map bookmaker text to a model market key, or say why it cannot."""
    m = _sub_teams(_fold(market), home_names, away_names)
    s = _sub_teams(_fold(selection), home_names, away_names)
    both = f"{m} {s}"

    # A scoreline is never a result: "2:1" must not be read as "12".
    if re.search(r"correct score|exact score|scoreline|multiscore", m) or re.fullmatch(r"\d+\s*[:\-]\s*\d+", s):
        return ParsedSelection(None, "Correct-score picks aren't checked here. Diamond members see the "
                                     "full scoreline grid in Match Predictor.")

    # Result-and-goals combinations: "1 & GG", "1X & Over 1.5", "GG & Over 2.5".
    parts = [p.strip() for p in re.split(r"\s(?:&|and)\s", s) if p.strip()]
    if len(parts) == 2:
        a, b = parts
        res = _double_chance(a) or _result(a)
        goals = _goals_part(b, m)
        if res is None and goals is None:
            res, goals = _double_chance(b) or _result(b), _goals_part(a, m)
        if res and goals:
            key = f"dc_{res}_and_{goals}" if res in {"1x", "x2", "12"} else f"{res}_and_{goals}"
            return ParsedSelection(key)
        g1, g2 = _goals_part(a, m), _goals_part(b, m)
        if g1 in {"gg", "ng"} and g2 and g2.startswith(("over", "under")):
            return ParsedSelection(f"{g1}_and_{g2}")
        return ParsedSelection(None, "This combination isn't one the model prices.")

    if re.search(r"half time.*full time|ht.?ft|half.?time or full.?time", both):
        return ParsedSelection(None, "Half-time/full-time doubles aren't modelled.")
    if re.search(r"half time|halftime|1st half|first half|\bht\b|2nd half|second half", m):
        if re.search(r"2nd half|second half", m):
            return ParsedSelection(None, "Second-half markets aren't modelled.")
        res = _result(s)
        if res:
            return ParsedSelection(f"ht_{res}")
        return ParsedSelection(None, "Only the half-time result is modelled for the first half.")

    if "corner" in both:
        ou = _ou_pick(s, m)
        if ou and ou[1] in CORNER_LINES:
            return ParsedSelection(f"corners_{ou[0]}_{CORNER_LINES[ou[1]]}")
        return ParsedSelection(None, "Only total corners over/under 8.5, 9.5 and 10.5 are modelled.")
    if "card" in both or "booking" in both:
        ou = _ou_pick(s, m)
        if ou and ou[1] in CARD_LINES:
            return ParsedSelection(f"cards_{ou[0]}_{CARD_LINES[ou[1]]}")
        return ParsedSelection(None, "Only total cards over/under 3.5 and 4.5 are modelled.")

    team_side = re.search(r"\b(home|away)\b", m)
    ou = _ou_pick(s, m)
    if team_side and ou and re.search(r"goal|total|over|under", m):
        side = team_side.group(1)
        if ou[1] in TEAM_GOAL_LINES:
            return ParsedSelection(f"{side}_{ou[0]}_{TEAM_GOAL_LINES[ou[1]]}")
        return ParsedSelection(None, "Team goals are modelled at 0.5, 1.5 and 2.5 only.")

    btts = _btts(s, m)
    if btts:
        return ParsedSelection("btts_yes" if btts == "gg" else "btts_no")

    if ou:
        if ou[1] in GOAL_LINES:
            return ParsedSelection(f"{ou[0]}_{GOAL_LINES[ou[1]]}")
        return ParsedSelection(None, f"Over/Under {ou[1]} isn't modelled (1.5, 2.5 and 3.5 are).")

    if re.search(r"draw no bet|\bdnb\b", m):
        res = _result(s)
        if res in {"home", "away"}:
            return ParsedSelection(f"dnb_{res}")
        return ParsedSelection(None, "Draw No Bet needs a team.")

    if re.search(r"handicap|\bah\b|asian", m):
        if re.search(r"\d+\s*:\s*\d+", s):
            return ParsedSelection(None, "European (3-way) handicaps aren't modelled.")
        side = re.search(r"\b(home|away|1|2)\b", s)
        line = re.search(r"([+-])\s*(\d+(?:\.\d+)?)", s)
        if side and line:
            who = "home" if side.group(1) in {"home", "1"} else "away"
            value = float(line.group(2))
            if value == 0:
                return ParsedSelection(f"dnb_{who}")
            if value == 0.5:
                return ParsedSelection(f"ah_{who}_{'plus' if line.group(1) == '+' else 'minus'}_0_5")
        return ParsedSelection(None, "Only handicaps of 0 and ±0.5 are modelled.")

    dc = _double_chance(s)
    if dc or "double chance" in m:
        if dc:
            return ParsedSelection(f"dc_{dc}")
        return ParsedSelection(None, "Couldn't read which double chance this is.")

    res = _result(s)
    if res:
        return ParsedSelection({"home": "p_home", "draw": "p_draw", "away": "p_away"}[res])

    return ParsedSelection(None, "This market isn't one the model prices.")


def selection_label(key: str, home: str, away: str) -> str:
    """Plain-English name for a model market key."""
    names = {"home": home, "away": away, "draw": "Draw"}
    goals = {"gg": "both teams score", "ng": "not both teams score"}
    for side in ("over", "under"):
        for line, k in GOAL_LINES.items():
            goals[f"{side}_{k}"] = f"{side} {line} goals"
    dc = {"1x": f"{home} or draw", "x2": f"draw or {away}", "12": f"{home} or {away}"}
    fixed = {
        "p_home": f"{home} to win", "p_draw": "Draw", "p_away": f"{away} to win",
        "btts_yes": "Both teams to score", "btts_no": "Not both teams to score",
        "dnb_home": f"{home} (draw no bet)", "dnb_away": f"{away} (draw no bet)",
        "ah_home_plus_0_5": f"{home} +0.5", "ah_home_minus_0_5": f"{home} -0.5",
        "ah_away_plus_0_5": f"{away} +0.5", "ah_away_minus_0_5": f"{away} -0.5",
        "ht_home": f"{home} winning at half-time", "ht_draw": "Level at half-time",
        "ht_away": f"{away} winning at half-time",
    }
    if key in fixed:
        return fixed[key]
    if key.startswith("dc_") and "_and_" not in key:
        return f"{dc[key[3:]]} (double chance)"
    if "_and_" in key:
        left, right = key.split("_and_", 1)
        left_label = dc[left[3:]] if left.startswith("dc_") else goals.get(left) or (
            f"{names[left]} to win" if left in {"home", "away"} else "Draw")
        return f"{left_label} & {goals.get(right, right.replace('_', ' '))}"
    m = re.fullmatch(r"(home|away)_(over|under)_(\d)_(\d)", key)
    if m:
        return f"{names[m.group(1)]} {m.group(2)} {m.group(3)}.{m.group(4)} goals"
    m = re.fullmatch(r"(over|under)_(\d+)_(\d)", key)
    if m:
        return f"{m.group(1).title()} {m.group(2)}.{m.group(3)} goals"
    m = re.fullmatch(r"(corners|cards)_(over|under)_(\d+)_(\d)", key)
    if m:
        return f"{m.group(1).title()} {m.group(2)} {m.group(3)}.{m.group(4)}"
    return key.replace("_", " ")


# ---------------------------------------------------------------------------
# Fixture matching
# ---------------------------------------------------------------------------
@dataclass
class Fixture:
    league: str
    home: str
    away: str
    kickoff: str
    names_home: list[str] = field(default_factory=list)
    names_away: list[str] = field(default_factory=list)
    elo_only: bool = False


_CACHE: dict[str, tuple[float, list[Fixture]]] = {}
_CACHE_SECONDS = 600

#: Words bookmakers add to club names that BankerAI's names leave out.
_CLUB_FORM = {
    "fc", "cf", "afc", "sc", "ac", "as", "ss", "ssc", "us", "rc", "cd", "ud", "sd",
    "ogc", "osc", "rcd", "sv", "vfb", "vfl", "tsg", "fk", "sk", "bk", "if", "aik",
    "calcio", "club", "de", "cp", "sl", "kv", "krc", "rsc", "1", "the",
}
_TOKEN_FIXES = {"utd": "united", "st.": "st", "saint": "st"}

#: Bookmaker spellings that share no word with BankerAI's name.
BOOKMAKER_ALIASES: dict[str, str] = {
    "wolverhampton": "Wolves",
    "wolverhampton wanderers": "Wolves",
    "nottingham forest": "Nott'm Forest",
    "nottingham": "Nott'm Forest",
    "sheffield wednesday": "Sheffield Weds",
    "manchester united": "Man United",
    "manchester city": "Man City",
    "paris saint germain": "Paris SG",
    "psg": "Paris SG",
    "inter milan": "Inter",
    "internazionale": "Inter",
    "ac milan": "Milan",
    "atletico madrid": "Ath Madrid",
    "athletic bilbao": "Ath Bilbao",
    "real betis": "Betis",
    "spurs": "Tottenham",
}


def _tokens(name: str) -> frozenset[str]:
    words = [_TOKEN_FIXES.get(w, w) for w in _fold(name).replace("-", " ").split()]
    return frozenset(w.rstrip(".") for w in words if w and w.rstrip(".") not in _CLUB_FORM)


def _loose(name: str) -> str:
    return " ".join(sorted(_tokens(name)))
def _domestic_fixtures(code: str, now: datetime) -> list[Fixture]:
    from club.leagues import league_data_dir

    path = league_data_dir(code, CLUB_ROOT) / "fixtures.csv"
    if not path.exists():
        return []
    horizon = now + timedelta(days=FIXTURE_HORIZON_DAYS)
    out: list[Fixture] = []
    with path.open(newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if str(row.get("Predictable", "True")).strip().lower() == "false":
                continue
            try:
                when = datetime.fromisoformat(str(row["Date"]).replace("Z", "+00:00"))
            except (KeyError, ValueError):
                continue
            if when.tzinfo is None:
                when = when.replace(tzinfo=timezone.utc)
            # A date with no kickoff time sits at midnight: keep it all day.
            if when < now - timedelta(hours=24) or when > horizon:
                continue
            out.append(Fixture(code, row["HomeTeam"], row["AwayTeam"], when.isoformat()))
    return out


def _uefa_fixtures(code: str) -> list[Fixture]:
    from club.cross_league import fetch_uefa_qualifier_fixtures

    try:
        rows = fetch_uefa_qualifier_fixtures(code, days_ahead=FIXTURE_HORIZON_DAYS)
    except Exception as exc:  # the feed is down: say so per leg, never crash the slip
        print(f"! [slip-check] {code} fixture feed failed: {type(exc).__name__}")
        return []
    return [Fixture(code, f["home"], f["away"], f["date"].isoformat(),
                    [f.get("home_display") or ""], [f.get("away_display") or ""], elo_only=True)
            for f in rows]


def league_fixtures(code: str, now: datetime | None = None) -> list[Fixture]:
    """Upcoming fixtures for one competition, cached for ten minutes."""
    from club.cross_league import UEFA_COMPS

    now = now or datetime.now(timezone.utc)
    hit = _CACHE.get(code)
    if hit and time.monotonic() - hit[0] < _CACHE_SECONDS:
        return hit[1]
    rows = _uefa_fixtures(code) if code in UEFA_COMPS else _domestic_fixtures(code, now)
    _CACHE[code] = (time.monotonic(), rows)
    return rows


def _team_score(slip_name: str, fixture_name: str, extra: list[str],
                aliases: dict[str, str]) -> int:
    """2 = same team by name or alias, 1 = one name's words inside the other's,
    0 = no match. A 1 is trusted only when exactly one fixture scores it."""
    if not slip_name:
        return 0
    if aliases.get(slip_name) == fixture_name:
        return 2
    if BOOKMAKER_ALIASES.get(" ".join(_fold(slip_name).replace("-", " ").split())) == fixture_name:
        return 2
    # ESPN's full names for this team (e.g. "Wolverhampton Wanderers").
    espn_names = [full for full, model in aliases.items() if model == fixture_name]
    candidates = [fixture_name, *[n for n in extra if n], *espn_names]
    slip = _tokens(slip_name)
    if not slip:
        return 0
    names = [_tokens(c) for c in candidates]
    if any(slip == n for n in names if n):
        return 2
    if any(n and (slip < n or n < slip) and max(len(w) for w in (slip & n) or {""}) >= 4
           for n in names):
        return 1
    return 0


@dataclass
class FixtureMatch:
    fixture: Fixture | None
    status: str
    message: str | None = None


def find_fixture(league_code: str | None, home: str, away: str,
                 now: datetime | None = None) -> FixtureMatch:
    """Find a slip leg's match in BankerAI's upcoming schedule."""
    from club.cross_league import UEFA_COMPS
    from club.fetch_fixtures import ESPN_TEAM_ALIASES
    from club.leagues import LEAGUES

    code = (league_code or "").strip().upper()
    if code and code not in LEAGUES and code not in UEFA_COMPS:
        return FixtureMatch(None, "competition_not_covered",
                            "BankerAI doesn't price this competition.")
    codes = [code] if code else list(LEAGUES)
    hits: list[tuple[int, Fixture]] = []
    reversed_hit: Fixture | None = None
    for c in codes:
        aliases = ESPN_TEAM_ALIASES.get(c, {})
        for fx in league_fixtures(c, now):
            score = min(_team_score(home, fx.home, fx.names_home, aliases),
                        _team_score(away, fx.away, fx.names_away, aliases))
            if score:
                hits.append((score, fx))
            elif min(_team_score(home, fx.away, fx.names_away, aliases),
                     _team_score(away, fx.home, fx.names_home, aliases)):
                reversed_hit = reversed_hit or fx
    if hits:
        best = max(score for score, _ in hits)
        top = [fx for score, fx in hits if score == best]
        if len(top) == 1:
            return FixtureMatch(top[0], "matched")
        return FixtureMatch(None, "ambiguous_team",
                            "More than one scheduled match fits these team names. "
                            "Add the competition or the full team names.")
    if reversed_hit:
        return FixtureMatch(None, "teams_reversed",
                            f"BankerAI has this as {reversed_hit.home} v {reversed_hit.away}. "
                            "Check home and away on the slip.")
    return FixtureMatch(None, "fixture_not_found",
                        "This match isn't in BankerAI's upcoming schedule. Check the team names "
                        "and the competition.")


# ---------------------------------------------------------------------------
# Probabilities
# ---------------------------------------------------------------------------
def model_probability(prediction: dict, key: str, elo_only: bool) -> float | None:
    h = float(prediction["p_home"])
    d = float(prediction["p_draw"])
    a = float(prediction["p_away"])
    derived = {
        "p_home": h, "p_draw": d, "p_away": a,
        "dc_1x": h + d, "dc_x2": d + a, "dc_12": h + a,
        "dnb_home": h / (h + a) if h + a else None,
        "dnb_away": a / (h + a) if h + a else None,
        "ah_home_minus_0_5": h, "ah_home_plus_0_5": h + d,
        "ah_away_minus_0_5": a, "ah_away_plus_0_5": a + d,
    }
    if key in derived:
        return derived[key]
    if elo_only:
        return None
    if key.startswith("ht_") and not prediction.get("ht_modelled"):
        return None
    value = prediction.get(key)
    if isinstance(value, (int, float)) and 0.0 < float(value) < 1.0:
        return float(value)
    return None


def summarise(legs: list[dict]) -> dict:
    """Combined figures for the slip, from the legs the model could price."""
    priced = [leg for leg in legs if leg.get("model_prob") is not None]
    odds = [leg["book_odds"] for leg in legs if leg.get("book_odds")]
    all_priced = bool(legs) and len(priced) == len(legs)
    model = math.prod(leg["model_prob"] for leg in priced) if priced else None
    book_total = math.prod(odds) if len(odds) == len(legs) and odds else None
    weakest = min(priced, key=lambda leg: leg["model_prob"]) if len(priced) > 1 else None
    fixtures = [leg.get("fixture_key") for leg in priced if leg.get("fixture_key")]
    return {
        "legs": len(legs),
        "priced_legs": len(priced),
        "all_priced": all_priced,
        # Only meaningful when every leg is priced: an unpriced leg can lose.
        "model_chance": model if all_priced else None,
        "model_chance_priced_legs": model,
        "book_total_odds": round(book_total, 2) if book_total else None,
        "book_implied_chance": (1 / book_total) if book_total else None,
        "model_fair_total_odds": round(1 / model, 2) if all_priced and model else None,
        "weakest_leg": weakest["index"] if weakest else None,
        "chance_without_weakest": (model / weakest["model_prob"]) if all_priced and weakest else None,
        # Two legs on one match are correlated; the product is then wrong.
        "same_match_legs": len(fixtures) != len(set(fixtures)),
    }
