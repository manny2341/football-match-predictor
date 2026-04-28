"""
Load 10 EPL seasons, engineer leak-free features, save processed dataset.

Features (all computed from data PRIOR to the target match):
  - Elo ratings (home, away, diff) — single strongest predictor
  - Rolling form (last 5/10): goals for/against, points per game
  - Days rest (each team)
  - Head-to-head: average home-team points across last meetings
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
OUT = ROOT / "data" / "processed.parquet"

SEASONS = ["1415", "1516", "1617", "1718", "1819", "1920", "2021", "2122", "2223", "2324"]


def load_raw() -> pd.DataFrame:
    frames = []
    for s in SEASONS:
        df = pd.read_csv(DATA_DIR / f"E0_{s}.csv", encoding="latin-1")
        df["season"] = f"20{s[:2]}-20{s[2:]}"
        frames.append(df)
    df = pd.concat(frames, ignore_index=True)
    df["Date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce")
    df = df.dropna(subset=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"])
    df = df.sort_values("Date").reset_index(drop=True)
    return df


def add_elo(df: pd.DataFrame, k: int = 20, ha: int = 65) -> pd.DataFrame:
    elo: dict[str, float] = {}
    home_pre, away_pre = [], []
    for _, row in df.iterrows():
        h, a, r = row["HomeTeam"], row["AwayTeam"], row["FTR"]
        Rh = elo.setdefault(h, 1500.0)
        Ra = elo.setdefault(a, 1500.0)
        home_pre.append(Rh)
        away_pre.append(Ra)
        Eh = 1 / (1 + 10 ** ((Ra - Rh - ha) / 400))
        Sh = 1.0 if r == "H" else (0.5 if r == "D" else 0.0)
        elo[h] = Rh + k * (Sh - Eh)
        elo[a] = Ra + k * ((1 - Sh) - (1 - Eh))
    df["home_elo"] = home_pre
    df["away_elo"] = away_pre
    df["elo_diff"] = df["home_elo"] - df["away_elo"]
    return df


def build_team_log(df: pd.DataFrame) -> pd.DataFrame:
    """Long-format per-team match history with rolling features."""
    home = df[["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]].rename(
        columns={"HomeTeam": "team", "AwayTeam": "opp", "FTHG": "gf", "FTAG": "ga"}
    )
    home["points"] = home["FTR"].map({"H": 3, "D": 1, "A": 0})
    away = df[["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]].rename(
        columns={"AwayTeam": "team", "HomeTeam": "opp", "FTAG": "gf", "FTHG": "ga"}
    )
    away["points"] = away["FTR"].map({"H": 0, "D": 1, "A": 3})

    log = pd.concat([home, away], ignore_index=True)
    log = log.sort_values(["team", "Date"]).reset_index(drop=True)

    grp = log.groupby("team", group_keys=False)
    for n in (5, 10):
        log[f"gf_last{n}"] = grp["gf"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"ga_last{n}"] = grp["ga"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"pts_last{n}"] = grp["points"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
    log["days_rest"] = grp["Date"].diff().dt.days.fillna(7).clip(upper=30)

    return log[[
        "Date", "team",
        "gf_last5", "ga_last5", "pts_last5",
        "gf_last10", "ga_last10", "pts_last10",
        "days_rest",
    ]]


def merge_team_features(df: pd.DataFrame, log: pd.DataFrame) -> pd.DataFrame:
    feature_cols = [c for c in log.columns if c not in ("Date", "team")]

    home = log.rename(columns={c: f"home_{c}" for c in feature_cols} | {"team": "HomeTeam"})
    df = df.merge(home, on=["Date", "HomeTeam"], how="left")

    away = log.rename(columns={c: f"away_{c}" for c in feature_cols} | {"team": "AwayTeam"})
    df = df.merge(away, on=["Date", "AwayTeam"], how="left")
    return df


def add_h2h(df: pd.DataFrame, n: int = 5) -> pd.DataFrame:
    """Avg points scored by current home team across last n meetings (any venue)."""
    h2h_vals = []
    history: dict[tuple, list] = {}
    for _, row in df.iterrows():
        h, a = row["HomeTeam"], row["AwayTeam"]
        key = tuple(sorted([h, a]))
        past = history.get(key, [])
        if past:
            normalised = []
            for p in past[-n:]:
                if p["home_team"] == h:
                    normalised.append(p["home_pts"])
                else:
                    # Flip: away points = 3-home_pts (or 1 if draw)
                    flipped = 1 if p["home_pts"] == 1 else (3 - p["home_pts"])
                    normalised.append(flipped)
            h2h_vals.append(float(np.mean(normalised)))
        else:
            h2h_vals.append(1.0)
        home_pts = 3 if row["FTR"] == "H" else (1 if row["FTR"] == "D" else 0)
        history.setdefault(key, []).append({"home_team": h, "home_pts": home_pts})
    df["h2h_home_pts"] = h2h_vals
    return df


def main() -> None:
    print("→ Loading 10 seasons of EPL data…")
    df = load_raw()
    print(f"  {len(df):,} matches, {df['Date'].min().date()} → {df['Date'].max().date()}")

    print("→ Computing Elo ratings…")
    df = add_elo(df)

    print("→ Computing per-team rolling form & rest days…")
    log = build_team_log(df)
    df = merge_team_features(df, log)

    print("→ Computing head-to-head…")
    df = add_h2h(df)

    # Differential / interaction features
    df["form_diff_pts5"] = df["home_pts_last5"] - df["away_pts_last5"]
    df["form_diff_gf5"] = df["home_gf_last5"] - df["away_gf_last5"]
    df["form_diff_ga5"] = df["home_ga_last5"] - df["away_ga_last5"]
    df["rest_diff"] = df["home_days_rest"] - df["away_days_rest"]

    df["target"] = df["FTR"].map({"H": 0, "D": 1, "A": 2})

    keep = [
        "Date", "season", "HomeTeam", "AwayTeam", "FTR", "target",
        "home_elo", "away_elo", "elo_diff",
        "home_gf_last5", "home_ga_last5", "home_pts_last5",
        "away_gf_last5", "away_ga_last5", "away_pts_last5",
        "home_gf_last10", "home_ga_last10", "home_pts_last10",
        "away_gf_last10", "away_ga_last10", "away_pts_last10",
        "home_days_rest", "away_days_rest", "rest_diff",
        "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
        "h2h_home_pts",
        "B365H", "B365D", "B365A",
    ]
    keep = [c for c in keep if c in df.columns]
    df = df[keep].dropna(subset=["home_pts_last5", "away_pts_last5"]).reset_index(drop=True)

    df.to_parquet(OUT, index=False)
    print(f"→ Saved {OUT.name} ({len(df):,} rows, {len(keep)} cols)")
    print(f"  Class balance: H={(df['target']==0).mean():.2%}  "
          f"D={(df['target']==1).mean():.2%}  A={(df['target']==2).mean():.2%}")


if __name__ == "__main__":
    main()
