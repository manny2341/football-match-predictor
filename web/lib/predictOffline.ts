/**
 * Client-side prediction fallback — used when the FastAPI backend isn't
 * reachable in prototype mode. Computes a plausible 1X2 + full market
 * suite using cached team ratings (Elo + attack/defence Poisson params
 * snapshotted from the trained model).
 *
 * Not as accurate as calling the live model — no XGBoost/LightGBM
 * ensemble, no form derivatives, no calibration — but it produces
 * UNIQUE predictions for every team pair (not the same 52/30/18 sample
 * for everything).
 */
import type { Prediction } from "@/lib/api";

interface TeamRatings {
  elo: number;
  att: number;   // log-scale attack rate
  def: number;   // log-scale defence rate
  gf5: number;
  ga5: number;
  pts5: number;
}

interface RatingsFile {
  league: string;
  teams: Record<string, TeamRatings>;
}

const HOME_ADVANTAGE_ELO = 65;
const HOME_LOG_BOOST = Math.log(1.15);
const MAX_GOALS = 8;

// Cache the per-league ratings file so we only fetch each once.
const cache: Record<string, Promise<RatingsFile | null>> = {};

async function loadRatings(league: string): Promise<RatingsFile | null> {
  if (!cache[league]) {
    cache[league] = fetch(`/data/ratings-${league}.json`, { cache: "force-cache" })
      .then((r) => r.ok ? r.json() as Promise<RatingsFile> : null)
      .catch(() => null);
  }
  return cache[league];
}

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  // Stirling: log(k!) via lgamma-lite loop; k is always ≤ 8 so no risk.
  let logFact = 0;
  for (let i = 2; i <= k; i++) logFact += Math.log(i);
  return Math.exp(-lambda + k * Math.log(lambda) - logFact);
}

function toOdds(p: number): number {
  return Math.round((1 / Math.max(1e-6, Math.min(1 - 1e-6, p))) * 100) / 100;
}

/**
 * Predict a match from cached ratings. Returns null if either team isn't
 * present in the ratings file — caller should fall back to the generic sample.
 */
export async function predictOffline(
  league: string, home: string, away: string,
): Promise<Prediction | null> {
  const file = await loadRatings(league);
  if (!file) return null;
  const h = file.teams[home];
  const a = file.teams[away];
  if (!h || !a) return null;

  // 1X2 via Elo — home advantage baked in.
  const eloDiff = h.elo - a.elo + HOME_ADVANTAGE_ELO;
  const eHome = 1 / (1 + Math.pow(10, -eloDiff / 400));

  // Empirical draw share peaks when teams are evenly matched.
  const homeAwaySkew = Math.abs(eHome - 0.5);
  const pDraw = Math.max(0.10, 0.32 - 0.35 * homeAwaySkew);

  // Distribute remaining (1 - pDraw) into home/away using Elo win share.
  const eloRem = 1 - pDraw;
  const pHome = eHome * eloRem / (eHome + (1 - eHome));
  const pAway = (1 - eHome) * eloRem / (eHome + (1 - eHome));

  // Poisson lambdas from attack/defence log-ratings.
  const lambdaHome = Math.max(0.2, Math.exp(h.att + a.def + HOME_LOG_BOOST));
  const lambdaAway = Math.max(0.2, Math.exp(a.att + h.def));

  // Score grid up to MAX_GOALS
  const pmfHome: number[] = [];
  const pmfAway: number[] = [];
  for (let k = 0; k <= MAX_GOALS; k++) {
    pmfHome.push(poissonPmf(k, lambdaHome));
    pmfAway.push(poissonPmf(k, lambdaAway));
  }

  // Correct score grid + top 5
  const cellScores: { h: number; a: number; p: number }[] = [];
  let modeH = 0, modeA = 0, modeP = 0;
  for (let i = 0; i <= MAX_GOALS; i++) {
    for (let j = 0; j <= MAX_GOALS; j++) {
      const p = pmfHome[i] * pmfAway[j];
      cellScores.push({ h: i, a: j, p });
      if (p > modeP) { modeP = p; modeH = i; modeA = j; }
    }
  }
  cellScores.sort((x, y) => y.p - x.p);
  const topScores = cellScores.slice(0, 5);

  // Derived markets
  const btts_yes = (1 - pmfHome[0]) * (1 - pmfAway[0]);
  const cs_home = pmfAway[0];
  const cs_away = pmfHome[0];
  const draw_at_90 = pmfHome.reduce((sum, ph, k) => sum + ph * pmfAway[k], 0);

  const sumWhere = (fn: (i: number, j: number) => boolean) => {
    let s = 0;
    for (let i = 0; i <= MAX_GOALS; i++)
      for (let j = 0; j <= MAX_GOALS; j++)
        if (fn(i, j)) s += pmfHome[i] * pmfAway[j];
    return s;
  };
  // ---- Full Over/Under ladder (0.5 → 5.5) ----------------------------------
  const over_0_5 = sumWhere((i, j) => i + j > 0);
  const over_1_5 = sumWhere((i, j) => i + j > 1);
  const over_2_5 = sumWhere((i, j) => i + j > 2);
  const over_3_5 = sumWhere((i, j) => i + j > 3);
  const over_4_5 = sumWhere((i, j) => i + j > 4);
  const over_5_5 = sumWhere((i, j) => i + j > 5);

  // ---- European integer O/U (Over 1, 2, 3, 4, 5) --------------------------
  const over_1 = sumWhere((i, j) => i + j > 1);        // >= 2 goals
  const over_2 = sumWhere((i, j) => i + j > 2);
  const over_3 = sumWhere((i, j) => i + j > 3);
  const over_4 = sumWhere((i, j) => i + j > 4);
  const over_5 = sumWhere((i, j) => i + j > 5);

  // ---- Winning margins ----------------------------------------------------
  const home_margin_1 = sumWhere((i, j) => i - j === 1);
  const home_margin_2 = sumWhere((i, j) => i - j === 2);
  const home_margin_3plus = sumWhere((i, j) => i - j >= 3);
  const away_margin_1 = sumWhere((i, j) => j - i === 1);
  const away_margin_2 = sumWhere((i, j) => j - i === 2);
  const away_margin_3plus = sumWhere((i, j) => j - i >= 3);

  // ---- European handicap (fixed integer offsets) --------------------------
  // "Handicap 0:1" = Away starts with a 1-goal lead. Home covers if h > a + 1.
  const hcap = (hh: number, aa: number) => ({
    home: sumWhere((i, j) => i + hh > j + aa),
    draw: sumWhere((i, j) => i + hh === j + aa),
    away: sumWhere((i, j) => i + hh < j + aa),
  });
  const handicap_home_minus_1 = hcap(-1, 0);
  const handicap_home_minus_2 = hcap(-2, 0);
  const handicap_home_plus_1 = hcap(1, 0);
  const handicap_home_plus_2 = hcap(2, 0);

  // ---- Asian handicap (half-point → no draw possibility) -----------------
  const asian_home_minus_2_5 = { home: sumWhere((i, j) => i - 2.5 > j),
                                  away: sumWhere((i, j) => i - 2.5 < j) };
  const asian_home_minus_1_5 = { home: sumWhere((i, j) => i - 1.5 > j),
                                  away: sumWhere((i, j) => i - 1.5 < j) };
  const asian_home_minus_0_5 = { home: sumWhere((i, j) => i - 0.5 > j),
                                  away: sumWhere((i, j) => i - 0.5 < j) };
  const asian_home_plus_0_5  = { home: sumWhere((i, j) => i + 0.5 > j),
                                  away: sumWhere((i, j) => i + 0.5 < j) };
  const asian_level = { home: sumWhere((i, j) => i > j),        // draw refunded
                        away: sumWhere((i, j) => i < j) };

  // ---- 1st Goal (Home / None / Away) ---------------------------------------
  // Approximation: if either team scores, P(home first) ≈ λ_h / (λ_h + λ_a).
  const p_no_goals = pmfHome[0] * pmfAway[0];
  const p_any_goal = 1 - p_no_goals;
  const first_home = p_any_goal * (lambdaHome / (lambdaHome + lambdaAway));
  const first_away = p_any_goal * (lambdaAway / (lambdaHome + lambdaAway));
  const first_none = p_no_goals;

  // ---- Team leads by N at any time ---------------------------------------
  // Proxy: probability of winning by ≥N (strong proxy — a team leading by N
  // at match end has almost certainly held that lead at some point).
  const home_lead_1 = sumWhere((i, j) => i - j >= 1);
  const home_lead_2 = sumWhere((i, j) => i - j >= 2);
  const home_lead_3 = sumWhere((i, j) => i - j >= 3);
  const away_lead_1 = sumWhere((i, j) => j - i >= 1);
  const away_lead_2 = sumWhere((i, j) => j - i >= 2);
  const away_lead_3 = sumWhere((i, j) => j - i >= 3);
  const any_team_lead_1 = home_lead_1 + away_lead_1;
  const any_team_lead_2 = home_lead_2 + away_lead_2;
  const any_team_lead_3 = home_lead_3 + away_lead_3;

  // ---- BTTS 2+ (both teams score twice or more) --------------------------
  const btts_2plus = sumWhere((i, j) => i >= 2 && j >= 2);

  // ---- Early goals (first ~20 min = 22% of match) -------------------------
  const EARLY_FRAC = 0.22;
  const lamHomeEarly = lambdaHome * EARLY_FRAC;
  const lamAwayEarly = lambdaAway * EARLY_FRAC;
  const earlyPmfH: number[] = [];
  const earlyPmfA: number[] = [];
  for (let k = 0; k <= MAX_GOALS; k++) {
    earlyPmfH.push(poissonPmf(k, lamHomeEarly));
    earlyPmfA.push(poissonPmf(k, lamAwayEarly));
  }
  const earlySum = (fn: (i: number, j: number) => boolean) => {
    let s = 0;
    for (let i = 0; i <= MAX_GOALS; i++)
      for (let j = 0; j <= MAX_GOALS; j++)
        if (fn(i, j)) s += earlyPmfH[i] * earlyPmfA[j];
    return s;
  };
  const early_over_1_5 = earlySum((i, j) => i + j > 1);
  const early_over_2_5 = earlySum((i, j) => i + j > 2);
  const early_over_3_5 = earlySum((i, j) => i + j > 3);

  // Half-time using halved lambdas
  const halveH: number[] = [];
  const halveA: number[] = [];
  for (let k = 0; k <= MAX_GOALS; k++) {
    halveH.push(poissonPmf(k, lambdaHome / 2));
    halveA.push(poissonPmf(k, lambdaAway / 2));
  }
  let ht_home = 0, ht_draw = 0, ht_away = 0;
  for (let i = 0; i <= MAX_GOALS; i++)
    for (let j = 0; j <= MAX_GOALS; j++) {
      const p = halveH[i] * halveA[j];
      if (i > j) ht_home += p;
      else if (i < j) ht_away += p;
      else ht_draw += p;
    }

  return {
    home, away, league,
    p_home: pHome, p_draw: pDraw, p_away: pAway,
    odds_home: toOdds(pHome),
    odds_draw: toOdds(pDraw),
    odds_away: toOdds(pAway),
    lambda_home: lambdaHome,
    lambda_away: lambdaAway,
    most_likely_score: { home: modeH, away: modeA },
    top_scores: topScores,
    markets: {
      btts_yes, btts_no: 1 - btts_yes,
      btts_2plus,
      over_0_5, under_0_5: 1 - over_0_5,
      over_1_5, under_1_5: 1 - over_1_5,
      over_2_5, under_2_5: 1 - over_2_5,
      over_3_5, under_3_5: 1 - over_3_5,
      draw_at_90,
      clean_sheet_home: cs_home,
      clean_sheet_away: cs_away,
      home_margin_1, home_margin_2, home_margin_3plus,
      away_margin_1, away_margin_2, away_margin_3plus,
      ht_home, ht_draw, ht_away,
      // Extended totals
      over_4_5, under_4_5: 1 - over_4_5,
      over_5_5, under_5_5: 1 - over_5_5,
      over_1, under_1: 1 - over_1,
      over_2, under_2: 1 - over_2,
      over_3, under_3: 1 - over_3,
      over_4, under_4: 1 - over_4,
      over_5, under_5: 1 - over_5,
      // European handicaps
      handicap_home_minus_1, handicap_home_minus_2,
      handicap_home_plus_1, handicap_home_plus_2,
      // Asian handicaps
      asian_home_minus_2_5, asian_home_minus_1_5, asian_home_minus_0_5,
      asian_home_plus_0_5, asian_level,
      // 1st goal
      first_home, first_none, first_away,
      // Team to lead by N at any time
      home_lead_1, home_lead_2, home_lead_3,
      away_lead_1, away_lead_2, away_lead_3,
      any_team_lead_1, any_team_lead_2, any_team_lead_3,
      // Early goals
      early_over_1_5, early_over_2_5, early_over_3_5,
    },
    is_sample: false,
  };
}
