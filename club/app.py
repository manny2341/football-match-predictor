"""
Unified Streamlit dashboard — supports all 5 top leagues.

Sidebar league selector drives every tab.
Run:  streamlit run club/app.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd
import streamlit as st

from club.leagues import LEAGUES, DEFAULT_LEAGUE, league_data_dir, league_models_dir
from club.predict import load_artifacts, predict_match, to_odds
from club.top_picks import rank_top_picks, render_pick_text

# Optional Nigeria-region gate. When BankerAI launches, set CLUB_GEO_LOCK=1 to
# only serve Africa-region traffic. During local dev leave it unset.
import os as _os
if _os.environ.get("CLUB_GEO_LOCK") == "1":
    from nigeria.geo import block_if_not_allowed
    block_if_not_allowed()

ROOT = Path(__file__).resolve().parent

st.set_page_config(page_title="Top-5 Leagues AI Predictor",
                   page_icon="⚽", layout="wide")

# --- Sidebar: league selector -------------------------------------------------
st.sidebar.markdown("## ⚽ League")
league_choices = {f"{v['flag']}  {v['name']}": k for k, v in LEAGUES.items()}
choice = st.sidebar.selectbox(
    "Choose competition", list(league_choices.keys()),
    index=list(league_choices.values()).index(DEFAULT_LEAGUE),
)
LEAGUE = league_choices[choice]
INFO = LEAGUES[LEAGUE]

st.sidebar.markdown("---")
st.sidebar.caption(f"**Country:** {INFO['country']}")
st.sidebar.caption(f"**League code:** {LEAGUE}")

# Model metadata
metrics_path = league_models_dir(LEAGUE, ROOT) / "metrics.json"
if metrics_path.exists():
    m = json.loads(metrics_path.read_text())
    st.sidebar.caption(f"**Test:** {m.get('test_n', 0)} matches")
    b = m.get("bookmaker_baseline", {})
    blend = m.get("blend", {})
    if "accuracy" in b:
        st.sidebar.caption(
            f"**Bet365 Acc:** {b['accuracy']:.1%} · LogLoss {b['log_loss']:.3f}"
        )
    if "accuracy" in blend:
        st.sidebar.caption(
            f"**Model Acc:**   {blend['accuracy']:.1%} · LogLoss {blend['log_loss']:.3f}"
        )

st.sidebar.markdown("---")
st.sidebar.markdown("**Other leagues** — same model, one click away 👆")

st.markdown(
    f"""
    <div style='text-align:center'>
    <h1 style='margin-bottom:0;'>{INFO['flag']} {INFO['name']} — AI Predictor</h1>
    <p style='color:#888;margin-top:4px'>
      XGBoost + LightGBM ensemble · Poisson goal model · Season Monte Carlo simulation
    </p>
    </div>
    """,
    unsafe_allow_html=True,
)

try:
    artifacts = load_artifacts(LEAGUE)
    teams = artifacts["teams"]
except FileNotFoundError:
    st.error(f"No model for {LEAGUE} — run `python -m club.train --league {LEAGUE}`")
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
            f"</div>", unsafe_allow_html=True,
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
    market_row("Both teams to score", [("Yes", r["btts_yes"]), ("No", r["btts_no"])])
    st.write("")
    market_row("Total goals — O/U 2.5", [("Over 2.5", r["over_2_5"]), ("Under 2.5", r["under_2_5"])])
    market_row("Total goals — O/U 1.5", [("Over 1.5", r["over_1_5"]), ("Under 1.5", r["under_1_5"])])
    market_row("Total goals — O/U 3.5", [("Over 3.5", r["over_3_5"]), ("Under 3.5", r["under_3_5"])])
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
        (f"{home}", r["ht_home"]), ("Draw", r["ht_draw"]), (f"{away}", r["ht_away"]),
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
tab_match, tab_picks, tab_leaderboard, tab_season, tab_metrics = st.tabs(
    ["🎯 Match Predictor", "🔥 Top Picks", "🏆 Leaderboard",
     "📅 Season Simulator", "📈 Model Metrics"]
)

# --- Match Predictor ----------------------------------------------------------
with tab_match:
    c1, c2, c3 = st.columns([2, 2, 1])
    with c1:
        home = st.selectbox("Home team", teams, key=f"home_{LEAGUE}")
    with c2:
        away = st.selectbox("Away team", teams, key=f"away_{LEAGUE}",
                            index=min(1, len(teams) - 1))
    with c3:
        boost = st.checkbox("Draw boost", value=False,
                            help="Off (default) → best accuracy.  "
                                 "On → recovers draw predictions.")

    if home == away:
        st.warning("Pick two different teams.")
    else:
        r = predict_match(home, away, league=LEAGUE, use_draw_boost=boost)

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

# --- Top Picks ---------------------------------------------------------------
with tab_picks:
    st.subheader("Top-N picks by estimated chance across all 12 leagues")
    st.caption(
        "Estimated-chance ranking = max_prob × margin × (1 + 2·edge).  "
        "**Backtest** replays the last matchday of 2025/26 and shows model calls "
        "vs actual results.  **Upcoming** switches to real fixtures once "
        "seasons kick off in August."
    )

    ctrl1, ctrl2, ctrl3, ctrl4 = st.columns([1, 1, 1.4, 1])
    with ctrl1:
        picks_mode = st.radio("Data", ["backtest", "upcoming"], horizontal=True)
    with ctrl2:
        n_picks = st.slider("How many picks", 5, 25, 10)
    with ctrl3:
        edge_only = st.checkbox("Bet365 edge filter", value=False,
                                help="Show only picks where the model's probability "
                                     "exceeds Bet365's implied probability by ≥ 3%.")
        edge_val = 0.03 if edge_only else None
    with ctrl4:
        if st.button("🔄 Refresh", use_container_width=True):
            st.cache_data.clear()

    @st.cache_data(ttl=300)
    def _cached_picks(mode: str, n: int, edge: float | None) -> list[dict]:
        return rank_top_picks(n=n, mode=mode, edge_filter=edge)

    picks = _cached_picks(picks_mode, n_picks, edge_val)

    if not picks:
        st.warning("No picks — either fixtures aren't populated yet (upcoming mode "
                   "during off-season), or the edge filter is too strict.")
    else:
        correct = sum(1 for p in picks if p["correct"] is True)
        scored = sum(1 for p in picks if p["correct"] is not None)
        c1, c2, c3, c4 = st.columns(4)
        c1.metric("Picks shown", len(picks))
        if scored:
            c2.metric("Backtest accuracy", f"{correct}/{scored}",
                      f"{correct / scored:.0%}")
        else:
            c2.metric("Backtest accuracy", "n/a (upcoming)")
        c3.metric("Avg estimated chance", f"{sum(p['pick_prob'] for p in picks) / len(picks):.0%}")
        with_edge = [p for p in picks if p["book_odds"] is not None]
        if with_edge:
            c4.metric("Avg edge vs book", f"{sum(p['edge'] for p in with_edge) / len(with_edge):+.1%}")
        else:
            c4.metric("Avg edge vs book", "n/a")

        st.write("")
        for i, p in enumerate(picks, 1):
            correct_str = ""
            if p["correct"] is True:
                correct_str = "  ✅"
            elif p["correct"] is False:
                correct_str = "  ❌"

            with st.container(border=True):
                head_c1, head_c2, head_c3 = st.columns([3, 2, 2])
                head_c1.markdown(
                    f"### #{i} · {p['flag']} {p['league_name']}{correct_str}\n"
                    f"**{p['home']}** vs **{p['away']}**"
                )
                head_c2.metric(
                    "Pick", p["pick_team"],
                    f"@ {p['fair_odds']} · {p['pick_prob']:.0%}",
                )
                if p["book_odds"] is not None:
                    head_c3.metric(
                        "Edge vs Bet365", f"{p['edge']:+.1%}",
                        f"Bet365 @ {p['book_odds']}",
                    )
                else:
                    head_c3.metric("Ranking score",
                                   f"{p['confidence']:.3f}")

                # Score row
                s_c1, s_c2, s_c3 = st.columns([1.4, 1.4, 2.2])
                s_c1.markdown(
                    f"**Expected score**  \n"
                    f"{p['home']} {p['expected_score'][0]} – "
                    f"{p['expected_score'][1]} {p['away']}"
                )
                if p["actual_score"] is not None:
                    s_c2.markdown(
                        f"**Actual score**  \n"
                        f"{p['home']} {p['actual_score'][0]} – "
                        f"{p['actual_score'][1]} {p['away']}"
                    )
                else:
                    date_str = (p["date"].strftime("%a %d %b %H:%M UTC")
                                if pd.notna(p["date"]) else "TBD")
                    s_c2.markdown(f"**Kickoff**  \n{date_str}")
                s_c3.markdown(
                    f"**Model probs**  \n"
                    f"H {p['p_home']:.0%} · D {p['p_draw']:.0%} · A {p['p_away']:.0%}"
                )

                st.markdown("**Why the model backs this:**")
                for r in p["reasons"]:
                    st.markdown(f"- {r}")

        st.download_button(
            "📥 Download picks as text",
            "\n\n\n".join(render_pick_text(p) for p in picks),
            file_name=f"top_picks_{picks_mode}.txt",
        )

# --- Leaderboard --------------------------------------------------------------
with tab_leaderboard:
    st.subheader("🏆 Model hit-rate leaderboard")
    st.caption("Every pick the model has emitted whose outcome is known. "
               "Live picks join automatically once matches finish.")

    try:
        from nigeria.db import get_conn as _get_conn, ensure_schema as _ensure
        _ensure()
        with _get_conn() as _c:
            _picks = pd.read_sql_query(
                "SELECT * FROM picks_history WHERE correct IS NOT NULL",
                _c,
            )
    except Exception as e:
        _picks = pd.DataFrame()
        st.info(f"Leaderboard DB not initialised yet: {e}. "
                "Run `python -m nigeria.seed_leaderboard` to seed with backtest data.")

    if _picks.empty:
        st.info("No scored picks yet. Run `python -m nigeria.seed_leaderboard` "
                "to seed with backtest data.")
    else:
        # Overall metrics
        total = len(_picks)
        correct = int(_picks["correct"].sum())
        rate = correct / total if total else 0
        avg_conf = _picks["pick_prob"].mean()

        c1, c2, c3, c4 = st.columns(4)
        c1.metric("Total picks scored", total)
        c2.metric("Correct", correct)
        c3.metric("Hit rate", f"{rate:.1%}")
        c4.metric("Avg estimated chance", f"{avg_conf:.1%}")

        st.write("")

        # Per-league breakdown
        st.subheader("Per-league hit rate")
        per_league = (
            _picks.groupby("league")
            .agg(correct=("correct", "sum"), total=("correct", "count"),
                 avg_conf=("pick_prob", "mean"))
            .reset_index()
        )
        per_league["hit_rate"] = per_league["correct"] / per_league["total"]
        per_league["League"] = per_league["league"].map(
            lambda c: f"{LEAGUES[c]['flag']} {LEAGUES[c]['name']}"
            if c in LEAGUES else c
        )
        per_league = per_league.sort_values("hit_rate", ascending=False)
        per_league["Hit %"] = (per_league["hit_rate"] * 100).round(1)
        per_league["Conf %"] = (per_league["avg_conf"] * 100).round(1)
        st.dataframe(
            per_league[["League", "Hit %", "correct", "total", "Conf %"]]
                .rename(columns={"correct": "Correct", "total": "Picks"}),
            hide_index=True, use_container_width=True,
        )
        st.bar_chart(per_league.set_index("League")["hit_rate"])

        # By confidence bucket
        st.subheader("Hit rate by estimated-chance tier")
        buckets = [(0.0, 0.50, "< 50%"), (0.50, 0.60, "50–60%"),
                   (0.60, 0.70, "60–70%"), (0.70, 0.80, "70–80%"),
                   (0.80, 1.0, "≥ 80%")]
        bkt_rows = []
        for lo, hi, label in buckets:
            sub = _picks[(_picks["pick_prob"] >= lo) & (_picks["pick_prob"] < hi + 1e-9)]
            if sub.empty:
                continue
            bkt_rows.append({
                "Estimated chance": label,
                "Picks": len(sub),
                "Correct": int(sub["correct"].sum()),
                "Hit %": round(sub["correct"].mean() * 100, 1),
            })
        if bkt_rows:
            st.dataframe(pd.DataFrame(bkt_rows), hide_index=True,
                         use_container_width=True)

        # Recent picks table
        with st.expander("📋 Last 30 picks"):
            recent = _picks.tail(30).copy()
            recent["Result"] = recent["correct"].map({1: "✅", 0: "❌"})
            recent["League"] = recent["league"].map(
                lambda c: LEAGUES[c]["flag"] if c in LEAGUES else c)
            recent["Score"] = recent.apply(
                lambda r: f"{int(r['actual_h'])}-{int(r['actual_a'])}"
                if pd.notna(r["actual_h"]) else "?", axis=1)
            recent["Estimated chance"] = (recent["pick_prob"] * 100).round(0).astype(int).astype(str) + "%"
            st.dataframe(
                recent[["League", "home", "away", "pick_team",
                        "Estimated chance", "Score", "Result"]]
                    .rename(columns={"home": "Home", "away": "Away",
                                     "pick_team": "Pick"}),
                hide_index=True, use_container_width=True,
            )

# --- Season Simulator ---------------------------------------------------------
with tab_season:
    season_csv = league_data_dir(LEAGUE, ROOT) / "season_probs.csv"
    if not season_csv.exists():
        st.warning(
            f"Season simulation for {INFO['name']} not run yet.\n\n"
            f"Run: `python -m club.simulate_season --league {LEAGUE}`"
        )
    else:
        df = pd.read_csv(season_csv)
        st.subheader(f"Predicted 2026/27 final table — {len(df)} teams")

        c1, c2, c3, c4 = st.columns(4)
        title_pick = df.nlargest(1, "P_title").iloc[0]
        c1.metric("Title favourite", title_pick["team"], f"{title_pick['P_title']:.0%}")
        c2.metric("Teams >50% top-4", int((df["P_top4"] > 0.5).sum()))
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
            hide_index=True, use_container_width=True,
        )
        st.subheader("Title race — top 8")
        st.bar_chart(df.head(8).set_index("team")["P_title"])

# --- Model Metrics ------------------------------------------------------------
with tab_metrics:
    if not metrics_path.exists():
        st.info(f"Train first: `python -m club.train --league {LEAGUE}`")
    else:
        m = json.loads(metrics_path.read_text())
        st.subheader(f"Test-set performance — {INFO['name']}")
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

        st.caption(
            f"Ensemble weight: XGB {m.get('blend_weight_xgb', 0):.2f}  ·  "
            f"LGB {1 - m.get('blend_weight_xgb', 0):.2f}  ·  "
            f"Optional draw boost: {m.get('optimal_draw_boost', 1.0):.2f}"
        )

        # Compare all 5 leagues at a glance
        st.subheader("Cross-league leaderboard")
        cross = []
        for code, info in LEAGUES.items():
            mp = league_models_dir(code, ROOT) / "metrics.json"
            if not mp.exists():
                continue
            md = json.loads(mp.read_text())
            book = md.get("bookmaker_baseline", {})
            blend = md.get("blend", {})
            if "accuracy" not in book or "accuracy" not in blend:
                continue
            cross.append({
                "League": f"{info['flag']} {info['name']}",
                "Book Acc": f"{book['accuracy']:.1%}",
                "Model Acc": f"{blend['accuracy']:.1%}",
                "Gap (pp)": f"{(blend['accuracy'] - book['accuracy']) * 100:+.1f}",
                "Book LL": f"{book['log_loss']:.3f}",
                "Model LL": f"{blend['log_loss']:.3f}",
            })
        st.dataframe(pd.DataFrame(cross), hide_index=True, use_container_width=True)

st.markdown("---")
st.caption("Data: football-data.co.uk · Model: XGBoost + LightGBM ensemble + XGBoost Poisson · "
           "Odds shown are fair (no bookmaker margin).")
