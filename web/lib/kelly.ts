/**
 * Kelly criterion — optimal stake sizing for positive-EV bets.
 *
 *   K = (p × odds − 1) / (odds − 1)
 *
 * Where p is your true win probability and `odds` is the decimal price.
 * K > 0 means positive expected value; K ≤ 0 means don't bet.
 *
 * Because full Kelly is aggressive (and error-prone with imperfect
 * probability estimates), we recommend FRACTIONAL Kelly by default:
 *   · Quarter Kelly  → 25% of full Kelly stake (conservative)
 *   · Half Kelly     → 50% of full Kelly stake
 *   · Full Kelly     → 100% (only if you trust your probabilities)
 */

export interface KellyResult {
  full: number;           // fraction of bankroll (0-1)
  quarter: number;
  half: number;
  edge_pct: number;       // (p × odds − 1) as a percent
  ev_per_unit: number;    // expected profit per unit staked
  suggested_stake: number;
  cap_applied: boolean;
}

const MAX_STAKE_PCT = 0.10;   // hard 10% ceiling — never risk more even if Kelly says higher

export function kellyRecommendation(
  probability: number,
  odds: number,
  bankroll: number,
  fraction: "quarter" | "half" | "full" = "quarter",
): KellyResult {
  const p = Math.max(0, Math.min(1, probability));
  const b = odds - 1;
  const edgePct = (p * odds - 1);
  const rawKelly = b > 0 ? (p * odds - 1) / b : 0;
  const full = Math.max(0, rawKelly);
  const quarter = full * 0.25;
  const half = full * 0.50;

  const rawFraction = { quarter, half, full }[fraction];
  const capped = Math.min(rawFraction, MAX_STAKE_PCT);
  const cap_applied = rawFraction > MAX_STAKE_PCT;

  return {
    full, quarter, half,
    edge_pct: edgePct,
    ev_per_unit: p * odds - 1,
    suggested_stake: Math.round(capped * bankroll),
    cap_applied,
  };
}
