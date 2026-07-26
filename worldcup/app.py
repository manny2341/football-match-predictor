"""
Streamlit dashboard — World Cup 2026 Predictor.

Three tabs:
  1. Match Predictor      — pick any two teams → full markets & scorelines.
  2. Pre-Tournament Odds  — Monte Carlo championship probabilities per team.
  3. Live 2026            — real 2026 WC fixtures + live-updated odds + per-match markets.

Run:  streamlit run worldcup/app.py
"""
from __future__ import annotations

import sys
from pathlib import Path

# Streamlit puts the app's own dir on sys.path; we need the parent so
# `from worldcup.predict import ...` resolves.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd
import streamlit as st

from worldcup.predict import load_artifacts, predict_match, to_odds

ROOT = Path(__file__).resolve().parent
TOURNAMENT_CSV = ROOT / "data" / "tournament_probs.csv"
LIVE_CSV = ROOT / "data" / "tournament_probs_live.csv"
LIVE_MATCHES_CSV = ROOT / "data" / "live_matches.csv"

st.set_page_config(page_title="World Cup 2026 AI Predictor",
                   page_icon="🏆", layout="wide")

st.markdown(
    """
    <div style='text-align:center'>
    <h1 style='margin-bottom:0;'>🏆 World Cup 2026 AI Predictor</h1>
    <p style='color:#888;margin-top:4px'>
      XGBoost classifier + Poisson goal model · Monte Carlo tournament simulation
    </p>
    </div>
    """,
    unsafe_allow_html=True,
)

try:
    artifacts = load_artifacts()
    teams = artifacts["teams"]
except FileNotFoundError:
    st.error("Model not trained yet. Run:  `python -m worldcup.train`")
    st.stop()


# --- Reusable helpers ---------------------------------------------------------
def market_row(label: str, options: list[tuple[str, float]]) -> None:
    """Render one market as a row of columns: label + N options with % and odds."""
    cols = st.columns([2] + [3] * len(options))
    cols[0].markdown(f"**{label}**")
    for i, (opt_name, p) in enumerate(options, start=1):
        cols[i].markdown(
            f"<div style='padding:6px 10px;border-radius:8px;background:#1e2530;"
            f"color:#f5f5f5;'>"
            f"<div style='font-size:12px;color:#8892a0'>{opt_name}</div>"
            f"<div style='font-size:16px;font-weight:600'>{p:.1%}</div>"
            f"<div style='font-size:11px;color:#5aa9ff'>@ {to_odds(p)}</div>"
            f"</div>",
            unsafe_allow_html=True,
        )


def render_markets(r: dict, home: str, away: str, show_ht: bool = True) -> None:
    st.subheader("📊 Markets")
    market_row("1X2 · Full time", [
        (f"{home} win", r["p_home"]),
        ("Draw", r["p_draw"]),
        (f"{away} win", r["p_away"]),
    ])
    st.write("")
    market_row("Double chance", [
        (f"{home} or Draw", r["p_home"] + r["p_draw"]),
        (f"{away} or Draw", r["p_away"] + r["p_draw"]),
        (f"{home} or {away}", r["p_home"] + r["p_away"]),
    ])
    st.write("")
    market_row("Both teams to score", [
        ("Yes", r["btts_yes"]),
        ("No", r["btts_no"]),
    ])
    st.write("")
    market_row("Total goals — Over/Under 2.5", [
        ("Over 2.5", r["over_2_5"]),
        ("Under 2.5", r["under_2_5"]),
    ])
    market_row("Total goals — Over/Under 1.5", [
        ("Over 1.5", r["over_1_5"]),
        ("Under 1.5", r["under_1_5"]),
    ])
    market_row("Total goals — Over/Under 3.5", [
        ("Over 3.5", r["over_3_5"]),
        ("Under 3.5", r["under_3_5"]),
    ])
    st.write("")
    market_row("Clean sheet (opponent scores 0)", [
        (f"{home} keep clean sheet", r["clean_sheet_home"]),
        (f"{away} keep clean sheet", r["clean_sheet_away"]),
    ])
    st.write("")
    market_row(f"{home} — winning margin", [
        ("by 1", r["home_margin_1"]),
        ("by 2", r["home_margin_2"]),
        ("by 3+", r["home_margin_3plus"]),
    ])
    market_row(f"{away} — winning margin", [
        ("by 1", r["away_margin_1"]),
        ("by 2", r["away_margin_2"]),
        ("by 3+", r["away_margin_3plus"]),
    ])
    st.write("")
    market_row("Knockout — ends level after 90 min", [
        ("Yes → ET/pens", r["draw_at_90"]),
        ("No → decided in 90", 1 - r["draw_at_90"]),
    ])
    if show_ht:
        st.write("")
        market_row("Half-time result", [
            (f"{home}", r["ht_home"]),
            ("Draw", r["ht_draw"]),
            (f"{away}", r["ht_away"]),
        ])


def render_correct_score_grid(r: dict, home: str, away: str) -> None:
    st.subheader("🎯 Top 5 correct scores")
    scores_df = pd.DataFrame([
        {"Score": f"{s['h']}-{s['a']}", "Probability": s["p"], "Odds": to_odds(s["p"])}
        for s in r["top_scores"]
    ])
    scores_df["Probability"] = (scores_df["Probability"] * 100).round(2).astype(str) + " %"
    st.dataframe(scores_df, hide_index=True, use_container_width=False)


# --- Tabs ---------------------------------------------------------------------
tab_match, tab_tournament, tab_live = st.tabs(
    ["🎯 Match Predictor", "🏆 Pre-Tournament Odds", "🔴 Live 2026"]
)

# --- Match Predictor ----------------------------------------------------------
with tab_match:
    c1, c2, c3, c4 = st.columns([2, 2, 1, 1])
    with c1:
        home = st.selectbox("Home / Team A", teams, index=teams.index("Argentina")
                            if "Argentina" in teams else 0)
    with c2:
        away = st.selectbox("Away / Team B", teams, index=teams.index("France")
                            if "France" in teams else 1)
    with c3:
        neutral = st.checkbox("Neutral venue", value=True)
    with c4:
        boost = st.checkbox(
            "Draw boost", value=False,
            help="Off (default) → best accuracy. On → recovers draw predictions (F1 ↑, "
                 "accuracy ↓ ~2pp).",
        )

    if home == away:
        st.warning("Pick two different teams.")
    else:
        r = predict_match(home, away, neutral=neutral, use_draw_boost=boost)

        top1, top2 = st.columns([3, 2])
        with top1:
            st.subheader("Result probabilities")
            m1, m2, m3 = st.columns(3)
            m1.metric(f"{home} win", f"{r['p_home']:.1%}", f"@ {to_odds(r['p_home'])}")
            m2.metric("Draw", f"{r['p_draw']:.1%}", f"@ {to_odds(r['p_draw'])}")
            m3.metric(f"{away} win", f"{r['p_away']:.1%}", f"@ {to_odds(r['p_away'])}")

            s1, s2 = st.columns(2)
            s1.metric(f"Expected goals — {home}", f"{r['lambda_home']:.2f}")
            s2.metric(f"Expected goals — {away}", f"{r['lambda_away']:.2f}")

            h, a = r["most_likely_score"]
            st.info(f"Most likely score:  **{home} {h} – {a} {away}**")

        with top2:
            render_correct_score_grid(r, home, away)

        st.markdown("---")
        render_markets(r, home, away)

# --- Tournament Odds ----------------------------------------------------------
with tab_tournament:
    if not TOURNAMENT_CSV.exists():
        st.warning("Tournament probabilities not computed yet.\n\n"
                   "Run:  `python -m worldcup.simulate`")
    else:
        df = pd.read_csv(TOURNAMENT_CSV)
        st.subheader("Championship probability (10,000 simulations)")
        display = df.assign(
            **{
                "Win %": (df["P_W"] * 100).round(1),
                "Win odds": df["P_W"].apply(to_odds),
                "Final %": (df["P_F"] * 100).round(1),
                "Semi %": (df["P_SF"] * 100).round(1),
                "QF %": (df["P_QF"] * 100).round(1),
            }
        )[["team", "Win %", "Win odds", "Final %", "Semi %", "QF %"]]
        st.dataframe(display, hide_index=True, use_container_width=True)
        st.bar_chart(df.head(12).set_index("team")["P_W"])

# --- Live 2026 ----------------------------------------------------------------
with tab_live:
    if not LIVE_MATCHES_CSV.exists():
        st.warning(
            "No live data yet.\n\n"
            "1. `python -m worldcup.seed_live`  (uses historical Kaggle CSV)\n"
            "2. `python -m worldcup.simulate live`\n\n"
            "Or, for real-time updates:\n"
            "  export FOOTBALL_DATA_API_KEY=xxxxx  &&  python -m worldcup.live_results"
        )
    else:
        matches = pd.read_csv(LIVE_MATCHES_CSV, parse_dates=["utc_date"])
        finished = matches[matches["status"] == "FINISHED"]
        upcoming = matches[matches["status"].isin(["SCHEDULED", "TIMED", "IN_PLAY", "PAUSED"])]

        c1, c2, c3 = st.columns(3)
        c1.metric("Matches finished", len(finished))
        c2.metric("Upcoming", len(upcoming))
        if not upcoming.empty:
            nxt = upcoming.iloc[0]
            c3.metric("Next kickoff (UTC)", nxt["utc_date"].strftime("%b %d %H:%M"))

        st.subheader("🔜 Next round — full markets per match")
        pending_stages = upcoming["stage"].dropna().unique().tolist()
        if pending_stages:
            next_stage = pending_stages[0]
            st.caption(f"Stage: **{next_stage}**")
            for row in upcoming[upcoming["stage"] == next_stage].itertuples(index=False):
                with st.expander(f"⚽ {row.home_team} vs {row.away_team}  "
                                 f"·  {row.utc_date.strftime('%b %d %H:%M')}"):
                    try:
                        p = predict_match(row.home_team, row.away_team, neutral=True)

                        h1, h2, h3, h4, h5 = st.columns(5)
                        h1.metric(f"{row.home_team}", f"{p['p_home']:.0%}",
                                  f"@ {to_odds(p['p_home'])}")
                        h2.metric("Draw", f"{p['p_draw']:.0%}",
                                  f"@ {to_odds(p['p_draw'])}")
                        h3.metric(f"{row.away_team}", f"{p['p_away']:.0%}",
                                  f"@ {to_odds(p['p_away'])}")
                        h4.metric("BTTS Yes", f"{p['btts_yes']:.0%}",
                                  f"@ {to_odds(p['btts_yes'])}")
                        h5.metric("Over 2.5", f"{p['over_2_5']:.0%}",
                                  f"@ {to_odds(p['over_2_5'])}")

                        i1, i2, i3, i4 = st.columns(4)
                        s = p["most_likely_score"]
                        i1.metric("Score", f"{s[0]}-{s[1]}")
                        i2.metric("Draw @ 90'", f"{p['draw_at_90']:.0%}",
                                  f"@ {to_odds(p['draw_at_90'])}")
                        i3.metric(f"{row.home_team} clean sheet",
                                  f"{p['clean_sheet_home']:.0%}",
                                  f"@ {to_odds(p['clean_sheet_home'])}",
                                  help=f"Probability {row.away_team} scores zero")
                        i4.metric(f"{row.away_team} clean sheet",
                                  f"{p['clean_sheet_away']:.0%}",
                                  f"@ {to_odds(p['clean_sheet_away'])}",
                                  help=f"Probability {row.home_team} scores zero")

                        with st.expander("More markets"):
                            render_markets(p, row.home_team, row.away_team, show_ht=False)
                            render_correct_score_grid(p, row.home_team, row.away_team)
                    except Exception as e:
                        st.write(f"— model can't score this match: {e}")

        if LIVE_CSV.exists():
            st.subheader("🏆 Live championship odds (post-simulation)")
            live = pd.read_csv(LIVE_CSV)
            live_display = live.assign(
                **{
                    "Win %": (live["P_W"] * 100).round(1),
                    "Win odds": live["P_W"].apply(to_odds),
                }
            )
            cols_extra = [c for c in live.columns
                          if c.startswith("P_") and c != "P_W"]
            st.dataframe(
                live_display[["team", "Win %", "Win odds"] + cols_extra],
                hide_index=True,
                use_container_width=True,
            )
            st.bar_chart(live.head(10).set_index("team")["P_W"])
        else:
            st.info("Run `python -m worldcup.simulate live` to compute live championship odds.")

        with st.expander("📋 All finished matches"):
            st.dataframe(
                finished[["utc_date", "stage", "home_team", "home_score",
                          "away_score", "away_team"]]
                    .sort_values("utc_date", ascending=False),
                hide_index=True,
                use_container_width=True,
            )

st.markdown("---")
st.caption("Data: martj42/international_results · Model: XGBoost + Poisson ensemble · "
           "Odds shown are fair (no bookmaker margin).")
