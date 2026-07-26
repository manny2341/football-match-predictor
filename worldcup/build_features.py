"""
Engineer leak-free features from international match history.

Features per match (computed strictly from data PRIOR to kickoff):
  - Elo ratings (home, away, diff) with tournament-weight boost
  - Rolling form (last 5/10 matches): goals for/against, points per game
  - Days rest (per team)
  - Head-to-head: avg points scored by "home" team in last 5 meetings
  - Neutral-venue flag (crucial for World Cup)
  - Tournament stage weight (friendlies down-weighted vs qualifiers/finals)

Outputs processed.parquet ready for train.py.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
OUT = DATA / "processed.parquet"

TOURNAMENT_K = {
    "FIFA World Cup": 60,
    "FIFA World Cup qualification": 40,
    "UEFA Euro": 50,
    "UEFA Euro qualification": 35,
    "Copa América": 50,
    "African Cup of Nations": 40,
    "AFC Asian Cup": 40,
    "UEFA Nations League": 35,
    "Friendly": 15,
}
DEFAULT_K = 25
HOME_ADVANTAGE = 65

# Attack/defence Poisson-rating params (log-goal scale).
K_ATTDEF = 0.08
GLOBAL_LOG_MEAN = np.log(1.4)   # ~1.4 avg goals scored per team per match
HOME_LOG_BOOST = np.log(1.15)   # ~15% scoring boost for genuine home matches


def load_results() -> pd.DataFrame:
    df = pd.read_csv(DATA / "results.csv", parse_dates=["date"])
    df = df.dropna(subset=["home_team", "away_team", "home_score", "away_score"])
    df = df[df["date"] >= "1990-01-01"].reset_index(drop=True)
    df["result"] = np.where(
        df["home_score"] > df["away_score"], "H",
        np.where(df["home_score"] < df["away_score"], "A", "D"),
    )
    return df.sort_values("date").reset_index(drop=True)


def add_elo(df: pd.DataFrame) -> pd.DataFrame:
    elo: dict[str, float] = {}
    home_pre, away_pre = [], []
    for row in df.itertuples(index=False):
        Rh = elo.setdefault(row.home_team, 1500.0)
        Ra = elo.setdefault(row.away_team, 1500.0)
        home_pre.append(Rh)
        away_pre.append(Ra)

        ha = 0 if row.neutral else HOME_ADVANTAGE
        Eh = 1 / (1 + 10 ** ((Ra - Rh - ha) / 400))
        Sh = 1.0 if row.result == "H" else (0.5 if row.result == "D" else 0.0)

        k = TOURNAMENT_K.get(row.tournament, DEFAULT_K)
        margin = abs(row.home_score - row.away_score)
        k_adj = k * (1 + np.log1p(margin) / 3)

        elo[row.home_team] = Rh + k_adj * (Sh - Eh)
        elo[row.away_team] = Ra + k_adj * ((1 - Sh) - (1 - Eh))

    df["home_elo"] = home_pre
    df["away_elo"] = away_pre
    df["elo_diff"] = df["home_elo"] - df["away_elo"]
    return df


def add_attack_defence(df: pd.DataFrame) -> pd.DataFrame:
    """
    Online-fitted attack/defence Poisson ratings — SPI/Dixon-Coles style.

    For each team, track two log-scale ratings:
      · attack   → higher = scores more per match
      · defence  → higher = concedes less per match
    Expected goals per side: exp(attack_h + defence_a + [home_boost if !neutral]).
    Ratings update after each match toward the log-diff between actual and
    expected goals, controlled by K_ATTDEF.
    """
    att: dict[str, float] = {}
    dfn: dict[str, float] = {}
    ha_pre, hd_pre, aa_pre, ad_pre = [], [], [], []
    exp_h_pre, exp_a_pre = [], []

    for row in df.itertuples(index=False):
        a_h = att.setdefault(row.home_team, GLOBAL_LOG_MEAN)
        d_h = dfn.setdefault(row.home_team, GLOBAL_LOG_MEAN)
        a_a = att.setdefault(row.away_team, GLOBAL_LOG_MEAN)
        d_a = dfn.setdefault(row.away_team, GLOBAL_LOG_MEAN)

        ha_pre.append(a_h)
        hd_pre.append(d_h)
        aa_pre.append(a_a)
        ad_pre.append(d_a)

        boost = 0.0 if row.neutral else HOME_LOG_BOOST
        log_mu_h = a_h + d_a + boost
        log_mu_a = a_a + d_h
        mu_h = float(np.exp(log_mu_h))
        mu_a = float(np.exp(log_mu_a))
        exp_h_pre.append(mu_h)
        exp_a_pre.append(mu_a)

        # Laplace-smoothed log to survive 0-goal matches.
        obs_log_h = np.log(row.home_score + 0.5)
        obs_log_a = np.log(row.away_score + 0.5)

        att[row.home_team] = a_h + K_ATTDEF * (obs_log_h - log_mu_h)
        dfn[row.away_team] = d_a + K_ATTDEF * (obs_log_h - log_mu_h)
        att[row.away_team] = a_a + K_ATTDEF * (obs_log_a - log_mu_a)
        dfn[row.home_team] = d_h + K_ATTDEF * (obs_log_a - log_mu_a)

    df["home_att"] = ha_pre
    df["home_def"] = hd_pre
    df["away_att"] = aa_pre
    df["away_def"] = ad_pre
    df["att_diff"] = df["home_att"] - df["away_att"]
    df["def_diff"] = df["home_def"] - df["away_def"]
    df["exp_goals_home"] = exp_h_pre
    df["exp_goals_away"] = exp_a_pre
    return df


def build_team_log(df: pd.DataFrame) -> pd.DataFrame:
    home = df[["date", "home_team", "away_team", "home_score", "away_score", "result"]].rename(
        columns={"home_team": "team", "away_team": "opp",
                 "home_score": "gf", "away_score": "ga"}
    )
    home["points"] = home["result"].map({"H": 3, "D": 1, "A": 0})

    away = df[["date", "home_team", "away_team", "home_score", "away_score", "result"]].rename(
        columns={"away_team": "team", "home_team": "opp",
                 "away_score": "gf", "home_score": "ga"}
    )
    away["points"] = away["result"].map({"H": 0, "D": 1, "A": 3})

    log = pd.concat([home, away], ignore_index=True).sort_values(["team", "date"])
    grp = log.groupby("team", group_keys=False)
    for n in (5, 10):
        log[f"gf_last{n}"] = grp["gf"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"ga_last{n}"] = grp["ga"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"pts_last{n}"] = grp["points"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
    log["days_rest"] = grp["date"].diff().dt.days.fillna(14).clip(upper=90)

    # Form derivative: last-5 pts vs previous-5 pts (are they trending up/down?)
    log["pts_prev5"] = grp["points"].apply(
        lambda s: s.shift(6).rolling(5, min_periods=1).mean()
    )
    log["form_deriv"] = (log["pts_last5"] - log["pts_prev5"]).fillna(0.0)

    # Streak lengths (unbeaten = win+draw, wins = strictly win).
    # Compute PRIOR to this match.
    def _streak(vals: pd.Series, ok: pd.Series) -> pd.Series:
        out, run = [], 0
        for is_ok in ok:
            out.append(run)
            run = run + 1 if is_ok else 0
        return pd.Series(out, index=vals.index)

    log["streak_unbeaten"] = grp["points"].apply(lambda s: _streak(s, s >= 1))
    log["streak_wins"] = grp["points"].apply(lambda s: _streak(s, s >= 3))

    # Fatigue: how many matches has this team played in the last 30 days?
    dates = grp["date"]
    def _matches_30d(dates_s: pd.Series) -> pd.Series:
        out = []
        for i, d in enumerate(dates_s):
            prior = dates_s.iloc[:i]
            out.append(int((prior >= d - pd.Timedelta(days=30)).sum()))
        return pd.Series(out, index=dates_s.index)

    log["matches_30d"] = dates.apply(_matches_30d)

    return log[[
        "date", "team",
        "gf_last5", "ga_last5", "pts_last5",
        "gf_last10", "ga_last10", "pts_last10",
        "days_rest",
        "form_deriv", "streak_unbeaten", "streak_wins", "matches_30d",
    ]]


def merge_team_features(df: pd.DataFrame, log: pd.DataFrame) -> pd.DataFrame:
    feat_cols = [c for c in log.columns if c not in ("date", "team")]

    home = log.rename(columns={c: f"home_{c}" for c in feat_cols} | {"team": "home_team"})
    df = df.merge(home, on=["date", "home_team"], how="left")

    away = log.rename(columns={c: f"away_{c}" for c in feat_cols} | {"team": "away_team"})
    df = df.merge(away, on=["date", "away_team"], how="left")
    return df


def add_h2h(df: pd.DataFrame, n: int = 5) -> pd.DataFrame:
    h2h_vals: list[float] = []
    history: dict[tuple, list[dict]] = {}
    for row in df.itertuples(index=False):
        key = tuple(sorted([row.home_team, row.away_team]))
        past = history.get(key, [])
        if past:
            vals = []
            for p in past[-n:]:
                if p["home"] == row.home_team:
                    vals.append(p["home_pts"])
                else:
                    vals.append(1 if p["home_pts"] == 1 else (3 - p["home_pts"]))
            h2h_vals.append(float(np.mean(vals)))
        else:
            h2h_vals.append(1.0)
        home_pts = 3 if row.result == "H" else (1 if row.result == "D" else 0)
        history.setdefault(key, []).append({"home": row.home_team, "home_pts": home_pts})
    df["h2h_home_pts"] = h2h_vals
    return df


def main() -> None:
    print("→ Loading international results (1990+)…")
    df = load_results()
    print(f"  {len(df):,} matches  ·  {df['date'].min().date()} → {df['date'].max().date()}")

    print("→ Computing Elo (tournament-weighted, margin-adjusted)…")
    df = add_elo(df)

    print("→ Computing attack/defence Poisson ratings…")
    df = add_attack_defence(df)

    print("→ Computing rolling form / rest / streaks / fatigue…")
    log = build_team_log(df)
    df = merge_team_features(df, log)

    print("→ Computing head-to-head…")
    df = add_h2h(df)

    df["form_diff_pts5"] = df["home_pts_last5"] - df["away_pts_last5"]
    df["form_diff_gf5"] = df["home_gf_last5"] - df["away_gf_last5"]
    df["form_diff_ga5"] = df["home_ga_last5"] - df["away_ga_last5"]
    df["rest_diff"] = df["home_days_rest"] - df["away_days_rest"]
    df["streak_unbeaten_diff"] = df["home_streak_unbeaten"] - df["away_streak_unbeaten"]
    df["form_deriv_diff"] = df["home_form_deriv"] - df["away_form_deriv"]
    df["matches_30d_diff"] = df["home_matches_30d"] - df["away_matches_30d"]
    df["is_neutral"] = df["neutral"].astype(int)
    df["is_major"] = df["tournament"].isin([
        "FIFA World Cup", "UEFA Euro", "Copa América",
        "African Cup of Nations", "AFC Asian Cup",
    ]).astype(int)

    df["target"] = df["result"].map({"H": 0, "D": 1, "A": 2})

    keep = [
        "date", "tournament", "home_team", "away_team",
        "home_score", "away_score", "result", "target",
        # Elo
        "home_elo", "away_elo", "elo_diff",
        # Attack / defence Poisson ratings + expected goals
        "home_att", "away_att", "home_def", "away_def",
        "att_diff", "def_diff", "exp_goals_home", "exp_goals_away",
        # Rolling form
        "home_gf_last5", "home_ga_last5", "home_pts_last5",
        "away_gf_last5", "away_ga_last5", "away_pts_last5",
        "home_gf_last10", "home_ga_last10", "home_pts_last10",
        "away_gf_last10", "away_ga_last10", "away_pts_last10",
        # Rest
        "home_days_rest", "away_days_rest", "rest_diff",
        # Form derivative + streaks + fatigue
        "home_form_deriv", "away_form_deriv", "form_deriv_diff",
        "home_streak_unbeaten", "away_streak_unbeaten", "streak_unbeaten_diff",
        "home_streak_wins", "away_streak_wins",
        "home_matches_30d", "away_matches_30d", "matches_30d_diff",
        # Differentials + context
        "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
        "h2h_home_pts", "is_neutral", "is_major",
    ]
    df = df[keep].dropna(subset=["home_pts_last5", "away_pts_last5"]).reset_index(drop=True)

    df.to_parquet(OUT, index=False)
    print(f"→ Saved {OUT.name} ({len(df):,} rows, {len(keep)} cols)")
    print(f"  Class balance: H={(df['target']==0).mean():.2%}  "
          f"D={(df['target']==1).mean():.2%}  A={(df['target']==2).mean():.2%}")


if __name__ == "__main__":
    main()
