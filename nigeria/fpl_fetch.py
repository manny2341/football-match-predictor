"""
Fetch Fantasy Premier League API — free, no auth, unlimited-ish.

Produces two JSON files for the frontend:
  · web/public/data/fpl-injuries.json  — player status per EPL team
  · web/public/data/fpl-scorers.json   — goalscorer rate model per player

The FPL API updates several times per week during the season. Off-season it
returns the previous season's static snapshot which is still fine for the
prototype demo.

Endpoint: https://fantasy.premierleague.com/api/bootstrap-static/
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
WEB_OUT = ROOT / "web" / "public" / "data"
MOBILE_OUT = ROOT / "mobile" / "data"

FPL_URL = "https://fantasy.premierleague.com/api/bootstrap-static/"

# Map FPL status → our clean label
STATUS_MAP = {
    "a": ("available", "Available",  0),
    "d": ("doubtful",  "Doubtful",   1),
    "i": ("injured",   "Injured",    2),
    "s": ("suspended", "Suspended",  2),
    "u": ("unavailable", "Unavailable", 2),
    "n": ("news",      "News",       1),
}

# Map FPL element_type → position
POS = {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}

# EPL team-name aliases so we match our model's naming
NAME_ALIAS = {
    "Man Utd":         "Man United",
    "Manchester Utd":  "Man United",
    "Manchester United": "Man United",
    "Manchester City": "Man City",
    "Newcastle Utd":   "Newcastle",
    "Spurs":            "Tottenham",
    "Wolverhampton":    "Wolves",
    "Wolverhampton Wanderers": "Wolves",
    "Nott'm Forest":    "Nott'm Forest",
    "Nottingham Forest": "Nott'm Forest",
    "Sheffield United": "Sheffield United",
    "Sheffield Utd":    "Sheffield United",
    "Brighton":         "Brighton",
    "Brighton & Hove Albion": "Brighton",
}


def normalise_team(name: str) -> str:
    name = name.strip()
    return NAME_ALIAS.get(name, name)


def fetch_bootstrap() -> dict:
    r = requests.get(FPL_URL, timeout=30)
    r.raise_for_status()
    return r.json()


def build_injuries(data: dict) -> dict:
    """Return {team: [ {name, position, status, news, chance_of_playing}, … ]}."""
    teams_by_id = {t["id"]: normalise_team(t["name"]) for t in data["teams"]}
    injuries: dict[str, list[dict]] = {}

    for el in data["elements"]:
        status_code = el["status"]
        # Only surface non-available players
        if status_code == "a":
            continue
        entry = STATUS_MAP.get(status_code, ("unknown", "Unknown", 1))
        team_name = teams_by_id.get(el["team"])
        if not team_name:
            continue
        news = (el.get("news") or "").strip()
        item = {
            "name": el.get("web_name") or f"{el.get('first_name','')} {el.get('second_name','')}".strip(),
            "position": POS.get(el.get("element_type"), "?"),
            "status": entry[0],
            "status_label": entry[1],
            "severity": entry[2],                   # 0 available, 1 doubt, 2 out
            "news": news or entry[1],
            "chance_of_playing": el.get("chance_of_playing_next_round"),
            "goals": el.get("goals_scored", 0),
            "minutes": el.get("minutes", 0),
        }
        injuries.setdefault(team_name, []).append(item)

    # Sort each team's list by severity (worst first) then name
    for team in injuries:
        injuries[team].sort(key=lambda x: (-x["severity"], x["name"]))
    return injuries


def build_scorers(data: dict) -> dict:
    """
    Return {team: [ {name, goals_per_90, penalty_taker, expected_min, ...}, … ]}
    sorted by expected goals-per-90.
    """
    teams_by_id = {t["id"]: normalise_team(t["name"]) for t in data["teams"]}
    scorers: dict[str, list[dict]] = {}

    for el in data["elements"]:
        # Skip goalkeepers — they don't score enough to be interesting here
        if el["element_type"] == 1:
            continue
        minutes = el.get("minutes", 0)
        if minutes < 90:
            continue
        goals = el.get("goals_scored", 0)
        # Goals per 90 — the core input to our Poisson goalscorer model
        gpm = goals / minutes if minutes else 0
        goals_per_90 = gpm * 90

        team_name = teams_by_id.get(el["team"])
        if not team_name:
            continue
        entry = {
            "name": el.get("web_name") or f"{el.get('first_name','')} {el.get('second_name','')}".strip(),
            "position": POS.get(el.get("element_type"), "?"),
            "goals": goals,
            "minutes": minutes,
            "goals_per_90": round(goals_per_90, 3),
            "penalty_taker": bool(el.get("penalties_order") and el["penalties_order"] <= 1),
            "expected_minutes": min(90, round(minutes / max(1, el.get("starts", 1) or 1))),
            "status": el.get("status", "a"),
        }
        scorers.setdefault(team_name, []).append(entry)

    for team in scorers:
        scorers[team].sort(key=lambda x: -x["goals_per_90"])
        scorers[team] = scorers[team][:6]     # keep top 6 per team
    return scorers


def main() -> None:
    print("→ Fetching FPL bootstrap-static…")
    data = fetch_bootstrap()
    print(f"  {len(data.get('elements', []))} players, {len(data.get('teams', []))} teams")

    injuries = build_injuries(data)
    scorers = build_scorers(data)

    print(f"→ Teams with injuries/news: {sum(1 for v in injuries.values() if v)}")
    print(f"→ Teams with scoring model: {sum(1 for v in scorers.values() if v)}")

    # `updated` used to be assigned data["total_players"] — which is not a
    # player count at all. FPL reports the number of registered FANTASY
    # MANAGERS there (~10.7 million), so the field read as a timestamp
    # rendered as 1970, and later, republished under the name "total_players",
    # it claimed the Premier League fields ten million footballers.
    # `updated` is real ISO-8601 UTC, and the count below is the only number
    # this file is actually about: how many players are unavailable.
    fetched_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    unavailable = sum(len(v) for v in injuries.values())

    for out_dir in (WEB_OUT, MOBILE_OUT):
        out_dir.mkdir(parents=True, exist_ok=True)
        with open(out_dir / "fpl-injuries.json", "w") as f:
            json.dump({"updated": fetched_at,
                       "unavailable_players": unavailable,
                       "source": "Fantasy Premier League API (EPL clubs only)",
                       "teams": injuries}, f, indent=2)
        with open(out_dir / "fpl-scorers.json", "w") as f:
            json.dump({"updated": fetched_at, "teams": scorers}, f, indent=2)

    print(f"✓ Saved to {WEB_OUT} + {MOBILE_OUT}")


if __name__ == "__main__":
    main()
