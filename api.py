"""FastAPI backend serving match outcome probabilities."""
from datetime import date
from pathlib import Path

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

ROOT = Path(__file__).parent
ARTIFACTS = ROOT / "models" / "model.joblib"

app = FastAPI(title="Football Match Outcome Predictor",
              description="Predicts H/D/A probabilities for any EPL fixture")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

if not ARTIFACTS.exists():
    raise RuntimeError("Model not found. Run `python src/train.py` first.")

art = joblib.load(ARTIFACTS)
MODEL = art["model"]
FEATURES = art["feature_cols"]
ELO = art["elo_latest"]
TEAM_FORM = art["team_form"]
TEAMS = art["teams"]
MODEL_NAME = art.get("model_name", "model")


class MatchInput(BaseModel):
    home_team: str
    away_team: str
    days_rest_home: int = 7
    days_rest_away: int = 7


def build_features(home: str, away: str, drh: int, dra: int) -> pd.DataFrame:
    if home not in ELO or away not in ELO:
        raise HTTPException(status_code=400,
                            detail=f"Unknown team. Available: {len(TEAMS)} teams.")
    fh = TEAM_FORM[home]
    fa = TEAM_FORM[away]
    home_elo = ELO[home]
    away_elo = ELO[away]
    row = {
        "home_elo": home_elo,
        "away_elo": away_elo,
        "elo_diff": home_elo - away_elo,
        "home_gf_last5": fh["home_gf_last5"],
        "home_ga_last5": fh["home_ga_last5"],
        "home_pts_last5": fh["home_pts_last5"],
        "away_gf_last5": fa["home_gf_last5"],
        "away_ga_last5": fa["home_ga_last5"],
        "away_pts_last5": fa["home_pts_last5"],
        "home_gf_last10": fh["home_gf_last10"],
        "home_ga_last10": fh["home_ga_last10"],
        "home_pts_last10": fh["home_pts_last10"],
        "away_gf_last10": fa["home_gf_last10"],
        "away_ga_last10": fa["home_ga_last10"],
        "away_pts_last10": fa["home_pts_last10"],
        "home_days_rest": drh,
        "away_days_rest": dra,
        "rest_diff": drh - dra,
        "form_diff_pts5": fh["home_pts_last5"] - fa["home_pts_last5"],
        "form_diff_gf5": fh["home_gf_last5"] - fa["home_gf_last5"],
        "form_diff_ga5": fh["home_ga_last5"] - fa["home_ga_last5"],
        "h2h_home_pts": 1.0,
    }
    return pd.DataFrame([row])[FEATURES]


@app.get("/")
def root():
    return {
        "service": "Football Match Outcome Predictor",
        "model": MODEL_NAME,
        "n_teams": len(TEAMS),
        "endpoints": ["/teams", "/predict (POST)"],
    }


@app.get("/teams")
def teams():
    return {"teams": TEAMS}


@app.post("/predict")
def predict(m: MatchInput):
    X = build_features(m.home_team, m.away_team, m.days_rest_home, m.days_rest_away)
    probs = MODEL.predict_proba(X)[0]
    return {
        "home_team": m.home_team,
        "away_team": m.away_team,
        "model": MODEL_NAME,
        "probabilities": {
            "home_win": round(float(probs[0]), 4),
            "draw": round(float(probs[1]), 4),
            "away_win": round(float(probs[2]), 4),
        },
        "predicted_outcome": ["Home Win", "Draw", "Away Win"][int(probs.argmax())],
        "confidence": round(float(probs.max()), 4),
        "elo": {
            "home": round(ELO[m.home_team], 1),
            "away": round(ELO[m.away_team], 1),
            "diff": round(ELO[m.home_team] - ELO[m.away_team], 1),
        },
    }
