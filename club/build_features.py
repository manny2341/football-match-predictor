"""
Generalised feature engineering for any football-data.co.uk league.

Same feature set as epl.build_features (Elo, attack/defence, form, streaks,
xG proxy, odds baseline) — just parameterised by league code.

  python -m club.build_features --league SP1
  python -m club.build_features                # all leagues
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

from club.leagues import LEAGUES, all_codes, league_data_dir, league_info

ROOT = Path(__file__).resolve().parent

K_ELO = 20
HOME_ADVANTAGE = 65
K_ATTDEF = 0.08
GLOBAL_LOG_MEAN = np.log(1.4)
HOME_LOG_BOOST = np.log(1.15)

# Global cross-league Elo priors — populated by club/cross_league_priors.py.
# Cold-start teams (newly promoted, cup entrants, etc.) inherit their last
# known Elo from any other league we've seen them in, instead of defaulting
# to 1500 which massively under-rates them.
PRIORS_PATH = ROOT / "data" / "global_team_elos.json"

# When a team's prior comes from a different league we scale it slightly to
# reflect league-strength gaps. Positive = destination league is stronger
# (relegation to E1 → bump up); negative = weaker (promotion to E0 → shave).
# Values are Elo shifts, not multipliers.
CROSS_LEAGUE_ADJUST = {
    ("E1", "E0"):   -80,   # Championship promotee → subtract 80 in EPL
    ("E0", "E1"):   +80,   # EPL relegatee → add 80 in Championship
    # extend as we add lower-tier data for other leagues
}

# Attack/defence equivalents of the Elo shift above, for pricing a team that
# has NO matches in the target league at all (a promoted side on opening day).
#
# Derived, not guessed: of the 26 clubs currently rated in both E0 and E1,
# the median change on moving up is att -0.132 and def +0.150 (def is negative
# = better, so a positive shift means conceding more). The same estimator on
# the same 26 clubs gives an Elo median of -80.4, which reproduces the -80
# above — that agreement is the reason to trust the method.
#
# n=26 with sd ~0.27, so these are directionally sound and individually noisy.
# Anything priced through them is flagged provisional and stays out of the
# automated picks.
CROSS_LEAGUE_ATT_ADJUST = {("E1", "E0"): -0.132, ("E0", "E1"): +0.132}
CROSS_LEAGUE_DEF_ADJUST = {("E1", "E0"): +0.150, ("E0", "E1"): -0.150}


def load_global_priors() -> dict:
    """Load the {team: {league: elo}} registry if it exists; else empty."""
    if not PRIORS_PATH.exists():
        return {}
    try:
        return json.loads(PRIORS_PATH.read_text())
    except (json.JSONDecodeError, OSError):
        return {}


def resolve_prior_elo(team: str, target_league: str, registry: dict) -> float | None:
    """Best available prior Elo for `team` entering `target_league`.
    Prefers same-league prior; otherwise uses another league's Elo with the
    cross-league adjustment applied. Returns None if the team is genuinely new."""
    if not registry or team not in registry:
        return None
    entries = registry[team]
    if target_league in entries:
        return float(entries[target_league])
    # Fallback: any other league we've seen them in. Pick the highest Elo we
    # have (usually their strongest recent season) then apply the shift if
    # we have a mapping.
    best_src, best_elo = None, -1.0
    for src, e in entries.items():
        if e > best_elo:
            best_src, best_elo = src, float(e)
    if best_src is None:
        return None
    shift = CROSS_LEAGUE_ADJUST.get((best_src, target_league), 0)
    return best_elo + shift


# Odds column families in the football-data feeds, sharpest first. A trailing
# "C" means CLOSING (the last price before kickoff); no "C" means the earlier
# pre-match price.
#
#   PSC*  Pinnacle closing   — sharpest public line, the right CLV benchmark
#   AvgC* market average closing — widest coverage, closest to an obtainable price
#   MaxC* best price across books
#   B365C* Bet365 closing
_CLOSING_FAMILIES = ["PSC", "AvgC", "MaxC", "B365C"]
_PREMATCH_FAMILIES = ["PS", "Avg", "B365"]


def _coverage(df: pd.DataFrame, fam: str) -> float:
    """Fraction of rows where this family has a complete H/D/A triple."""
    cols = [f"{fam}H", f"{fam}D", f"{fam}A"]
    if not all(c in df.columns for c in cols):
        return 0.0
    return float(df[cols].notna().all(axis=1).mean())


def _first_available(df: pd.DataFrame, families: list[str], min_cov: float = 0.5) -> str | None:
    """First family in preference order that covers at least `min_cov` of rows.

    Presence alone is not enough: B365C exists in the new-league feeds but only
    from Aug 2025 (~7% of rows), so a naive "first non-empty" pick would hand
    back a mostly-empty column and leave EV dead for the other 93%.
    """
    for fam in families:
        if _coverage(df, fam) >= min_cov:
            return fam
    return None


def _best_covered(df: pd.DataFrame, families: list[str]) -> str | None:
    """Family with the widest coverage; list order breaks ties."""
    best, best_cov = None, 0.0
    for fam in families:
        cov = _coverage(df, fam)
        if cov > best_cov:
            best, best_cov = fam, cov
    return best if best_cov > 0 else None


def normalise_odds(df: pd.DataFrame) -> pd.DataFrame:
    """Give every league the same odds columns, whatever feed it came from.

    The 13 'new leagues' (ARG, BRA, MEX, MLS, NOR, SWE, JPN, ROU, POL, RUS,
    DNK, AUT, SWZ) were treated as having no bookmaker data at all, so their
    picks were ranked on raw model confidence with edge/EV/Kelly pinned at 0 —
    i.e. the whole value premise was inert on exactly the leagues that are in
    season over the summer. Their raw CSVs carry odds the whole time; load_raw
    just never mapped the column names, so nothing downstream found them.

    Produces:
      close_h/d/a  — sharpest closing price available (Pinnacle preferred).
                     This is the CLV benchmark: beating it is the only honest
                     evidence of edge.
      B365H/D/A    — the price EV/Kelly are computed against. Left untouched
                     where it already exists; otherwise filled from the best
                     available family so downstream code works unchanged.
    """
    # Built as one block and concatenated — assigning columns one at a time to
    # a wide frame fragments it and pandas warns.
    new: dict[str, pd.Series] = {}

    # Sharpest closing line available PER ROW, not per league.
    #
    # Picking one family for the whole league looked right — Pinnacle is the
    # sharpest line, so prefer it — and was quietly wrong: PSC stops in this
    # feed around late 2025 (MLS's last Pinnacle price is 232 days before its
    # last match) while AvgC and B365C stay current to the day. Choosing PSC
    # league-wide therefore left close_* null on every recent fixture, i.e.
    # exactly the ones anyone wants to price.
    #
    # Coalescing keeps Pinnacle wherever it exists and falls back per row, so
    # the column is both as sharp as possible AND complete.
    close_used = [f for f in _CLOSING_FAMILIES if _coverage(df, f) > 0]
    if close_used:
        for src, dst in zip("HDA", ("close_h", "close_d", "close_a")):
            col = pd.to_numeric(df[f"{close_used[0]}{src}"], errors="coerce")
            for fam in close_used[1:]:
                col = col.fillna(pd.to_numeric(df[f"{fam}{src}"], errors="coerce"))
            new[dst] = col
        close_fam = "+".join(close_used)
    else:
        close_fam = None

    # The EV/Kelly price. Here coverage is what matters — a sharper column that
    # only covers 7% of rows leaves value dead on the rest — so take the widest.
    # Never overwrite a real Bet365 price with a market average.
    fill_fam = None
    if _coverage(df, "B365") < 0.5:
        fill_fam = _best_covered(df, ["B365C", "AvgC", "MaxC", "PSC"])
        if fill_fam:
            for src, dst in zip("HDA", ("B365H", "B365D", "B365A")):
                new[dst] = pd.to_numeric(df[f"{fill_fam}{src}"], errors="coerce")

    # Pre-match price, kept so closing-line MOVEMENT is derivable. Only the
    # European feeds carry both; where they don't, movement is simply absent.
    pre_fam = _first_available(df, _PREMATCH_FAMILIES)
    if pre_fam and close_fam:
        for src, dst in zip("HDA", ("open_h", "open_d", "open_a")):
            new[dst] = pd.to_numeric(df[f"{pre_fam}{src}"], errors="coerce")

    if new:
        df = pd.concat([df.drop(columns=[c for c in new if c in df.columns]),
                        pd.DataFrame(new, index=df.index)], axis=1)
    # Set after the concat — pd.concat does not carry .attrs across.
    if close_fam:
        df.attrs["closing_odds_source"] = close_fam
    if fill_fam:
        df.attrs["b365_filled_from"] = fill_fam
    return df


def _strip_bom(name: str) -> str:
    """Normalise a CSV header cell.

    football-data ships a UTF-8 BOM on some files. Read with encoding
    "latin-1" — which this pipeline does, because the feed carries Latin-1
    club names — those three bytes decode to "ï»¿" rather than to a BOM
    character, so a naive lstrip("\ufeff") leaves "ï»¿Div" untouched and the
    Div column is never found.
    """
    return str(name).strip().strip('"').lstrip("\ufeff").lstrip("ï»¿")


def load_raw(code: str) -> pd.DataFrame:
    data_dir = league_data_dir(code, ROOT)
    info = league_info(code)

    # Alternate schema: single-file "new_leagues" CSVs (e.g. MLS) use
    # Country/League/Season/Date/Time/Home/Away/HG/AG/Res.
    if info.get("source") == "new_leagues_single_file":
        path = data_dir / f"{code}_all.csv"
        if not path.exists():
            raise FileNotFoundError(f"No {path.name} under {data_dir}")
        df = pd.read_csv(path, encoding="latin-1")
        df = df.rename(columns={
            "Home": "HomeTeam", "Away": "AwayTeam",
            "HG": "FTHG", "AG": "FTAG", "Res": "FTR",
        })
        # Some feeds ship a BOM on the first header cell.
        df.columns = [c.replace("\ufeff", "").strip() for c in df.columns]
        df["season"] = df["Season"].astype(str)
        df["Date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce")
        df = df.dropna(subset=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"])
        df = normalise_odds(df)
        return df.sort_values("Date").reset_index(drop=True)

    frames = []
    for s in info["seasons"]:
        path = data_dir / f"{code}_{s}.csv"
        if not path.exists():
            continue
        # football-data.co.uk answers a request for a season it has not
        # published yet with a 300 "Multiple Choices" HTML page, status 200.
        # The downloader wrote that page to D1_2627.csv, pandas hit the markup
        # and raised, and load_raw("D1") failed for the WHOLE Bundesliga —
        # twelve good seasons unreadable because of one file that was never
        # data. Skip the season, keep the league.
        with open(path, encoding="latin-1") as fh:
            if fh.read(64).lstrip()[:9].upper().startswith(("<!DOCTYPE", "<HTML")):
                print(f"! {path.name} is an HTML error page, not CSV — season skipped")
                continue
        try:
            df = pd.read_csv(path, encoding="latin-1")
        except pd.errors.ParserError as e:
            # Never let one malformed season silently become a league with no
            # history: say which file, then carry on with the rest.
            print(f"! {path.name} could not be parsed ({e}) — season skipped")
            continue

        # Refuse a file that holds a different division's matches.
        #
        # Before a season is published, football-data.co.uk serves a
        # similarly-named file rather than a 404: E0_2627.csv arrived holding
        # National League fixtures (Div=EC), SP1 held SC1, SP2 held SC2. The
        # rows are structurally perfect — real clubs, real scores, valid dates
        # — so nothing downstream can tell they are the wrong competition.
        #
        # Checked here as well as in the scraper because the bad files already
        # existed on disk, and a loader that trusts its inputs is only as
        # correct as whatever last wrote them.
        div_col = next((c for c in df.columns if _strip_bom(c) == "Div"), None)
        if div_col is not None and len(df):
            found = _strip_bom(df[div_col].dropna().iloc[0])
            if found and found != code:
                print(f"! {path.name} contains {found} data, not {code} — season skipped")
                continue

        df["season"] = f"20{s[:2]}-20{s[2:]}"
        frames.append(df)
    if not frames:
        raise FileNotFoundError(f"No {code}_*.csv under {data_dir}")
    df = pd.concat(frames, ignore_index=True)
    df["Date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce")
    df = df.dropna(subset=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"])
    df = normalise_odds(df)
    df = df.sort_values("Date").reset_index(drop=True)
    return df


def add_elo(df: pd.DataFrame, league: str | None = None,
            prior_registry: dict | None = None) -> pd.DataFrame:
    """Elo columns via dynamic per-match updates.

    Cold-start behaviour: if `prior_registry` is provided (from
    `load_global_priors`), a first-time team inherits its last known Elo
    from another league instead of the flat 1500 default. This fixes the
    "newly-promoted team gets treated as league-average" bug that caused
    poor predictions for E0 teams promoted from the Championship.
    """
    elo: dict[str, float] = {}
    home_pre, away_pre = [], []

    def seed(team: str) -> float:
        if team in elo:
            return elo[team]
        if prior_registry and league:
            prior = resolve_prior_elo(team, league, prior_registry)
            if prior is not None:
                elo[team] = prior
                return prior
        elo[team] = 1500.0
        return 1500.0

    for row in df.itertuples(index=False):
        Rh = seed(row.HomeTeam)
        Ra = seed(row.AwayTeam)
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
    # Stash the final Elo dict on the DataFrame so `cross_league_priors.py`
    # can harvest it without re-running the whole pipeline.
    df.attrs["final_elos"] = dict(elo)
    return df


def compute_market_elo_diff(p_home: np.ndarray, p_away: np.ndarray) -> np.ndarray:
    """Invert the Elo formula against 2-way normalized bookie probabilities
    to get an implied `home_elo - away_elo` (already includes home advantage).
    We use only home + away legs (dropping draw) so the ratio is clean.
    """
    denom = p_home + p_away
    # Avoid divide-by-zero and log(0). Clip to safe range [0.02, 0.98].
    with np.errstate(divide="ignore", invalid="ignore"):
        p_h_two_way = np.where(denom > 0, p_home / denom, 0.5)
    p_h_two_way = np.clip(p_h_two_way, 0.02, 0.98)
    # Standard inverse Elo — bookie probability implies elo_diff (incl. HFA)
    # of: HOME_ADVANTAGE + 400 * log10(p_h / (1 - p_h)).
    return HOME_ADVANTAGE + 400.0 * np.log10(p_h_two_way / (1.0 - p_h_two_way))


def add_market_elo(df: pd.DataFrame) -> pd.DataFrame:
    """Add `market_elo_diff` — what the bookies' odds imply about home-vs-away
    strength, in Elo units. Powerful cold-start signal: even for teams with
    zero historical data, the market has already priced them.
    """
    have_odds = all(c in df.columns for c in ("B365H", "B365A"))
    if not have_odds:
        # Fall back to our own Elo diff so the column is never NaN — model
        # treats "no market" as "market agrees with us".
        df["market_elo_diff"] = df["elo_diff"] if "elo_diff" in df.columns else 0.0
        return df
    inv_h = 1.0 / df["B365H"].astype(float).replace(0, np.nan)
    inv_a = 1.0 / df["B365A"].astype(float).replace(0, np.nan)
    med = compute_market_elo_diff(inv_h.fillna(0).values, inv_a.fillna(0).values)
    # Any row missing odds gets the model's Elo diff as a fallback.
    fallback = df["elo_diff"].values if "elo_diff" in df.columns else np.zeros(len(df))
    mask = df["B365H"].isna() | df["B365A"].isna()
    med = np.where(mask, fallback, med)
    df["market_elo_diff"] = med
    return df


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
        ha_pre.append(a_h); hd_pre.append(d_h)
        aa_pre.append(a_a); ad_pre.append(d_a)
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
    df["home_att"] = ha_pre; df["home_def"] = hd_pre
    df["away_att"] = aa_pre; df["away_def"] = ad_pre
    df["att_diff"] = df["home_att"] - df["away_att"]
    df["def_diff"] = df["home_def"] - df["away_def"]
    df["exp_goals_home"] = exp_h_pre
    df["exp_goals_away"] = exp_a_pre
    # As add_elo does for Elo: the ratings after the last match, for the
    # team-state snapshot (next_match_state).
    df.attrs["final_att"] = dict(att)
    df.attrs["final_def"] = dict(dfn)
    return df


def build_team_log(df: pd.DataFrame) -> pd.DataFrame:
    base_cols = ["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"]
    stat_cols = [c for c in ["HS", "AS", "HST", "AST", "HC", "AC",
                             "HY", "AY", "HR", "AR",
                             "HTHG", "HTAG"] if c in df.columns]
    keep_cols = base_cols + stat_cols

    def _rename_home() -> dict:
        m = {"HomeTeam": "team", "AwayTeam": "opp", "FTHG": "gf", "FTAG": "ga"}
        if "HS" in df.columns: m |= {"HS": "sh", "AS": "sh_opp"}
        if "HST" in df.columns: m |= {"HST": "sot", "AST": "sot_opp"}
        if "HC" in df.columns: m |= {"HC": "corn", "AC": "corn_opp"}
        if "HY" in df.columns: m |= {"HY": "yc", "AY": "yc_opp"}
        if "HR" in df.columns: m |= {"HR": "rc", "AR": "rc_opp"}
        if "HTHG" in df.columns: m |= {"HTHG": "ht_gf", "HTAG": "ht_ga"}
        return m

    def _rename_away() -> dict:
        m = {"AwayTeam": "team", "HomeTeam": "opp", "FTAG": "gf", "FTHG": "ga"}
        if "AS" in df.columns: m |= {"AS": "sh", "HS": "sh_opp"}
        if "AST" in df.columns: m |= {"AST": "sot", "HST": "sot_opp"}
        if "AC" in df.columns: m |= {"AC": "corn", "HC": "corn_opp"}
        if "AY" in df.columns: m |= {"AY": "yc", "HY": "yc_opp"}
        if "AR" in df.columns: m |= {"AR": "rc", "HR": "rc_opp"}
        if "HTAG" in df.columns: m |= {"HTAG": "ht_gf", "HTHG": "ht_ga"}
        return m

    home = df[keep_cols].rename(columns=_rename_home())
    home["points"] = home["FTR"].map({"H": 3, "D": 1, "A": 0})
    away = df[keep_cols].rename(columns=_rename_away())
    away["points"] = away["FTR"].map({"H": 0, "D": 1, "A": 3})

    # xG proxy from shots + shots-on-target. Coefficients tuned from public
    # research (open-play SoT conversion ~0.32, other shot types ~0.05).
    # This proxy correlates ~0.75 with true event-level xG on public datasets
    # — good enough to substantially improve model accuracy without needing
    # StatsBomb-level shot-location data. Falls back to raw goals when the
    # data source doesn't have shot columns (MLS/BRA/MEX/etc.).
    for side in ("home", "away"):
        df_side = home if side == "home" else away
        if "sot" in df_side.columns and "sh" in df_side.columns:
            df_side["xg"] = df_side["sot"] * 0.30 + (df_side["sh"] - df_side["sot"]).clip(lower=0) * 0.04
            df_side["xga"] = df_side["sot_opp"] * 0.30 + (df_side["sh_opp"] - df_side["sot_opp"]).clip(lower=0) * 0.04
        else:
            df_side["xg"] = df_side["gf"].astype(float)
            df_side["xga"] = df_side["ga"].astype(float)

    log = pd.concat([home, away], ignore_index=True).sort_values(["team", "Date"])
    grp = log.groupby("team", group_keys=False)

    for n in (5, 10):
        log[f"gf_last{n}"] = grp["gf"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"ga_last{n}"] = grp["ga"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"pts_last{n}"] = grp["points"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        # xG rolling — same window, captures underlying performance the raw
        # goal count misses (unlucky misses, opponent goalkeeping heroics).
        log[f"xg_last{n}"] = grp["xg"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())
        log[f"xga_last{n}"] = grp["xga"].apply(lambda s: s.shift(1).rolling(n, min_periods=1).mean())

    if "sot" in log.columns:
        log["sot_last5"] = grp["sot"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())
        log["sot_opp_last5"] = grp["sot_opp"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())

    if "corn" in log.columns:
        log["corners_last5"] = grp["corn"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())
        log["corners_opp_last5"] = grp["corn_opp"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())

    if "yc" in log.columns:
        log["yc_last5"] = grp["yc"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())
        log["yc_opp_last5"] = grp["yc_opp"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())

    if "ht_gf" in log.columns:
        log["ht_gf_last5"] = grp["ht_gf"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())
        log["ht_ga_last5"] = grp["ht_ga"].apply(lambda s: s.shift(1).rolling(5, min_periods=1).mean())

    log["days_rest"] = grp["Date"].diff().dt.days.fillna(7).clip(upper=30)
    log["pts_prev5"] = grp["points"].apply(
        lambda s: s.shift(6).rolling(5, min_periods=1).mean()
    )
    log["form_deriv"] = (log["pts_last5"] - log["pts_prev5"]).fillna(0.0)

    def _streak(vals: pd.Series, ok: pd.Series) -> pd.Series:
        out, run = [], 0
        for is_ok in ok:
            out.append(run)
            run = run + 1 if is_ok else 0
        return pd.Series(out, index=vals.index)

    log["streak_unbeaten"] = grp["points"].apply(lambda s: _streak(s, s >= 1))
    log["streak_wins"] = grp["points"].apply(lambda s: _streak(s, s >= 3))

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
        "xg_last5", "xga_last5", "xg_last10", "xga_last10",
        "days_rest", "form_deriv",
        "streak_unbeaten", "streak_wins", "matches_21d",
    ]
    if "sot_last5" in log.columns:
        return_cols += ["sot_last5", "sot_opp_last5"]
    if "corners_last5" in log.columns:
        return_cols += ["corners_last5", "corners_opp_last5"]
    if "yc_last5" in log.columns:
        return_cols += ["yc_last5", "yc_opp_last5"]
    if "ht_gf_last5" in log.columns:
        return_cols += ["ht_gf_last5", "ht_ga_last5"]
    return log[return_cols]


def merge_team_features(df: pd.DataFrame, log: pd.DataFrame) -> pd.DataFrame:
    feat_cols = [c for c in log.columns if c not in ("Date", "team")]
    home = log.rename(columns={c: f"home_{c}" for c in feat_cols} | {"team": "HomeTeam"})
    df = df.merge(home, on=["Date", "HomeTeam"], how="left")
    away = log.rename(columns={c: f"away_{c}" for c in feat_cols} | {"team": "AwayTeam"})
    df = df.merge(away, on=["Date", "AwayTeam"], how="left")
    return df


TEAM_STATE_FILE = "team_state.json"

# team-log column -> key in the model's form snapshot (what club.predict._row reads)
_STATE_FORM_KEYS = {
    "gf_last5": "gf5", "ga_last5": "ga5", "pts_last5": "pts5",
    "gf_last10": "gf10", "ga_last10": "ga10", "pts_last10": "pts10",
    "sot_last5": "sot5", "sot_opp_last5": "sot_opp5",
    "xg_last5": "xg5", "xga_last5": "xga5", "xg_last10": "xg10", "xga_last10": "xga10",
    "form_deriv": "form_deriv",
    "streak_unbeaten": "streak_unbeaten", "streak_wins": "streak_wins",
    "matches_21d": "matches_21d",
}
_STATE_INT_KEYS = {"streak_unbeaten", "streak_wins", "matches_21d"}


def next_match_state(raw: pd.DataFrame, league: str | None = None,
                     prior_registry: dict | None = None) -> dict:
    """Every team's state going into its NEXT match: what a future fixture's
    pre-match feature row would hold.

    Training rows hold pre-match values, so a team's last row describes it
    before its most recent result. The model snapshot used to be read from
    that row and so always left the latest match out. Here Elo and
    attack/defence are taken after the last update, and form is computed by
    the same team log on one synthetic future fixture per team, so every
    window, streak and 21-day count is defined exactly as in training.
    """
    elos = add_elo(raw.copy(), league=league,
                   prior_registry=prior_registry).attrs["final_elos"]
    ad = add_attack_defence(raw.copy()).attrs
    att, dfn = ad["final_att"], ad["final_def"]

    last_date = raw["Date"].max()
    next_date = last_date + pd.Timedelta(days=1)
    teams = sorted(set(raw["HomeTeam"]) | set(raw["AwayTeam"]))
    future = pd.DataFrame({
        "Date": [next_date] * len(teams),
        "HomeTeam": teams,
        # One placeholder opponent per team, so no team-log key repeats.
        "AwayTeam": [f"__next__{t}" for t in teams],
    })
    log = build_team_log(pd.concat([raw, future], ignore_index=True))
    rows = log[(log["Date"] == next_date) & log["team"].isin(teams)]

    form: dict[str, dict] = {}
    for rec in rows.to_dict("records"):
        f = {}
        for col, key in _STATE_FORM_KEYS.items():
            if col not in rec:
                continue          # league without shots data: predict uses its default
            v = rec[col]
            f[key] = int(v) if key in _STATE_INT_KEYS else float(v)
        form[rec["team"]] = f
    return {
        "last_date": str(last_date.date()),
        "elo": {t: float(elos[t]) for t in teams},
        "att": {t: float(att[t]) for t in teams},
        "def": {t: float(dfn[t]) for t in teams},
        "form": form,
    }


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


def add_odds_features(df: pd.DataFrame) -> pd.DataFrame:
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


def build_league(code: str, prior_registry: dict | None = None) -> None:
    info = league_info(code)
    data_dir = league_data_dir(code, ROOT)
    out = data_dir / "processed.parquet"
    print(f"\n=== {info['flag']} {info['name']} ({code}) ===")
    df = load_raw(code)
    print(f"  {len(df):,} matches  ·  {df['Date'].min().date()} → {df['Date'].max().date()}")
    if prior_registry is None:
        prior_registry = load_global_priors()
    prior_hits = 0
    if prior_registry:
        prior_hits = sum(
            1 for t in set(df["HomeTeam"]) | set(df["AwayTeam"])
            if resolve_prior_elo(t, code, prior_registry) is not None
        )
        print(f"  {prior_hits} team(s) inherit cross-league Elo priors (cold-start fix)")
    state = next_match_state(df, league=code, prior_registry=prior_registry)
    df = add_elo(df, league=code, prior_registry=prior_registry)
    df = add_attack_defence(df)
    log = build_team_log(df)
    df = merge_team_features(df, log)
    df = add_h2h(df)
    df = add_odds_features(df)
    df = add_market_elo(df)

    df["form_diff_pts5"] = df["home_pts_last5"] - df["away_pts_last5"]
    df["form_diff_gf5"] = df["home_gf_last5"] - df["away_gf_last5"]
    df["form_diff_ga5"] = df["home_ga_last5"] - df["away_ga_last5"]
    df["rest_diff"] = df["home_days_rest"] - df["away_days_rest"]
    df["streak_unbeaten_diff"] = df["home_streak_unbeaten"] - df["away_streak_unbeaten"]
    df["form_deriv_diff"] = df["home_form_deriv"] - df["away_form_deriv"]
    df["matches_21d_diff"] = df["home_matches_21d"] - df["away_matches_21d"]
    # xG-based differentials — captures "who's actually creating chances"
    # beyond raw scoreline. Available on ALL leagues (xG proxy falls back
    # to actual goals on data sources without shot columns).
    df["xg_diff5"] = df["home_xg_last5"] - df["away_xg_last5"]
    df["xga_diff5"] = df["home_xga_last5"] - df["away_xga_last5"]
    df["xg_net5"] = (df["home_xg_last5"] - df["home_xga_last5"]) - (df["away_xg_last5"] - df["away_xga_last5"])
    df["target"] = df["FTR"].map({"H": 0, "D": 1, "A": 2})

    keep = [
        "Date", "season", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR", "target",
        "home_elo", "away_elo", "elo_diff",
        "home_att", "away_att", "home_def", "away_def",
        "att_diff", "def_diff", "exp_goals_home", "exp_goals_away",
        "home_gf_last5", "home_ga_last5", "home_pts_last5",
        "away_gf_last5", "away_ga_last5", "away_pts_last5",
        "home_gf_last10", "home_ga_last10", "home_pts_last10",
        "away_gf_last10", "away_ga_last10", "away_pts_last10",
        # xG proxy — universal (falls back to real goals when data missing)
        "home_xg_last5", "home_xga_last5", "home_xg_last10", "home_xga_last10",
        "away_xg_last5", "away_xga_last5", "away_xg_last10", "away_xga_last10",
        "xg_diff5", "xga_diff5", "xg_net5",
        # European-only additions (present when shots/corners/cards/HT data exists)
        "home_sot_last5", "home_sot_opp_last5",
        "away_sot_last5", "away_sot_opp_last5",
        "home_corners_last5", "home_corners_opp_last5",
        "away_corners_last5", "away_corners_opp_last5",
        "home_yc_last5", "home_yc_opp_last5",
        "away_yc_last5", "away_yc_opp_last5",
        "home_ht_gf_last5", "home_ht_ga_last5",
        "away_ht_gf_last5", "away_ht_ga_last5",
        "home_days_rest", "away_days_rest", "rest_diff",
        "home_form_deriv", "away_form_deriv", "form_deriv_diff",
        "home_streak_unbeaten", "away_streak_unbeaten", "streak_unbeaten_diff",
        "home_streak_wins", "away_streak_wins",
        "home_matches_21d", "away_matches_21d", "matches_21d_diff",
        "form_diff_pts5", "form_diff_gf5", "form_diff_ga5",
        "h2h_home_pts",
        "b365_p_home", "b365_p_draw", "b365_p_away",
        # Raw decimal odds (vig-inclusive) — kept so the pick engine can compute
        # true expected value and Kelly stakes, not just a de-vigged edge.
        "B365H", "B365D", "B365A", "B365>2.5", "B365<2.5",
        # Sharpest CLOSING price (Pinnacle where available). This is the CLV
        # benchmark — the only honest test of edge is beating the closing line,
        # so it has to survive into the parquet for the backtest to score it.
        "close_h", "close_d", "close_a",
        # Earlier pre-match price, where the feed carries both. Gives us
        # closing-line MOVEMENT (open -> close) as a future feature.
        "open_h", "open_d", "open_a",
        "market_elo_diff",
        # Raw target columns for HT/corners/cards Poisson training
        "HTHG", "HTAG", "HC", "AC", "HY", "AY",
    ]
    keep = [c for c in keep if c in df.columns]
    df = df[keep].dropna(subset=["home_pts_last5", "away_pts_last5"]).reset_index(drop=True)
    df.to_parquet(out, index=False)
    # Written with the parquet so the two always describe the same history;
    # club.train reads it for the model's team snapshot.
    with open(data_dir / TEAM_STATE_FILE, "w") as fh:
        json.dump(state, fh, indent=0, sort_keys=True)
    print(f"  → saved {out.name} ({len(df):,} rows, {len(keep)} cols)  ·  "
          f"H={(df['target']==0).mean():.1%} D={(df['target']==1).mean():.1%} "
          f"A={(df['target']==2).mean():.1%}")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--league", default=None)
    args = p.parse_args()
    codes = [args.league] if args.league else all_codes()
    for c in codes:
        try:
            build_league(c)
        except FileNotFoundError as e:
            print(f"  ! {c}: {e}")
    print("\n→ Next: python -m club.tune --league <code>  &&  python -m club.train --league <code>")


if __name__ == "__main__":
    main()
