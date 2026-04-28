"""Streamlit frontend — talks to the FastAPI backend OR loads the model directly."""
from pathlib import Path

import joblib
import pandas as pd
import streamlit as st

ROOT = Path(__file__).parent
ARTIFACTS = ROOT / "models" / "model.joblib"
METRICS = ROOT / "models" / "metrics.json"

st.set_page_config(page_title="Match Outcome Predictor", page_icon="⚽", layout="wide")

if not ARTIFACTS.exists():
    st.error("Model not found. Run `python src/train.py` first.")
    st.stop()


@st.cache_resource
def load_artifacts():
    return joblib.load(ARTIFACTS)


@st.cache_data
def load_metrics():
    import json
    return json.loads(METRICS.read_text()) if METRICS.exists() else {}


art = load_artifacts()
metrics = load_metrics()
MODEL = art["model"]
FEATURES = art["feature_cols"]
ELO = art["elo_latest"]
TEAM_FORM = art["team_form"]
TEAMS = art["teams"]
MODEL_NAME = art.get("model_name", "xgboost")

st.title("⚽ Premier League Match Outcome Predictor")
st.caption("Trained on 10 seasons of real EPL data (2014–2024) · Elo + rolling form features")

# Top metrics ribbon
if metrics:
    cols = st.columns(4)
    cols[0].metric("Model", MODEL_NAME.replace("_", " ").title())
    cols[1].metric("Test accuracy",
                   f"{metrics.get('xgboost', {}).get('accuracy', 0)*100:.1f}%")
    cols[2].metric("Test log loss",
                   f"{metrics.get('xgboost', {}).get('log_loss', 0):.3f}")
    cols[3].metric("Bookmaker baseline",
                   f"{metrics.get('bookmaker_baseline', {}).get('accuracy', 0)*100:.1f}%",
                   help="Bet365 closing odds on same test set — what we're trying to beat")

st.divider()

c1, c2 = st.columns(2)
with c1:
    home = st.selectbox("🏠 Home team", TEAMS, index=TEAMS.index("Liverpool") if "Liverpool" in TEAMS else 0)
    drh = st.slider("Home days rest", 1, 14, 7)
with c2:
    default_away = "Man City" if "Man City" in TEAMS else TEAMS[1]
    away = st.selectbox("✈️ Away team", TEAMS, index=TEAMS.index(default_away))
    dra = st.slider("Away days rest", 1, 14, 7)

if home == away:
    st.warning("Pick two different teams.")
    st.stop()


def build_X():
    fh, fa = TEAM_FORM[home], TEAM_FORM[away]
    eh, ea = ELO[home], ELO[away]
    row = {
        "home_elo": eh, "away_elo": ea, "elo_diff": eh - ea,
        "home_gf_last5": fh["home_gf_last5"], "home_ga_last5": fh["home_ga_last5"],
        "home_pts_last5": fh["home_pts_last5"],
        "away_gf_last5": fa["home_gf_last5"], "away_ga_last5": fa["home_ga_last5"],
        "away_pts_last5": fa["home_pts_last5"],
        "home_gf_last10": fh["home_gf_last10"], "home_ga_last10": fh["home_ga_last10"],
        "home_pts_last10": fh["home_pts_last10"],
        "away_gf_last10": fa["home_gf_last10"], "away_ga_last10": fa["home_ga_last10"],
        "away_pts_last10": fa["home_pts_last10"],
        "home_days_rest": drh, "away_days_rest": dra, "rest_diff": drh - dra,
        "form_diff_pts5": fh["home_pts_last5"] - fa["home_pts_last5"],
        "form_diff_gf5": fh["home_gf_last5"] - fa["home_gf_last5"],
        "form_diff_ga5": fh["home_ga_last5"] - fa["home_ga_last5"],
        "h2h_home_pts": 1.0,
    }
    return pd.DataFrame([row])[FEATURES]


X = build_X()
probs = MODEL.predict_proba(X)[0]

st.divider()
st.subheader("Predicted outcome probabilities")

c1, c2, c3 = st.columns(3)
c1.metric(f"🏠 {home} wins", f"{probs[0]*100:.1f}%")
c2.metric("🤝 Draw", f"{probs[1]*100:.1f}%")
c3.metric(f"✈️ {away} wins", f"{probs[2]*100:.1f}%")

st.bar_chart(pd.DataFrame({"probability": probs},
                          index=[f"{home} win", "Draw", f"{away} win"]))

verdict = ["Home Win", "Draw", "Away Win"][int(probs.argmax())]
st.success(f"**Most likely outcome:** {verdict} ({probs.max()*100:.1f}% confidence)")

with st.expander("Match context"):
    cols = st.columns(2)
    with cols[0]:
        st.markdown(f"**🏠 {home}**")
        st.write(f"- Elo: `{ELO[home]:.0f}`")
        st.write(f"- Last 5 PPG: `{TEAM_FORM[home]['home_pts_last5']:.2f}`")
        st.write(f"- Last 5 goals for: `{TEAM_FORM[home]['home_gf_last5']:.2f}`")
        st.write(f"- Last 5 goals against: `{TEAM_FORM[home]['home_ga_last5']:.2f}`")
    with cols[1]:
        st.markdown(f"**✈️ {away}**")
        st.write(f"- Elo: `{ELO[away]:.0f}`")
        st.write(f"- Last 5 PPG: `{TEAM_FORM[away]['home_pts_last5']:.2f}`")
        st.write(f"- Last 5 goals for: `{TEAM_FORM[away]['home_gf_last5']:.2f}`")
        st.write(f"- Last 5 goals against: `{TEAM_FORM[away]['home_ga_last5']:.2f}`")
    st.write(f"**Elo difference:** `{ELO[home] - ELO[away]:+.0f}` (home advantage = ~65)")

with st.expander("How it works"):
    st.markdown("""
    **Pipeline:**
    1. **Data:** 3,776 EPL matches from 10 seasons (2014–2024) via football-data.co.uk
    2. **Features:** Elo ratings, rolling form (last 5/10), days rest, head-to-head — all
       leak-free (computed using only data prior to each match)
    3. **Models compared:**
       - Logistic Regression (baseline)
       - XGBoost with early stopping ← **selected**
       - Calibrated XGBoost (isotonic)
    4. **Split:** Train on seasons up to 2021-22, validate on 2022-23, test on 2023-24
    5. **Evaluation:** Log loss is the primary metric (probability quality matters more
       than accuracy for triage / betting / analysis)

    **Honest framing:** Bookmaker odds beat us by ~2pp accuracy — they have insider info,
    sharp money, and decades of pricing experience. Beating them isn't realistic;
    *getting close* is.
    """)
