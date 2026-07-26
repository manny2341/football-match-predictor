"""
Export the current-season team ratings snapshot as JSON.

The web + mobile clients bundle `ratings-{code}.json` files under
`web/public/data/` and `mobile/data/`. This module produces those snapshots
from a league's raw CSVs by running the Elo + attack/defence loop to the end
and reading the final state of every team.

  python -m club.export_ratings --league SC0
  python -m club.export_ratings                  # all leagues
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

from club.leagues import LEAGUES, all_codes, league_data_dir, league_info
from club.build_features import (
    K_ELO, HOME_ADVANTAGE, K_ATTDEF, GLOBAL_LOG_MEAN, HOME_LOG_BOOST,
    load_raw,
)

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web" / "public" / "data"
MOBILE_DIR = ROOT / "mobile" / "data"


def compute_final_ratings(df: pd.DataFrame) -> dict[str, dict]:
    """Walk every match and read out the POST-final-match state per team."""
    elo: dict[str, float] = {}
    att: dict[str, float] = {}
    dfn: dict[str, float] = {}

    for row in df.itertuples(index=False):
        Rh = elo.setdefault(row.HomeTeam, 1500.0)
        Ra = elo.setdefault(row.AwayTeam, 1500.0)
        Eh = 1 / (1 + 10 ** ((Ra - Rh - HOME_ADVANTAGE) / 400))
        Sh = 1.0 if row.FTR == "H" else (0.5 if row.FTR == "D" else 0.0)
        margin = abs(row.FTHG - row.FTAG)
        k_adj = K_ELO * (1 + np.log1p(margin) / 3)
        elo[row.HomeTeam] = Rh + k_adj * (Sh - Eh)
        elo[row.AwayTeam] = Ra + k_adj * ((1 - Sh) - (1 - Eh))

        a_h = att.setdefault(row.HomeTeam, GLOBAL_LOG_MEAN)
        d_h = dfn.setdefault(row.HomeTeam, GLOBAL_LOG_MEAN)
        a_a = att.setdefault(row.AwayTeam, GLOBAL_LOG_MEAN)
        d_a = dfn.setdefault(row.AwayTeam, GLOBAL_LOG_MEAN)
        log_mu_h = a_h + d_a + HOME_LOG_BOOST
        log_mu_a = a_a + d_h
        obs_log_h = np.log(row.FTHG + 0.5)
        obs_log_a = np.log(row.FTAG + 0.5)
        att[row.HomeTeam] = a_h + K_ATTDEF * (obs_log_h - log_mu_h)
        dfn[row.AwayTeam] = d_a + K_ATTDEF * (obs_log_h - log_mu_h)
        att[row.AwayTeam] = a_a + K_ATTDEF * (obs_log_a - log_mu_a)
        dfn[row.HomeTeam] = d_h + K_ATTDEF * (obs_log_a - log_mu_a)

    return {
        team: {"elo": elo[team], "att": att[team], "def": dfn[team]}
        for team in elo
    }


def compute_last5(df: pd.DataFrame) -> dict[str, dict]:
    """For every team, compute gf5/ga5/pts5 across their last 5 matches."""
    home = df[["HomeTeam", "FTHG", "FTAG", "FTR"]].rename(
        columns={"HomeTeam": "team", "FTHG": "gf", "FTAG": "ga"}
    )
    home["points"] = home["FTR"].map({"H": 3, "D": 1, "A": 0})
    away = df[["AwayTeam", "FTHG", "FTAG", "FTR"]].rename(
        columns={"AwayTeam": "team", "FTAG": "gf", "FTHG": "ga"}
    )
    away["points"] = away["FTR"].map({"H": 0, "D": 1, "A": 3})
    log = pd.concat([home, away], ignore_index=True)
    log["date"] = df["Date"].tolist() + df["Date"].tolist()
    log = log.sort_values(["team", "date"])

    out: dict[str, dict] = {}
    for team, grp in log.groupby("team"):
        last5 = grp.tail(5)
        out[team] = {
            "gf5":  round(float(last5["gf"].mean()), 2),
            "ga5":  round(float(last5["ga"].mean()), 2),
            "pts5": round(float(last5["points"].mean()), 2),
        }
    return out


def teams_currently_playing(df: pd.DataFrame, current_season_seasons: int = 1) -> list[str]:
    """Return teams that appeared in the last `current_season_seasons` season(s).

    This filters out clubs that were relegated years ago so the UI only shows
    the active-season squad.
    """
    latest_season = df["season"].iloc[-1]
    current = df[df["season"] == latest_season]
    teams = sorted(set(current["HomeTeam"]).union(current["AwayTeam"]))
    return teams


def build_league_snapshot(code: str) -> None:
    info = league_info(code)
    print(f"\n=== {info['flag']} {info['name']} ({code}) ===")
    df = load_raw(code)
    ratings = compute_final_ratings(df)
    last5 = compute_last5(df)
    active = teams_currently_playing(df)

    payload = {
        "league": code,
        "teams": {
            team: {
                "elo":  round(ratings[team]["elo"], 3),
                "att":  round(ratings[team]["att"], 6),
                "def":  round(ratings[team]["def"], 6),
                "gf5":  last5.get(team, {}).get("gf5", 1.3),
                "ga5":  last5.get(team, {}).get("ga5", 1.3),
                "pts5": last5.get(team, {}).get("pts5", 1.3),
            }
            for team in active
            if team in ratings
        },
    }

    for out_dir in (WEB_DIR, MOBILE_DIR):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = out_dir / f"ratings-{code}.json"
        out.write_text(json.dumps(payload, indent=2))
        print(f"  → wrote {out.relative_to(ROOT)} ({len(payload['teams'])} teams)")

    teams_out = {WEB_DIR: WEB_DIR / f"teams-{code}.json",
                 MOBILE_DIR: MOBILE_DIR / f"teams-{code}.json"}
    for out_dir, path in teams_out.items():
        path.write_text(json.dumps(active, indent=2))
        print(f"  → wrote {path.relative_to(ROOT)}")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--league", default=None)
    args = p.parse_args()
    codes = [args.league] if args.league else all_codes()
    for c in codes:
        try:
            build_league_snapshot(c)
        except FileNotFoundError as e:
            print(f"  ! {c}: {e}")


if __name__ == "__main__":
    main()
