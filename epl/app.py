"""
Streamlit dashboard — Premier League predictor.

Three tabs:
  1. Match Predictor — pick any two teams → full markets & scorelines.
  2. Season Simulator — Monte Carlo league table (title / top-4 / relegation odds).
  3. Model Metrics — accuracy vs Bet365 baseline, feature importances.

Run:  streamlit run epl/app.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import json

import pandas as pd
import streamlit as st

from epl.predict import load_artifacts, predict_match, to_odds

ROOT = Path(__file__).resolve().parent
SEASON_CSV = ROOT / "data" / "season_probs.csv"
METRICS_JSON = ROOT / "models" / "metrics.json"

st.set_page_config(page_title="Premier League AI Predictor",
                   page_icon="⚽", layout="wide")

st.markdown(
    """
    <div style='text-align:center'>
    <h1 style='margin-bottom:0;'>⚽ Premier League AI Predictor</h1>
    <p style='color:#888;margin-top:4px'>
      XGBoost + LightGBM ensemble · Poisson goal model · Season Monte Carlo simulation
    </p>
    </div>
    """,
    unsafe_allow_html=True,
)

try:
    artifacts = load_artifacts()
    teams = artifacts["teams"]
except FileNotFoundError:
    st.error("Model not trained yet. Run:  `python -m epl.train`")
    st.stop()


# --- Reusable helpers ---------------------------------------------------------
def market_row(label: str, options: list[tuple[str, float]]) -> None:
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


def render_markets(r: dict, home: str, away: str) -> None:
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
        (f"{home} keep CS", r["clean_sheet_home"]),
        (f"{away} keep CS", r["clean_sheet_away"]),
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
    market_row("Half-time result", [
        (f"{home}", r["ht_home"]),
        ("Draw", r["ht_draw"]),
        (f"{away}", r["ht_away"]),
    ])


def render_correct_score_grid(r: dict) -> None:
    st.subheader("🎯 Top 5 correct scores")
    scores_df = pd.DataFrame([
        {"Score": f"{s['h']}-{s['a']}", "Probability": s["p"], "Odds": to_odds(s["p"])}
        for s in r["top_scores"]
    ])
    scores_df["Probability"] = (scores_df["Probability"] * 100).round(2).astype(str) + " %"
    st.dataframe(scores_df, hide_index=True, use_container_width=False)


# --- Tabs ---------------------------------------------------------------------
tab_match, tab_season, tab_metrics = st.tabs(
    ["🎯 Match Predictor", "🏆 Season Simulator", "📈 Model Metrics"]
)

# --- Match Predictor ----------------------------------------------------------
with tab_match:
    c1, c2, c3 = st.columns([2, 2, 1])
    with c1:
        home = st.selectbox("Home team", teams, index=teams.index("Man City")
                            if "Man City" in teams else 0)
    with c2:
        away = st.selectbox("Away team", teams, index=teams.index("Arsenal")
                            if "Arsenal" in teams else 1)
    with c3:
        boost = st.checkbox("Draw boost", value=False,
                            help="Off (default) → best accuracy. On → recovers "
                                 "draw predictions (F1 ↑, accuracy ↓ ~2pp).")

    if home == away:
        st.warning("Pick two different teams.")
    else:
        r = predict_match(home, away, use_draw_boost=boost)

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
            render_correct_score_grid(r)

        st.markdown("---")
        render_markets(r, home, away)

# --- Season Simulator ---------------------------------------------------------
with tab_season:
    if not SEASON_CSV.exists():
        st.warning(
            "Season odds not computed yet.\n\n"
            "Run:  `python -m epl.simulate_season`\n\n"
            "(this simulates the full 2026/27 season using cached lambdas — "
            "takes ~2 min for 5,000 sims)"
        )
    else:
        df = pd.read_csv(SEASON_CSV)
        st.subheader("Predicted final table — 5,000 Monte Carlo simulations")

        c1, c2, c3, c4 = st.columns(4)
        title_pick = df.nlargest(1, "P_title").iloc[0]
        c1.metric("Title favourite", title_pick["team"], f"{title_pick['P_title']:.0%}")
        top4_bar = int((df["P_top4"] > 0.5).sum())
        c2.metric("Teams >50% top 4", top4_bar)
        rel_pick = df.nlargest(1, "P_relegation").iloc[0]
        c3.metric("Relegation risk #1", rel_pick["team"], f"{rel_pick['P_relegation']:.0%}")
        c4.metric("Total teams", len(df))

        st.write("")
        display = df.copy()
        display["Title %"] = (display["P_title"] * 100).round(1)
        display["Top 4 %"] = (display["P_top4"] * 100).round(1)
        display["Top 6 %"] = (display["P_top6"] * 100).round(1)
        display["Relegation %"] = (display["P_relegation"] * 100).round(1)
        display["Avg points"] = display["avg_points"].round(1)
        display["Avg pos"] = display["avg_position"].round(1)
        display["Title odds"] = display["P_title"].apply(to_odds)
        st.dataframe(
            display[["team", "Avg points", "Avg pos", "Title %", "Title odds",
                     "Top 4 %", "Top 6 %", "Relegation %"]],
            hide_index=True,
            use_container_width=True,
        )
        st.subheader("Title race — top 8 by probability")
        st.bar_chart(df.head(8).set_index("team")["P_title"])

# --- Model Metrics ------------------------------------------------------------
with tab_metrics:
    if not METRICS_JSON.exists():
        st.info("Train first: `python -m epl.train`")
    else:
        m = json.loads(METRICS_JSON.read_text())
        st.subheader("Test-set performance")
        st.caption(f"Test seasons: {', '.join(m.get('test_seasons', []))} · "
                   f"{m.get('test_n', 0)} matches")

        rows = []
        for name in ["bookmaker_baseline", "xgb", "lgb", "blend"]:
            r = m.get(name, {})
            if "accuracy" not in r:
                continue
            rows.append({
                "Model": {"bookmaker_baseline": "Bet365 baseline",
                          "xgb": "XGBoost", "lgb": "LightGBM",
                          "blend": "Ensemble blend"}[name],
                "Accuracy": f"{r['accuracy']:.1%}",
                "Log-loss": f"{r['log_loss']:.3f}",
                "F1 macro": f"{r['f1_macro']:.3f}",
            })
        st.dataframe(pd.DataFrame(rows), hide_index=True, use_container_width=True)

        st.subheader("Poisson goal-model MAE")
        p = m.get("poisson", {})
        c1, c2 = st.columns(2)
        c1.metric("MAE — home goals", f"{p.get('mae_home_goals', 0):.3f}")
        c2.metric("MAE — away goals", f"{p.get('mae_away_goals', 0):.3f}")

        st.caption(f"Ensemble weight: XGB {m.get('blend_weight_xgb', 0):.2f}  ·  "
                   f"LGB {1 - m.get('blend_weight_xgb', 0):.2f}  ·  "
                   f"Optional draw boost: {m.get('optimal_draw_boost', 1.0):.2f}")

st.markdown("---")
st.caption("Data: football-data.co.uk · Model: XGBoost + LightGBM ensemble + XGBoost Poisson · "
           "Odds shown are fair (no bookmaker margin).")
