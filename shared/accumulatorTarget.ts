/**
 * Building an accumulator toward a total-odds target. Shared by the website
 * and the app so "aim for 10x" means the same thing on both.
 *
 * An exact target is usually impossible: every pick has one fixed price and a
 * day has a handful of them, so only a few totals exist. The builder gets as
 * close as the day's picks allow, and the screen says so when it cannot get
 * within TARGET_TOLERANCE.
 */
import { marketFamily } from "./markets";

export interface TargetLeg {
  fair_odds: number;
  league: string;
  market?: string | null;
}

/** A slip within 15% of the target counts as on target. */
export const TARGET_TOLERANCE = 1.15;

/** How close a slip came to a target, as a ratio (1 = exactly on it). */
export function targetMissRatio(totalOdds: number, targetTotal: number): number {
  return totalOdds >= targetTotal ? totalOdds / targetTotal : targetTotal / totalOdds;
}

export function onTarget(totalOdds: number, targetTotal: number): boolean {
  return targetMissRatio(totalOdds, targetTotal) <= TARGET_TOLERANCE;
}

export interface TowardTargetOptions<T> {
  /** One leg per match: picks with the same key cannot share a slip. */
  fixtureKey: (pick: T) => string;
  /** Extra eligibility (a tier's chance floor and odds band, say). */
  eligible?: (pick: T) => boolean;
  /** Small tiebreak toward a leg; higher is preferred. */
  bonus?: (pick: T) => number;
  /** Picks forced into the slip first. */
  anchors?: T[];
  maxPerMarket: number;
  maxPerLeague: number;
}

/** Choose legs so the slip's total odds land as close as possible to
 *  `targetTotal`. Each remaining leg aims at the per-leg price that would
 *  still reach the target, given what the legs so far multiply to; the
 *  closest price wins (distance in log-odds, so 1.5 vs 2.0 and 3.0 vs 4.0
 *  count the same) and `bonus` breaks near-ties. Returns fewer than `numLegs`
 *  legs when the pool cannot fill the slip. */
export function pickLegsTowardTarget<T extends TargetLeg>(
  pool: T[],
  numLegs: number,
  targetTotal: number,
  opts: TowardTargetOptions<T>,
): T[] {
  const legs: T[] = [];
  const usedMatch = new Set<string>();
  const marketCount: Record<string, number> = {};
  const leagueCount: Record<string, number> = {};
  const take = (p: T) => {
    legs.push(p);
    usedMatch.add(opts.fixtureKey(p));
    const fam = marketFamily(p.market);
    marketCount[fam] = (marketCount[fam] || 0) + 1;
    leagueCount[p.league] = (leagueCount[p.league] || 0) + 1;
  };
  for (const anchor of opts.anchors ?? []) {
    if (legs.length >= numLegs || usedMatch.has(opts.fixtureKey(anchor))) continue;
    take(anchor);
  }

  while (legs.length < numLegs) {
    const product = legs.reduce((acc, l) => acc * l.fair_odds, 1);
    const desired = Math.pow(targetTotal / product, 1 / (numLegs - legs.length));
    let best: T | null = null;
    let bestScore = Infinity;
    for (const p of pool) {
      if (legs.includes(p)) continue;
      if (opts.eligible && !opts.eligible(p)) continue;
      if (usedMatch.has(opts.fixtureKey(p))) continue;
      if ((marketCount[marketFamily(p.market)] || 0) >= opts.maxPerMarket) continue;
      if ((leagueCount[p.league] || 0) >= opts.maxPerLeague) continue;
      const score = Math.abs(Math.log(p.fair_odds / desired)) - 0.05 * (opts.bonus ? opts.bonus(p) : 0);
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (!best) break;
    take(best);
  }
  return legs;
}
