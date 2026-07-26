# 🏆 World Cup 2026 AI Predictor

Predicts every remaining World Cup 2026 match **and** the probability each
team lifts the trophy — using a calibrated XGBoost classifier for match
outcomes, a Poisson regressor for scorelines, and Monte Carlo simulation
over the knockout bracket.

Built on top of the parent `football-match-predictor` project.

---

## Pipeline

```
 One-time training path:
 scrape_data → build_features → train → simulate → app

 Live path (poll every hour during WC 2026):
 live_results → live_bracket → simulate live → app  (🔴 Live tab)
```

## Quick start

```bash
# 1. Install deps (in the parent project venv)
pip install -r worldcup/requirements.txt

# 2. Pull data (~5 MB, one-off)
python -m worldcup.scrape_data

# 3. Build features
python -m worldcup.build_features

# 4. Train models (XGBoost + Poisson) — ~30 s
python -m worldcup.train

# 5. Quick sanity check
python -m worldcup.predict

# 6. Full tournament Monte Carlo (10,000 sims) — ~2 min
python -m worldcup.simulate

# 7. Launch dashboard
streamlit run worldcup/app.py
```

## Live 2026 mode

```bash
# 1. Get a free key at football-data.org
export FOOTBALL_DATA_API_KEY="xxxxx"

# 2. Poll live fixtures + results
python -m worldcup.live_results

# 3. Simulate ONLY the remaining rounds (uses live Elo updates)
python -m worldcup.simulate live
```

Automate hourly:
```bash
# crontab -e
0 * * * * cd /path/to/football-match-predictor && \
  python -m worldcup.live_results && python -m worldcup.simulate live
```

The 🔴 Live tab in the Streamlit app auto-picks up the new CSVs.

## What's inside each match

- **Team strength** — Elo (tournament-weighted, margin-adjusted, home-adv 65)
- **Form** — rolling last-5 and last-10 goals for/against, points/game
- **Rest** — days since each team's last international
- **Head-to-head** — mean points from the last 5 meetings
- **Context** — neutral-venue flag, major-tournament flag

## Model choices

| Component | Purpose | Why |
|---|---|---|
| **XGBoost (calibrated)** | P(Home / Draw / Away) | Best 3-class accuracy on the test set |
| **Isotonic calibration** | Fixes overconfident probs | Critical for Monte Carlo |
| **PoissonRegressor × 2** | Expected goals per side | Enables scorelines + shootout logic |

## Extending

- Replace `KNOCKOUT_BRACKET` in `simulate.py` once the real R32 draw is out.
- Add player-level features (injuries → your `football-injury-ai` model 🎯).
- Add live-odds scrape from Pinnacle to compare model edge.

## Realistic accuracy

| Approach | Match win accuracy |
|---|---|
| Random | 33% |
| Higher-ranked wins | 55% |
| Elo only | 58% |
| **This ensemble** | **65–70%** (target) |
| Bookmakers | ~72% (ceiling) |

---

Built by **Ovowero Itoje** · [github.com/manny2341](https://github.com/manny2341)
