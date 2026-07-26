/**
 * Client-side prediction fallback for the mobile app.
 * Same maths as web/lib/predictOffline.ts.
 */
import ratingsE0 from "@/data/ratings-E0.json";
import ratingsSP1 from "@/data/ratings-SP1.json";
import ratingsD1 from "@/data/ratings-D1.json";
import ratingsI1 from "@/data/ratings-I1.json";
import ratingsF1 from "@/data/ratings-F1.json";
import ratingsN1 from "@/data/ratings-N1.json";
import ratingsP1 from "@/data/ratings-P1.json";
import ratingsE1 from "@/data/ratings-E1.json";
import ratingsSC0 from "@/data/ratings-SC0.json";
import ratingsB1 from "@/data/ratings-B1.json";
import ratingsT1 from "@/data/ratings-T1.json";
import ratingsMLS from "@/data/ratings-MLS.json";

const RATINGS: Record<string, any> = {
  E0: ratingsE0, SP1: ratingsSP1, D1: ratingsD1, I1: ratingsI1,
  F1: ratingsF1, N1: ratingsN1, P1: ratingsP1, E1: ratingsE1,
  SC0: ratingsSC0, B1: ratingsB1, T1: ratingsT1, MLS: ratingsMLS,
};

const HOME_ADVANTAGE_ELO = 65;
const HOME_LOG_BOOST = Math.log(1.15);
const MAX_GOALS = 8;

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let logFact = 0;
  for (let i = 2; i <= k; i++) logFact += Math.log(i);
  return Math.exp(-lambda + k * Math.log(lambda) - logFact);
}

function toOdds(p: number): number {
  return Math.round((1 / Math.max(1e-6, Math.min(1 - 1e-6, p))) * 100) / 100;
}

export function predictOffline(league: string, home: string, away: string): any | null {
  const file = RATINGS[league];
  if (!file) return null;
  const h = file.teams?.[home];
  const a = file.teams?.[away];
  if (!h || !a) return null;

  const eloDiff = h.elo - a.elo + HOME_ADVANTAGE_ELO;
  const eHome = 1 / (1 + Math.pow(10, -eloDiff / 400));
  const skew = Math.abs(eHome - 0.5);
  const pDraw = Math.max(0.10, 0.32 - 0.35 * skew);
  const eloRem = 1 - pDraw;
  const pHome = eHome * eloRem / (eHome + (1 - eHome));
  const pAway = (1 - eHome) * eloRem / (eHome + (1 - eHome));

  const lambdaHome = Math.max(0.2, Math.exp(h.att + a.def + HOME_LOG_BOOST));
  const lambdaAway = Math.max(0.2, Math.exp(a.att + h.def));

  const pmfH: number[] = [], pmfA: number[] = [];
  for (let k = 0; k <= MAX_GOALS; k++) {
    pmfH.push(poissonPmf(k, lambdaHome));
    pmfA.push(poissonPmf(k, lambdaAway));
  }
  const cells: { h: number; a: number; p: number }[] = [];
  let modeH = 0, modeA = 0, modeP = 0;
  for (let i = 0; i <= MAX_GOALS; i++)
    for (let j = 0; j <= MAX_GOALS; j++) {
      const p = pmfH[i] * pmfA[j];
      cells.push({ h: i, a: j, p });
      if (p > modeP) { modeP = p; modeH = i; modeA = j; }
    }
  cells.sort((x, y) => y.p - x.p);
  const topScores = cells.slice(0, 5);

  const btts_yes = (1 - pmfH[0]) * (1 - pmfA[0]);
  const cs_home = pmfA[0];
  const cs_away = pmfH[0];
  const draw_at_90 = pmfH.reduce((s, ph, k) => s + ph * pmfA[k], 0);
  const sumWhere = (fn: (i: number, j: number) => boolean) => {
    let s = 0;
    for (let i = 0; i <= MAX_GOALS; i++)
      for (let j = 0; j <= MAX_GOALS; j++)
        if (fn(i, j)) s += pmfH[i] * pmfA[j];
    return s;
  };
  // Full Over/Under ladder
  const over_0_5 = sumWhere((i, j) => i + j > 0);
  const over_1_5 = sumWhere((i, j) => i + j > 1);
  const over_2_5 = sumWhere((i, j) => i + j > 2);
  const over_3_5 = sumWhere((i, j) => i + j > 3);
  const over_4_5 = sumWhere((i, j) => i + j > 4);
  const over_5_5 = sumWhere((i, j) => i + j > 5);

  // European handicaps
  const hcap = (hh: number, aa: number) => ({
    home: sumWhere((i, j) => i + hh > j + aa),
    draw: sumWhere((i, j) => i + hh === j + aa),
    away: sumWhere((i, j) => i + hh < j + aa),
  });
  const handicap_home_minus_1 = hcap(-1, 0);
  const handicap_home_minus_2 = hcap(-2, 0);
  const handicap_home_plus_1 = hcap(1, 0);
  const handicap_home_plus_2 = hcap(2, 0);

  // Asian handicaps
  const asian_home_minus_2_5 = { home: sumWhere((i, j) => i - 2.5 > j),
                                  away: sumWhere((i, j) => i - 2.5 < j) };
  const asian_home_minus_1_5 = { home: sumWhere((i, j) => i - 1.5 > j),
                                  away: sumWhere((i, j) => i - 1.5 < j) };
  const asian_home_minus_0_5 = { home: sumWhere((i, j) => i - 0.5 > j),
                                  away: sumWhere((i, j) => i - 0.5 < j) };
  const asian_home_plus_0_5  = { home: sumWhere((i, j) => i + 0.5 > j),
                                  away: sumWhere((i, j) => i + 0.5 < j) };
  const asian_level = { home: sumWhere((i, j) => i > j),
                        away: sumWhere((i, j) => i < j) };

  // 1st goal
  const p_no_goals = pmfH[0] * pmfA[0];
  const p_any_goal = 1 - p_no_goals;
  const first_home = p_any_goal * (lambdaHome / (lambdaHome + lambdaAway));
  const first_away = p_any_goal * (lambdaAway / (lambdaHome + lambdaAway));
  const first_none = p_no_goals;

  // Team leads
  const home_lead_1 = sumWhere((i, j) => i - j >= 1);
  const home_lead_2 = sumWhere((i, j) => i - j >= 2);
  const home_lead_3 = sumWhere((i, j) => i - j >= 3);
  const away_lead_1 = sumWhere((i, j) => j - i >= 1);
  const away_lead_2 = sumWhere((i, j) => j - i >= 2);
  const away_lead_3 = sumWhere((i, j) => j - i >= 3);
  const any_team_lead_1 = home_lead_1 + away_lead_1;
  const any_team_lead_2 = home_lead_2 + away_lead_2;
  const any_team_lead_3 = home_lead_3 + away_lead_3;

  const btts_2plus = sumWhere((i, j) => i >= 2 && j >= 2);

  // Early goals (first ~22% of match)
  const EARLY_FRAC = 0.22;
  const earlyPmfH: number[] = [], earlyPmfA: number[] = [];
  for (let k = 0; k <= MAX_GOALS; k++) {
    earlyPmfH.push(poissonPmf(k, lambdaHome * EARLY_FRAC));
    earlyPmfA.push(poissonPmf(k, lambdaAway * EARLY_FRAC));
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

  const halveH: number[] = [], halveA: number[] = [];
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
      btts_yes, btts_no: 1 - btts_yes, btts_2plus,
      over_0_5, under_0_5: 1 - over_0_5,
      over_1_5, under_1_5: 1 - over_1_5,
      over_2_5, under_2_5: 1 - over_2_5,
      over_3_5, under_3_5: 1 - over_3_5,
      over_4_5, under_4_5: 1 - over_4_5,
      over_5_5, under_5_5: 1 - over_5_5,
      draw_at_90,
      clean_sheet_home: cs_home,
      clean_sheet_away: cs_away,
      home_margin_1: sumWhere((i, j) => i - j === 1),
      home_margin_2: sumWhere((i, j) => i - j === 2),
      home_margin_3plus: sumWhere((i, j) => i - j >= 3),
      away_margin_1: sumWhere((i, j) => j - i === 1),
      away_margin_2: sumWhere((i, j) => j - i === 2),
      away_margin_3plus: sumWhere((i, j) => j - i >= 3),
      ht_home, ht_draw, ht_away,
      handicap_home_minus_1, handicap_home_minus_2,
      handicap_home_plus_1, handicap_home_plus_2,
      asian_home_minus_2_5, asian_home_minus_1_5, asian_home_minus_0_5,
      asian_home_plus_0_5, asian_level,
      first_home, first_none, first_away,
      home_lead_1, home_lead_2, home_lead_3,
      away_lead_1, away_lead_2, away_lead_3,
      any_team_lead_1, any_team_lead_2, any_team_lead_3,
      early_over_1_5, early_over_2_5, early_over_3_5,
    },
    is_sample: false,
  };
}
