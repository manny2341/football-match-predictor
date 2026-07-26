"""
Engineer leak-free features from Premier League match data.

Uses the same core rating system as the WC module (Elo + attack/defence
Poisson) but adapted for club football:

  · Genuine home advantage — always applied (no "neutral" flag)
  · Constant K (all matches equal weight — no tournament weighting)
  · Rich per-match signals — shots, shots on target, corners, cards
  · xG proxy — shots-on-target-based rolling averages
  · Odds baseline — Bet365 implied probabilities as features

Outputs processed.parquet ready for epl.train.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
OUT = DATA / "processed.parquet"

SEASONS = ["1415", "1516", "1617", "1718", "1819", "1920",
           "2021", "2122", "2223", "2324", "2425", "2526"]

# Elo params
K_ELO = 20
HOME_ADVANTAGE = 65

# Attack/defence Poisson rating params
K_ATTDEF = 0.08
GLOBAL_LOG_MEAN = np.log(1.4)
HOME_LOG_BOOST = np.log(1.15)


# --- Loaders ------------------------------------------------------------------
def load_raw() -> pd.DataFrame:
    frames = []
    for s in SEASONS:
        path = DATA / f"E0_{s}.csv"
        if not path.exists():
            continue
        df = pd.read_csv(path, encoding="latin-1")
        df["season"] = f"20{s[:2]}-20{s[2:]}"
        frames.append(df)
    df = pd.concat(frames, ignore_index=True)
    df["Date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce")
    df = df.dropna(subset=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"])
    df = df.sort_values("Date").reset_index(drop=True)
    df["neutral"] = False  # no neutral EPL matches
    return df


# --- Elo ----------------------------------------------------------------------
def add_elo(df: pd.DataFrame) -> pd.DataFrame:
    elo: dict[str, float] = {}
    home_pre, away_pre = [], []
    for row in df.itertuples(index=False):
        Rh = elo.setdefault(row.HomeTeam, 1500.0)
        Ra = elo.setdefault(row.AwayTeam, 1500.0)
        home_pre.append(Rh)
        away_pre.append(Ra)

        Eh = 1 / (1 + 10 ** ((Ra - Rh - HOME_ADVANTAGE) / 400))
        Sh = 1.0 if row.FTR == "H" else (0.5 if row.FTR == "D" else 0.0)
        margin = abs(row.FTHG - row.FTAG)
        k_adj = K_ELO * (1 + np.log1p(margin) / 3)

        elo[row.HomeTeam] = Rh + k_adj * (Sh - Eh)
        elo[row.AwayTeam] = Ra + k_adj * ((1 - Sh) - (1 - Eh))

    df["home_elo"] = home_pre
    df["away_elo"] = away_pre
    df["elo_diff"] = df["home_elo"] - df["away_elo"]
    return df


# --- Attack / defence Poisson ratings ----------------------------------------
def add_attack_defence(df: pd.DataFrame) -> pd.DataFrame:
    att: dict[str, float] = {}
    dfn: dict[str, float] = {}
    ha_pre, hd_pre, aa_pre, ad_pre = [], [], [], []
    exp_h_pre, exp_a_pre = [], []

    for row in df.itertuples(index=False):
        a_h = att.setdefault(row.HomeTeam, GLOBAL_LOG_MEAN)
        d_h = dfn.setdefault(row.HomeTeam, GLOBAL_LOG_MEAN)
        a_a = att.setdefault(row.AwayTeam, GLOBAL_LOG_MEAN)
        d_a = dfn.setdefault(row.AwayTeam, GLOBAL_LOG_MEAN)

        ha_pre.append(a_h)
        hd_pre.append(d_h)
        aa_pre.append(a_a)
        ad_pre.append(d_a)

        log_mu_h = a_h + d_a + HOME_LOG_BOOST
        log_mu_a = a_a + d_h
        exp_h_pre.append(float(np.exp(log_mu_h)))
        exp_a_pre.append(float(np.exp(log_mu_a)))

        obs_log_h = np.log(row.FTHG + 0.5)
        obs_log_a = np.log(row.FTAG + 0.5)

        att[row.HomeTeam] = a_h + K_ATTDEF * (obs_log_h - log_mu_h)
        dfn[row.AwayTeam] = d_a + K_ATTDEF * (obs_log_h - log_mu_h)
        att[row.AwayTeam] = a_a + K_ATTDEF * (obs_log_a - log_mu_a)
        dfn[row.HomeTeam] = d_h + K_ATTDEF * (obs_log_a - log_mu_a)

    df["home_att"] = ha_pre
    df["home_def"] = hd_pre
    df["away_att"] = aa_pre
    df["away_def"] = ad_pre
    df["att_diff"] = df["home_att"] - df["away_att"]
    df["def_diff"] = df["home_def"] - df["away_def"]
    df["exp_goals_home"] = exp_h_pre
    df["exp_goals_away"] = exp_a_pre
    return df


# --- Team log: form, streaks, fatigue, xG proxy ------------------------------
def build_team_log(df: pd.DataFrame) -> pd.DataFrame:
    """Long-format per-team history with rolling features (all prior-to-match)."""
    base_cols = ["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]
    stat_cols = [c for c in ["HS", "AS", "HST", "AST", "HC", "AC"] if c in df.columns]
    keep_cols = base_cols + stat_cols

    home = df[keep_cols].rename(columns={
        "HomeTeam": "team", "AwayTeam": "opp",
        "FTHG": "gf", "FTAG": "ga",
        **({"HS": "sh", "AS": "sh_opp"} if "HS" in df.columns else {}),
        **({"HST": "sot", "AST": "sot_opp"} if "HST" in df.columns else {}),
        **({"HC": "corn", "AC": "corn_opp"} if "HC" in df.columns else {}),
    })
    home["points"] = home["FTR"].map({"H": 3, "D": 1, "A": 0})

    away = df[keep_cols].rename(columns={
        "AwayTeam": "team", "HomeTeam": "opp",
        "FTAG": "gf", "FTHG": "ga",
        **({"AS": "sh", "HS": "sh_opp"} if "AS" in df.columns else {}),
        **({"AST": "sot", "HST": "sot_opp"} if "AST" in df.columns else {}),
        **({"AC": "corn", "HC": "corn_opp"} if "AC" in df.columns else {}),
    })
    away["points"] = away["FTR"].map({"H": 0, "D": 1, "A": 3})

    log = pd.concat([home, away], ignore_index=True).sort_values(["team", "Date"])
    grp = log.groupby("team", group_keys=False)

    for n in (5, 10):
        log[f"gf_last{n}"] = grp["gf"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"ga_last{n}"] = grp["ga"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"pts_last{n}"] = grp["points"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())

    # xG proxy — rolling shots-on-target (attacking) and conceded (defensive)
    if "sot" in log.columns:
        log["sot_last5"] = grp["sot"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())
        log["sot_opp_last5"] = grp["sot_opp"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())

    log["days_rest"] = grp["Date"].diff().dt.days.fillna(7).clip(upper=30)

    # Form derivative
    log["pts_prev5"] = grp["points"].apply(
        lambda s: s.shift(6).rolling(5, min_periods=1).mean()
    )
    log["form_deriv"] = (log["pts_last5"] - log["pts_prev5"]).fillna(0.0)

    # Streaks
    def _streak(vals: pd.Series, ok: pd.Series) -> pd.Series:
        out, run = [], 0
        for is_ok in ok:
            out.append(run)
            run = run + 1 if is_ok else 0
        return pd.Series(out, index=vals.index)

    log["streak_unbeaten"] = grp["points"].apply(lambda s: _streak(s, s >= 1))
    log["streak_wins"] = grp["points"].apply(lambda s: _streak(s, s >= 3))

    # Fatigue: matches in last 21 days (tighter window than internationals — clubs play weekly)
    def _matches_21d(dates_s: pd.Series) -> pd.Series:
        out = []
        for i, d in enumerate(dates_s):
            prior = dates_s.iloc[:i]
            out.append(int((prior >= d - pd.Timedelta(days=21)).sum()))
        return pd.Series(out, index=dates_s.index)

    log["matches_21d"] = grp["Date"].apply(_matches_21d)

    return_cols = [
        "Date", "team",
        "gf_last5", "ga_last5", "pts_last5",
        "gf_last10", "ga_last10", "pts_last10",
        "days_rest", "form_deriv",
        "streak_unbeaten", "streak_wins", "matches_21d",
    ]
    if "sot_last5" in log.columns:
        return_cols += ["sot_last5", "sot_opp_last5"]
    return log[return_cols]


def merge_team_features(df: pd.DataFrame, log: pd.DataFrame) -> pd.DataFrame:
    feat_cols = [c for c in log.columns if c not in ("Date", "team")]
    home = log.rename(columns={c: f"home_{c}" for c in feat_cols} | {"team": "HomeTeam"})
    df = df.merge(home, on=["Date", "HomeTeam"], how="left")
    away = log.rename(columns={c: f"away_{c}" for c in feat_cols} | {"team": "AwayTeam"})
    df = df.merge(away, on=["Date", "AwayTeam"], how="left")
    return df


# --- H2H ---------------------------------------------------------------------
def add_h2h(df: pd.DataFrame, n: int = 5) -> pd.DataFrame:
    h2h_vals: list[float] = []
    history: dict[tuple, list[dict]] = {}
    for row in df.itertuples(index=False):
        key = tuple(sorted([row.HomeTeam, row.AwayTeam]))
        past = history.get(key, [])
        if past:
            vals = []
            for p in past[-n:]:
                if p["home"] == row.HomeTeam:
                    vals.append(p["home_pts"])
                else:
                    vals.append(1 if p["home_pts"] == 1 else (3 - p["home_pts"]))
            h2h_vals.append(float(np.mean(vals)))
        else:
            h2h_vals.append(1.5)
        home_pts = 3 if row.FTR == "H" else (1 if row.FTR == "D" else 0)
        history.setdefault(key, []).append({"home": row.HomeTeam, "home_pts": home_pts})
    df["h2h_home_pts"] = h2h_vals
    return df


# --- Bookmaker baseline as features ------------------------------------------
def add_odds_features(df: pd.DataFrame) -> pd.DataFrame:
    """Bet365 closing odds → de-vigged implied probabilities."""
    if not all(c in df.columns for c in ("B365H", "B365D", "B365A")):
        df["b365_p_home"] = np.nan
        df["b365_p_draw"] = np.nan
        df["b365_p_away"] = np.nan
        return df
    inv = 1 / df[["B365H", "B365D", "B365A"]].values
    probs = inv / inv.sum(axis=1, keepdims=True)
    df["b365_p_home"] = probs[:, 0]
    df["b365_p_draw"] = probs[:, 1]
    df["b365_p_away"] = probs[:, 2]
    return df


# --- Main --------------------------------------------------------------------
def main() -> None:
    print("→ Loading Premier League matches…")
    df = load_raw()
    print(f"  {len(df):,} matches  ·  {df['Date'].min().date()} → {df['Date'].max().date()}")

    print("→ Computing Elo (K=20, HA=65)…")
    df = add_elo(df)
    print("→ Computing attack/defence Poisson ratings…")
    df = add_attack_defence(df)
    print("→ Computing rolling form / streaks / xG proxy / fatigue…")
    log = build_team_log(df)
    df = merge_team_features(df, log)
    print("→ Computing head-to-head…")
    df = add_h2h(df)
    print("→ Extracting Bet365 implied probabilities…")
    df = add_odds_features(df)

    df["form_diff_pts5"] = df["home_pts_last5"] - df["away_pts_last5"]
    df["form_diff_gf5"] = df["home_gf_last5"] - df["away_gf_last5"]
    df["form_diff_ga5"] = df["home_ga_last5"] - df["away_ga_last5"]
    df["rest_diff"] = df["home_days_rest"] - df["away_days_rest"]
    df["streak_unbeaten_diff"] = df["home_streak_unbeaten"] - df["away_streak_unbeaten"]
    df["form_deriv_diff"] = df["home_form_deriv"] - df["away_form_deriv"]
    df["matches_21d_diff"] = df["home_matches_21d"] - df["away_matches_21d"]

    df["target"] = df["FTR"].map({"H": 0, "D": 1, "A": 2})

    keep = [
        "Date", "season", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR", "target",
        # Elo
        "home_elo", "away_elo", "elo_diff",
        # Attack / defence + expected goals
        "home_att", "away_att", "home_def", "away_def",
        "att_diff", "def_diff", "exp_goals_home", "exp_goals_away",
        # Rolling form
        "home_gf_last5", "home_ga_last5", "home_pts_last5",
        "away_gf_last5", "away_ga_last5", "away_pts_last5",
        "home_gf_last10", "home_ga_last10", "home_pts_last10",
        "away_gf_last10", "away_ga_last10", "away_pts_last10",
        # xG proxy
        "home_sot_last5", "home_sot_opp_last5",
        "away_sot_last5", "away_sot_opp_last5",
        # Rest + fatigue + momentum
        "home_days_rest", "away_days_rest", "rest_diff",
        "home_form_deriv", "away_form_deriv", "form_deriv_diff",
        "home_streak_unbeaten", "away_streak_unbeaten", "streak_unbeaten_diff",
        "home_streak_wins", "away_streak_wins",
        "home_matches_21d", "away_matches_21d", "matches_21d_diff",
        # Differentials
        "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
        # H2H
        "h2h_home_pts",
        # Bookmaker baseline
        "b365_p_home", "b365_p_draw", "b365_p_away",
    ]
    keep = [c for c in keep if c in df.columns]
    df = df[keep].dropna(subset=["home_pts_last5", "away_pts_last5"]).reset_index(drop=True)

    df.to_parquet(OUT, index=False)
    print(f"→ Saved {OUT.name} ({len(df):,} rows, {len(keep)} cols)")
    print(f"  Class balance: H={(df['target']==0).mean():.2%}  "
          f"D={(df['target']==1).mean():.2%}  A={(df['target']==2).mean():.2%}")


if __name__ == "__main__":
    main()
