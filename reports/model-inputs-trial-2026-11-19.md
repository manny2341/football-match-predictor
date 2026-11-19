# Model inputs trial: rest days, coach changes, playing style, corners

19 November 2026. Prompted by a tester's voice note asking the model to account for
bogey-team head-to-heads, playing style, fixture congestion and rotation, coach changes,
and to offer corners and throw-ins.

Internal research document. The holdout figures below are backtest diagnostics on
historical fixtures, **not** settled picks, and must not be quoted as a hit rate or in
marketing (CLAUDE.md, rule 1).

## Result

**Nothing ships to published picks.** No candidate cleared the ship rule fixed before the
results were seen.

| Candidate | Verdict | Evidence |
|---|---|---|
| 1. Rest days and 14-day congestion | **Fails.** Rest days and a 21-day count were already inputs. Adding a 14-day count changes log loss by less than retraining with a new seed does. | Δ log loss −0.0004 and −0.0005 on two holdouts, both CIs cross zero |
| 2. New-manager flag | **Not built.** One licence-clean source exists (Wikidata, CC0), but its coverage is uneven and the holdout would be too small to detect an effect. Recommendation below. | Licence survey and coverage sample |
| 3. Corner-style inputs for Corners O/U | **Fails.** Corners stay withheld. | Brier-skill CIs cross zero; worst bins 3.9–9.1 pp overconfident (production: 6–11 pp) |

Two findings the tester's questions surfaced that were not on the candidate list:

- **The live model never sees rest days or head-to-head.** `club/predict.py:198` feeds
  every live fixture `days_rest = 4` and `rest_diff = 0`, and `club/predict.py:213`
  feeds `h2h_home_pts = 1.5`. Training and every existing backtest use the real values.
  Replaying the holdout with the live constants costs nothing measurable (−0.0005 and
  +0.0005; both CIs cross zero). The skew is harmless only because those inputs carry no
  signal.
- **Removing the head-to-head input improves the model slightly, on both holdouts.**
  Δ log loss −0.0010 (CI −0.0020 to −0.0001) and −0.0012 (CI −0.0021 to −0.0004). That is
  about twice the seed-noise floor, and it holds in 19 and 24 of 35 leagues. It was run
  as a diagnostic, not a candidate, so it is offered as an owner decision (see
  *Decisions for the owner*) and is not merged.

What the tester can be told, honestly: rest days, fixture congestion and head-to-head
records were already in the model and tested. Over about 40,000 held-out matches, none of
them improved the predictions, and head-to-head made them very slightly worse, once Elo,
recent form and the shot-based xG proxy are known. Corners are modelled but stay off the
picks because they still do not beat simply guessing the average. Throw-ins have no data
feed.

## Method

Harness: `club/feature_trials.py` (committed alongside this report). It retrains the 1X2
XGBoost + LightGBM blend, the goals Poisson pair and the corners regressors in memory, once
per variant. It reuses `club.train`'s hyperparameters (including the tuned
`best_params.json` for the eight leagues that have one), recency weights, early stopping,
blend-weight search, Dixon–Coles ρ fit and temperature-scaling keep/discard rule. It
writes no model artefact.

- **Split:** `club.train`'s season split. Last two seasons = test, third-newest =
  validation (early stopping, blend weight, temperature, dispersion), everything older =
  train. All inputs are `shift(1)` rolling values or pre-match ratings.
- **Two holdouts.**
  - Primary: the last two seasons. 16,748 matches in 35 leagues, Jan 2025 to 16 Nov 2026.
  - Confirmation: the same split with the newest two seasons removed (`--offset 2`).
    23,521 matches, Jan 2023 to Jun 2025.

  The confirmation holdout was not inspected before the primary results were in. Any
  variant designed after seeing the primary holdout is labelled exploratory and must pass
  both.
- **Data:** a frozen copy of every league's `processed.parquet` as of 18 Nov 2026 23:00.
  The main checkout's data changes daily.
- **Uncertainty:** paired bootstrap, 2,000 resamples, clustered by match date.
- **Seed-noise floor:** the unchanged baseline retrained with `random_state=7`. A candidate
  whose gain is not larger than that is indistinguishable from re-rolling the trees.

**Ship rule (fixed in the harness docstring before any run):**

- **1X2 / goals:** pooled bootstrap 95% CI of Δ log loss wholly below 0, Δ Brier ≤ 0,
  expected calibration error up by no more than 0.002, and a gain larger than the
  seed-noise floor.
- **Corners O/U:** for each of O8.5, O9.5 and O10.5, Brier skill against the holdout base
  rate above 0 with the CI lower bound above 0 (the same bar
  `club/backtest_aux_markets.py` used to withhold corners), and no 10%-wide probability
  bin with n ≥ 200 overconfident by more than 3 percentage points.

Reproduce:

```bash
python3 -m club.feature_trials --out /tmp/ft                       # primary holdout
python3 -m club.feature_trials --offset 2 --out /tmp/ft_early      # confirmation holdout
python3 -m club.feature_trials --summarise /tmp/ft
```

The full tables are in `reports/model-inputs-trial-2026-11-19/`.

## Candidate 1: rest days and fixture congestion

What already existed (`club/build_features.py`, `build_team_log`):

- `home_days_rest`, `away_days_rest` and `rest_diff`: days since the team's previous
  league match, capped at 30.
- `home_matches_21d`, `away_matches_21d` and `matches_21d_diff`.

Both are in `FEATURE_COLS`. The candidate adds `home_matches_14d`, `away_matches_14d` and
`matches_14d_diff`, counted from strictly earlier dates.

| Variant | Holdout 2025–27: Δ log loss [95% CI] | Holdout 2023–25: Δ log loss [95% CI] |
|---|---|---|
| Baseline log loss (absolute) | 1.0190 (accuracy 49.4%) | 1.0224 (accuracy 49.0%) |
| Seed-noise floor (baseline, other seed) | −0.0005 [−0.0016, +0.0005] | −0.0006 [−0.0015, +0.0003] |
| **C1: + 14-day congestion** | **−0.0004 [−0.0014, +0.0005]** | **−0.0005 [−0.0013, +0.0002]** |
| Diagnostic: rest and 21-day inputs removed | −0.0008 [−0.0019, +0.0002] | +0.0000 [−0.0009, +0.0010] |
| Diagnostic: baseline fed live constants (rest = 4, h2h = 1.5) | −0.0005 [−0.0011, +0.0002] | +0.0005 [−0.0001, +0.0012] |

C1's CI crosses zero on both holdouts, and its gain is no larger than the seed floor.
**It fails.** Removing the existing rest inputs entirely makes no difference either. In
league-only data, rest days and congestion carry no signal the model can use.

Why this differs from intuition: congestion that matters is mostly **cross-competition**
(Champions League, Europa League, domestic cups), and those matches are not in the league
CSVs. A team coming off a Thursday Europa League away trip shows seven days' rest here.
The repo holds only upcoming UEFA fixtures (`club/data/UCL|UEL|UECL/fixtures.csv`), with no
historical European or cup results. Testing real congestion needs that history first; see
*Follow-ups*.

## Head-to-head ("bogey team")

`h2h_home_pts` (mean points from the home side's view over the last five meetings) has been
an input since before this trial.

| | Holdout 2025–27 | Holdout 2023–25 |
|---|---|---|
| Δ log loss with h2h removed [95% CI] | −0.0010 [−0.0020, −0.0001] | −0.0012 [−0.0021, −0.0004] |
| Δ Brier | −0.0007 | −0.0008 |
| ECE (base → no h2h) | 0.0089 → 0.0089 | 0.0077 → 0.0085 |
| Leagues improved | 19 / 35 | 24 / 35 |
| Accuracy (base → no h2h) | 49.43% → 49.52% | 48.96% → 48.90% |
| O2.5 log loss Δ | +0.0004 | +0.0003 |

Removing it improves log loss on both holdouts. The CI excludes zero, the gain is about
twice the seed floor, and calibration stays within the 0.002 allowance. The effect is
small (about 0.1% of log loss), accuracy does not move, and the goals O2.5 market gets
very slightly worse.

A plausible reason: five meetings span up to five seasons with different squads. Once Elo,
attack/defence ratings and form are known, the old results are noise the trees partly fit.

## Candidate 2: new-manager flag

**Licence survey** (the repo's rule: read the commercial terms before building, and treat
unverifiable terms as "not permitted"):

| Source | Status |
|---|---|
| football-data.co.uk (current feed) | No manager data. |
| **Wikidata**, property P286 "head coach" with P580/P582 start/end qualifiers | **Clean.** Structured data is CC0. Official SPARQL query service, not scraping. |
| Transfermarkt | **Not clean.** Claims database copyright, grants no licence, blocks bots. |
| API-Football `/coachs` | **Not clean for us.** Its terms grant no commercial rights over competition data and put licensing on the user. |
| FBref / Sports Reference | Not assessed in depth. Its data-use terms restrict reuse; treat as not permitted. |

**Wikidata coverage**, sampled with one SPARQL query (11 English clubs, spells starting
since July 2014):

- **Complete, with exact dates:** Chelsea (12 spells, caretakers included), Tottenham
  (10), Arsenal, Liverpool and Manchester City.
- **Spells missing:** Newcastle shows 4 of about 6 managers since 2014. West Ham shows
  6 of about 8.
- Coverage below the top divisions, and in the Nordic, Eastern European and Latin
  American leagues that supply many of our picks, is expected to be thinner. Caretakers
  are the spells most often missing, and they are exactly the "new manager" weeks.

**Why it was not built:**

- **Mapping cost:** every club in 35 leagues (about 700 names) would need mapping from
  football-data names to Wikidata IDs, and gaps would need hand-checking.
- **Detectability:** a top-division league sees roughly 8–12 changes a season. Even a
  generous flag (first five matches under a new coach) touches about 3% of fixtures, so a
  two-season holdout holds a few hundred flagged matches. For the flag to move pooled log
  loss beyond the ±0.0005 seed floor, those matches would need an effect much larger than
  the literature finds. Heuer et al. (2011, *PLoS ONE*, "Usefulness of dismissing and
  changing the coach in professional soccer") found the post-sacking improvement in the
  Bundesliga is explained by regression to the mean. Elo and form inputs already model
  that.

**Recommendation:** do not build a general flag now. If the owner wants it tested, the
cheapest honest test is a pilot on the five top divisions only. Map those ~100 clubs to
Wikidata IDs, hand-fill missing caretaker spells, then use this harness with the flag
added as a variant. Expect a null result.

## Candidate 3: corner-style inputs for Corners O/U

**Background:**

- Corners O/U are computed in production but withheld from AI Picks and the accumulator
  pool (`club/multi_market_picks.py`, after an audit found negative Brier skill).
- The corners regressors are trained on `FEATURE_COLS`, which does **not** include the
  corner history that `build_features` already builds (`home_corners_last5` and friends).
- Totals are priced with a plain Poisson.

Two problems found on inspection:

1. **Over-dispersion.** In every one of the 20 leagues with corner data, total corners are
   over-dispersed: variance/mean is 1.13–1.24, not the 1.0 Poisson assumes. Poisson
   therefore makes the tails too thin and the high-probability Overs overconfident.
2. **Level drift.** League corner rates move about ±0.5 per match between seasons with no
   steady trend (Premier League: 10.83 in 2023-24, 10.00 in 2025-26, 9.47 so far in
   2026-27). The tree regressors carry the training-period level into the holdout. In the
   primary holdout they predict O8.5 at 65.5% on average against a 62.5% hit rate.

Variants (all scored on O8.5, O9.5 and O10.5):

- `cbase_pois`: production today.
- `cbase_nb`: production regressors, negative binomial with dispersion fitted on validation.
- `cstyle_*`: **the pre-registered candidate.** Regressors trained on `FEATURE_COLS` plus 11
  corner-style inputs: team corners for and against over 5 and 10 matches, and the expected
  home, away and total corners from those. Priced with Poisson or negative binomial.
- `cglm_*`: **exploratory, designed after seeing the primary holdout's level bias.** A
  log-linear Poisson GLM on the team corner rates, the league's mean corners over its last
  150 matches on earlier dates, and the absolute Elo gap. Priced with Poisson or negative
  binomial.

Brier skill against the holdout base rate, with 95% CI, and the worst overconfidence in
any bin with n ≥ 200:

| Line | Variant | 2025–27 skill [CI] | worst over | 2023–25 skill [CI] | worst over |
|---|---|---|---|---|---|
| O8.5 | production (`cbase_pois`) | −0.003 [−0.009, +0.003] | 6.1 pp | −0.002 [−0.007, +0.003] | 7.6 pp |
| O8.5 | **C3** `cstyle_nb` | +0.005 [−0.000, +0.009] | 4.2 pp | +0.003 [−0.002, +0.009] | 3.9 pp |
| O8.5 | exploratory `cglm_nb` | +0.010 [+0.006, +0.014] | 1.9 pp | +0.011 [+0.007, +0.015] | 0.9 pp |
| O9.5 | production | −0.005 [−0.010, +0.002] | 8.3 pp | −0.002 [−0.007, +0.003] | 6.6 pp |
| O9.5 | **C3** `cstyle_nb` | +0.002 [−0.003, +0.008] | 7.1 pp | +0.002 [−0.003, +0.007] | 5.6 pp |
| O9.5 | exploratory `cglm_nb` | +0.009 [+0.004, +0.013] | **4.8 pp** | +0.010 [+0.006, +0.015] | 1.1 pp |
| O10.5 | production | −0.007 [−0.013, −0.000] | 11.4 pp | −0.001 [−0.007, +0.004] | 7.4 pp |
| O10.5 | **C3** `cstyle_nb` | +0.000 [−0.005, +0.006] | 9.1 pp | +0.001 [−0.004, +0.006] | 8.0 pp |
| O10.5 | exploratory `cglm_nb` | +0.008 [+0.003, +0.012] | **3.3 pp** | +0.011 [+0.007, +0.016] | 1.8 pp |

`cstyle_pois`, `cbase_nb` and `cglm_pois` sit between these rows; see `summary_corners.csv`.

- **C3 fails.** No line has a skill CI above zero on either holdout, and its worst bin is
  3.9–9.1 pp overconfident, above the 3 pp limit everywhere.
- **The exploratory GLM also fails.** It clears the skill bar on every line in both
  holdouts. But on the primary holdout O9.5's 60–70% bin is 4.8 pp overconfident (n = 513)
  and O10.5's 50–60% bin is 3.3 pp over. Those are exactly the confident Overs that would
  become picks. Its best skill is about 1% of Brier: for most fixtures it is barely
  distinguishable from quoting the league average. It is also post-hoc. Even had it passed
  everything, it should earn its place on fixtures that had not been played when it was
  designed.

**Corners stay withheld. `club/multi_market_picks.py` is unchanged.**

The EC (National League) confirmation corners run failed: EC carries corners in only about
20% of rows, none of them in the earlier seasons. Its primary-holdout rows are included.

## Throw-ins

No feed in use carries throw-ins. football-data.co.uk has none. Out of scope.

## Decisions for the owner

1. **Approved on 19 Nov 2026 ("remove the head-to-head input from the model") and
   retrained. Not shipped.** See *Retrain without head-to-head* below. The original
   proposal follows. **Drop `h2h_home_pts` from the model?** Prepared on branch `model-input-trials` as a
   separate commit that only removes it from `FEATURE_COLS`. It takes effect only at the
   next retrain (the weekly *Guarded model learning* workflow, which opens a
   `model-learning/*` PR for review, or a manual run in the order in CLAUDE.md §3).
   - Expected effect: log loss about 0.001 better, no accuracy change, O2.5 marginally
     worse.
   - Not merged: it was a diagnostic rather than a candidate, and merging to `main`
     triggers the retrain path.
   - If declined, no harm: the live model already receives a constant there.
2. **Pilot the manager flag** on the top five divisions (above), or close it.
3. **Commission cross-competition fixture history** (UEFA and domestic cups) if the
   congestion question is to be tested properly. See below.

## Follow-ups found during this work (not acted on)

- **Cross-competition congestion.** Real midweek load needs historical European and cup
  match dates per club. ESPN's scoreboard (already in use, accepted licensing risk) carries
  them. Building and name-matching that history is a separate task.
- **The live team snapshot is one match stale.** `club/train.py:389-397` stores each team's
  `home_elo` / `*_last5` values from its most recent row. Those are pre-match values, so
  the snapshot that `predict_match` serves excludes the team's latest result: its Elo
  update and its form window. Worth measuring with this harness's approach (score the
  holdout with values lagged by one match) before changing.
- **Rest days at serve time.** If cross-competition congestion is ever shown to help,
  `predict._row` must compute real rest and congestion from the kickoff date instead of
  the constants at `predict.py:198`, or the live model will not receive the feature it was
  trained on.

## Retrain without head-to-head (approved 19 Nov 2026, not shipped)

Owner's words, relayed by the coordinating session: "remove the head-to-head input from
the model". Retrained on branch `model-input-trials`, rebased on `origin/main` a63133b.
Nothing was pushed or deployed. Evidence: `model-inputs-trial-2026-11-19/retrain-without-h2h/`.

**What changed in code**

- `club/train.py`: `h2h_home_pts` removed from `FEATURE_COLS`.
- `club/predict.py`: the live row no longer emits the `h2h_home_pts = 1.5` constant.
  It was the only value that fed the model input.
- `tests/test_live_feature_row.py`: every committed artifact must be servable by the live
  row, and none may expect `h2h_home_pts`. Against the 22 Sep champion artifacts the check
  raises `KeyError: ['h2h_home_pts'] not in index`, so it can fail.

**Deliberately left alone**

- `club/build_features.py` still computes `h2h_home_pts` into `processed.parquet`. The
  backtest-pool explanations read it there (`club/top_picks.py:276,476`).
- The `h2h_home_pts: 1.5` values in `club/cross_league.py:453`,
  `club/international.py:847` and `club/top_picks.py:331` feed explanation bullets, not
  any model (see the follow-up below).
- `epl/`, `src/` and `worldcup/` are separate models with their own pipelines.

**Pipeline**

- ML pins checked against `api/requirements.txt`, all equal: numpy 2.4.3, pandas 2.3.3,
  scipy 1.17.1, scikit-learn 1.8.0, xgboost 3.2.0, joblib 1.5.3. The champion artifact
  loads with no version warning.
- Order per CLAUDE.md §3: `scrape_data` → `cross_league_priors` (616 teams updated) →
  `build_features` (35 leagues) → `train --strict` (35 of 35, exit 0).
- Data runs to 8 Nov in most leagues and to 14 Nov in some (BRA and SC3, for example).

**Holdout (16,748 matches, 35 leagues, last two seasons)**

| Comparison | log loss | Brier | accuracy | gate ECE (top-pick) | gate verdict |
|---|---|---|---|---|---|
| Same data, with vs without h2h (seed 42, harness) | 1.0190 → 1.0180 (−0.0010, CI −0.0020 to −0.0001) | −0.0007 | 49.43% → 49.52% | — (pooled-class ECE 0.0089 → 0.0089) | — |
| Gate: control (new data, h2h kept) → candidate | 1.0190 → 1.0180 (−0.0010) | −0.0007 | +0.08 pp | 0.0075 → 0.0103 (+0.0029) | **PASS** |
| Gate: 22 Sep champion → candidate | 1.0187 → 1.0180 (−0.0006) | −0.0004 | −0.04 pp | 0.0081 → 0.0103 (+0.0022) | **REJECT** (no material improvement) |
| Gate: 22 Sep champion → control | 1.0187 → 1.0190 (+0.0004) | +0.0003 | −0.12 pp | 0.0081 → 0.0075 | REJECT |

- The diagnostic is reproduced exactly: −0.0010 log loss, accuracy unchanged.
- The ECE caveat: on the gate's top-label ECE, dropping h2h makes the favourite's
  probability slightly less well calibrated (+0.003). That is within the gate's 0.010
  tolerance but above the 0.002 allowance this trial used for its own pooled-class ECE,
  which did not move.
- Against the live champion, the repo's gate rejects. Retraining on the refreshed data
  costs +0.0004 by itself (probably seed and prior noise), which eats most of the h2h
  gain. A weekly workflow run would therefore not open a promotion PR for this candidate.

**Prediction snapshot (87 upcoming fixtures, 29 leagues, live `predict_match` path)**

| Diff | mean / max abs move, P(home) | favourite changed |
|---|---|---|
| A. champion → control (data refresh + retrain, h2h kept) | 4.9 / 27.2 pp | 21 / 87 |
| B. control → candidate (h2h removed only) | 1.8 / 9.2 pp | 6 / 87 |
| C. champion → candidate (what would ship) | 5.0 / 27.8 pp | 18 / 87 |

Almost all of the movement a reader would see comes from refreshing team state, not from
h2h.

**Why the refresh is so large:** the live artifacts were last committed on 22 Sep 2026
(`9062e7d`). The weekly *Guarded model learning* runs of 3, 10 and 17 Nov all rejected
their candidates with "did not deliver a material holdout improvement". The gate scores
stored pre-match rows, where a retrain on the same inputs cannot materially improve, so
fresh Elo and form never get promoted. Live picks are being priced from team ratings and
form as of 22 Sep. This is a separate decision for the owner; it is not fixed here.

**Follow-up:** with the constant at 1.5, the explanation rule in
`club/top_picks.py:208-209` ("H2H record split evenly (1.5 pts/gm …)") can fire for any
live draw pick, whatever the clubs' real record. That would be a false statement to
readers. It needs checking against what the live surfaces actually render.

**Shipped 19 Nov 2026, overriding the gate on the owner's instruction ("ship it").**

- The guarded gate rejected this candidate against the 22 Sep champion: −0.0006 log loss,
  below the 0.001 materiality minimum.
- The owner overrode it once because the live models were stale. They had last been
  committed on 22 Sep (`9062e7d`), and the gate had rejected the weekly retrains of 3, 10
  and 17 Nov, so picks were being priced from 22 Sep team ratings and form.
- Against a control on the same data, the candidate passes the gate.
- The gate code is unchanged; this is a one-off override, not a new rule.
