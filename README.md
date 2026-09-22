# ⚽ BankerAI Football Prediction Platform

Multi-league football prediction platform that serves **Home Win / Draw / Away
Win** probabilities, extended markets, published picks, subscriptions, and
track-record data through a FastAPI backend and web/mobile clients.

The original EPL-only training demo remains in `src/`, `api.py`, and `app.py`.
The supported production application is the multi-league stack under `api/`,
`club/`, `web/`, and `mobile/`.

---

## Results

Tested on the **2023–24 season** (379 unseen matches), trained on seasons up to
2021–22, validated on 2022–23.

| Model | Accuracy | Log Loss | F1 (macro) |
|---|---|---|---|
| Always-Home baseline | ~46% | ~1.01 | — |
| Logistic Regression | 50.9% | 0.960 | 0.436 |
| **XGBoost (selected)** | **57.8%** | **0.955** | **0.422** |
| Calibrated XGBoost | 56.2% | 1.141 | 0.432 |
| Bet365 closing odds | 59.6% | 0.911 | 0.440 |

**Honest framing:** the bookmaker beats us by 1.8pp accuracy and 0.04 log loss —
expected, given they have insider info and decades of pricing refinement. We're
**~97% as good as the market** with a 22-feature model and zero proprietary data.

---

## Current Architecture

```
football-data / ESPN / FPL ─► club/ ingest + feature pipelines
             │
             ▼
           club/ models + Elo
             │
       ┌────────────────────┴────────────────────┐
       ▼                                         ▼
     api.main:app                              web/ and mobile/
     FastAPI on Railway                         client applications
```

## Project structure

```
football-match-predictor/
├── src/
│   ├── build_features.py    # Load CSVs → engineer features → save parquet
│   └── train.py             # Train LR + XGBoost, evaluate, save best
├── data/                    # Raw CSVs from football-data.co.uk (10 seasons)
├── models/                  # model.joblib + metrics.json
├── api/main.py              # Supported FastAPI backend
├── club/                    # Multi-league features, models, fixtures, picks
├── web/                     # Next.js web client
├── mobile/                  # Expo mobile client
├── nigeria/                 # Accounts, payments, analytics, persistence
├── api.py                   # Legacy EPL-only demo entrypoint
├── app.py                   # Legacy Streamlit frontend
├── requirements.txt
└── README.md
```

---

## Quick start

```bash
git clone https://github.com/manny2341/football-match-predictor.git
cd football-match-predictor
pip install -r requirements.txt

# 1. Build features (uses raw CSVs already in /data)
python src/build_features.py

# 2. Train and evaluate
python src/train.py

# 3a. Launch Streamlit dashboard
streamlit run app.py
# → http://localhost:8501

# 3b. Or run the FastAPI service
uvicorn api.main:app --reload --port 8080
# → http://localhost:8000/docs
```

### API example

```bash
curl -X POST http://localhost:8000/predict \
  -H "Content-Type: application/json" \
  -d '{"home_team":"Arsenal","away_team":"Tottenham","days_rest_home":5,"days_rest_away":7}'
```

```json
{
  "home_team": "Arsenal",
  "away_team": "Tottenham",
  "probabilities": {"home_win": 0.7055, "draw": 0.1355, "away_win": 0.1590},
  "predicted_outcome": "Home Win",
  "confidence": 0.7055,
  "elo": {"home": 1770.0, "away": 1612.2, "diff": 157.8}
}
```

---

## How it works

### 1. Data
- **Source:** [football-data.co.uk](https://www.football-data.co.uk/englandm.php) — 10 seasons of EPL CSVs
- **3,776 matches** after dropping early-season rows with insufficient rolling history
- **Class balance:** 45% home wins · 23% draws · 32% away wins

### 2. Features (22 total — all leak-free)
Every feature is computed using **only data prior to the target match**. No bookmaker
odds enter the model — they're held out as a baseline benchmark.

| Group | Features |
|---|---|
| **Elo** | `home_elo`, `away_elo`, `elo_diff` (k=20, home advantage=65) |
| **Form (last 5)** | gf, ga, ppg per team |
| **Form (last 10)** | gf, ga, ppg per team |
| **Rest** | days since previous match, rest differential |
| **Differentials** | form_diff_pts5, form_diff_gf5, form_diff_ga5 |
| **Head-to-head** | avg home-team points across last 5 meetings |

### 3. Models
- **Logistic Regression** — interpretable baseline
- **XGBoost** with early stopping (best at ~38 trees, max depth 4) ← selected
- **Calibrated XGBoost** (isotonic on val) — overfit on small val set, rejected

### 4. Splits & evaluation
- **Train:** seasons 2014–15 to 2021–22 (3,018 matches)
- **Val:** 2022–23 (379 matches) — early stopping + calibration fitting
- **Test:** 2023–24 (379 matches) — never touched until final eval
- **Primary metric:** log loss (probability quality > raw accuracy for triage)
- **Calibration plots** included via the Streamlit dashboard

### 5. Anti-leakage rules
- Strict chronological order before any rolling computation
- All rolling stats `shift(1)` so the target match is never in the window
- Time-based train/val/test split — no shuffling
- Encoding fit on train only

---

## Honest limitations

- **Draws are hard.** Even our best model has 11% precision and 2% recall on draws —
  a known issue across academic sports prediction (no model has solved it).
- **No xG features yet.** Football-data.co.uk doesn't publish xG. A `soccerdata`
  scrape from Understat would add 1–2pp.
- **Promotion shock.** Newly promoted teams have no Elo / form history at season
  start — model uses neutral priors. Real systems carry over Championship Elo.
- **No injury / lineup data.** A model that knows "Salah is out" would beat this.

---

## Extensions roadmap

- [ ] Add Understat xG via `soccerdata` (rolling xG-for/against)
- [ ] Multi-output: also predict total goals (Poisson layered on top)
- [ ] Bookmaker EV calculator: flag matches where model disagrees with market
- [ ] Live in-game updating (re-predict after goals / red cards)
- [ ] Player-level adjustments (Salah out → reduce Liverpool Elo by N)
- [ ] Cross-league (extend to La Liga, Bundesliga, Serie A)
- [ ] Optuna hyperparameter sweep (~100 trials)

---

## Tech stack

`scikit-learn` · `xgboost` · `pandas` · `pyarrow` · `fastapi` · `streamlit` · `joblib`

## License

MIT
