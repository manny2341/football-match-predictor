/**
 * The chance every leg of an accumulator lands. Shared by the website and the
 * app so the two can never show different figures for the same slip.
 *
 * Two corrections to the plain product of the legs' chances:
 *
 * 1. Each leg uses `calibrated_prob` when the API sends it: how often picks
 *    published at that chance have actually landed, from settled picks only.
 *    Picks listed at 80-85% have landed about 78% of the time, and a small
 *    per-leg gap compounds across a slip.
 * 2. Legs from the same league or market family are not independent, so the
 *    product is discounted 5% per extra shared league and 3% per extra shared
 *    market family, capped at 30%.
 *
 * Backtest, 15 Dec 2026: ~13,000 same-day slips of 2-5 legs built from
 * settled picks. On held-out days the old figure (2 only) read 1.5-5.4
 * points above the real win rate; 1 + 2 came within about 1.5 points on most
 * sizes (Balanced 2-leg was still +3).
 *
 * `pick_prob` is never altered. It is the published, graded chance.
 */
import { marketFamily } from "./markets";

export interface ChanceLeg {
  league: string;
  market?: string | null;
  pick_prob: number;
  calibrated_prob?: number | null;
}

export interface SlipChance {
  /** Chance all legs land: calibrated legs, then the correlation discount. */
  prob: number;
  /** Plain product of the published chances, for transparency. */
  naive: number;
  /** 0..0.30, the correlation discount applied. */
  penalty: number;
  /** True when every leg carried a calibrated chance. */
  calibrated: boolean;
}

const usable = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 1;

/** The chance this leg is multiplied with. */
export function legChance(leg: ChanceLeg): number {
  return usable(leg.calibrated_prob) ? leg.calibrated_prob : leg.pick_prob;
}

export function correlationPenalty(legs: ChanceLeg[]): number {
  if (legs.length <= 1) return 0;
  const leagues = new Map<string, number>();
  const markets = new Map<string, number>();
  for (const leg of legs) {
    leagues.set(leg.league, (leagues.get(leg.league) || 0) + 1);
    const family = marketFamily(leg.market);
    markets.set(family, (markets.get(family) || 0) + 1);
  }
  let penalty = 0;
  for (const count of leagues.values()) if (count > 1) penalty += 0.05 * (count - 1);
  for (const count of markets.values()) if (count > 1) penalty += 0.03 * (count - 1);
  return Math.min(0.30, penalty);
}

export function slipChance(legs: ChanceLeg[]): SlipChance {
  if (legs.length === 0) return { prob: 0, naive: 0, penalty: 0, calibrated: false };
  const naive = legs.reduce((acc, leg) => acc * leg.pick_prob, 1);
  const product = legs.reduce((acc, leg) => acc * legChance(leg), 1);
  const penalty = correlationPenalty(legs);
  return {
    prob: product * (1 - penalty),
    naive,
    penalty,
    calibrated: legs.every((leg) => usable(leg.calibrated_prob)),
  };
}

/**
 * One line telling the reader why the slip's chance is lower than multiplying
 * the chances shown on its legs, or null when the two agree to the percent.
 * Without it a reader who checks 84% x 81% x 77% sees 52%, then a lower slip
 * figure, and reasonably takes it for a bug.
 */
export function slipAdjustmentNote(chance: SlipChance): string | null {
  const listed = Math.round(chance.naive * 100);
  const adjusted = Math.round(chance.prob * 100);
  if (listed === adjusted) return null;
  const why = chance.calibrated && chance.penalty > 0
    ? "for how often picks at these chances have actually landed, and for legs that share a league or market"
    : chance.calibrated
      ? "for how often picks at these chances have actually landed"
      : "for legs that share a league or market";
  return `The legs' listed chances multiply to ${listed}%. Adjusted ${why}, it is ${adjusted}%.`;
}
