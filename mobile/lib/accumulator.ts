/**
 * Accumulator builder — mobile version.
 * Same logic as web/lib/accumulator.ts.
 */
import type { Pick } from "@/lib/api";
import type { UserPreferences, RiskTolerance } from "@/lib/preferences";
import { displayPickTerms } from "@/lib/marketTerms";
import { marketFamily } from "../../shared/markets";
import { slipChance } from "../../shared/accumulatorChance";
import { onTarget, pickLegsTowardTarget, targetMissRatio } from "../../shared/accumulatorTarget";

export interface AccumulatorSlip {
  legs: Pick[];
  total_odds: number;
  /** Chance all legs land: calibrated legs, then the correlation discount
   *  (shared/accumulatorChance.ts, the same calculation as the website). */
  combined_prob: number;
  /** Plain product of the published chances, shown for comparison. */
  combined_prob_naive: number;
  correlation_penalty: number;
  label: string;
}

export interface AccumulatorInput {
  num_legs: number;
  target_odds?: number;
  risk: RiskTolerance;
}

// The website's caps. The app kept 2 per market family and 3 per league
// after the website raised them, and with today's handful of markets a cap
// of 2 left 3+ leg slips unbuildable even when the matches were there.
const MAX_PER_MARKET = 10;
const MAX_PER_LEAGUE = 5;

// This used to multiply the published chances and stop there: no
// correlation discount, no calibration. On held-out days that read 3-6
// points above how often such slips actually won.
function combineProbs(legs: Pick[]): { odds: number; prob: number; naive: number; penalty: number } {
  const odds = legs.reduce((acc, l) => acc * l.fair_odds, 1);
  const { prob, naive, penalty } = slipChance(legs);
  return { odds, prob, naive, penalty };
}

function pickLegs(pool: Pick[], numLegs: number, min: number, max: number): Pick[] {
  const legs: Pick[] = [];
  const usedMatch = new Set<string>();
  const marketCount: Record<string, number> = {};
  const leagueCount: Record<string, number> = {};
  const mid = (min + max) / 2;
  const sorted = [...pool].sort((a, b) =>
    Math.abs(a.fair_odds - mid) - Math.abs(b.fair_odds - mid),
  );
  for (const p of sorted) {
    if (legs.length >= numLegs) break;
    if (p.fair_odds < min || p.fair_odds > max) continue;
    if (p.pick_prob < 0.30) continue;
    const key = p.fixture_id;
    if (usedMatch.has(key)) continue;
    const fam = marketFamily(p.market);
    if ((marketCount[fam] || 0) >= MAX_PER_MARKET) continue;
    if ((leagueCount[p.league] || 0) >= MAX_PER_LEAGUE) continue;
    legs.push(p);
    usedMatch.add(key);
    marketCount[fam] = (marketCount[fam] || 0) + 1;
    leagueCount[p.league] = (leagueCount[p.league] || 0) + 1;
  }
  return legs;
}

function slipFrom(legs: Pick[], label: string): AccumulatorSlip {
  const { odds, prob, naive, penalty } = combineProbs(legs);
  return {
    legs,
    total_odds: Math.round(odds * 100) / 100,
    combined_prob: prob,
    combined_prob_naive: naive,
    correlation_penalty: Math.round(penalty * 1000) / 1000,
    label,
  };
}

function buildOne(pool: Pick[], numLegs: number, targetTotal: number, label: string): AccumulatorSlip | null {
  const gm = Math.pow(targetTotal, 1 / numLegs);
  const min = Math.max(1.05, gm * 0.75);
  const max = gm * 1.50;
  const legs = pickLegs(pool, numLegs, min, max);
  if (legs.length < numLegs) return null;
  return slipFrom(legs, label);
}

/** A slip aimed at a total: each leg goes for the price that still reaches
 *  it. The old target mode only narrowed an odds band around the per-leg
 *  average and took whatever sat nearest its middle, so "10x over 3 legs"
 *  could come back at 6x with nothing on screen saying so. Same picker as
 *  the website (shared/accumulatorTarget.ts). */
function buildAimed(pool: Pick[], numLegs: number, targetTotal: number, label: string): AccumulatorSlip | null {
  const legs = pickLegsTowardTarget(pool, numLegs, targetTotal, {
    fixtureKey: (p) => p.fixture_id,
    eligible: (p) => p.pick_prob >= 0.30,
    bonus: (p) => p.pick_prob,
    maxPerMarket: MAX_PER_MARKET,
    maxPerLeague: MAX_PER_LEAGUE,
  });
  if (legs.length < numLegs) return null;
  return slipFrom(legs, label);
}

/** The picks the builder may use: favourite leagues, then the chance and
 *  price floors. */
function eligiblePool(pool: Pick[], prefs?: UserPreferences): Pick[] {
  let filtered = pool;
  if (prefs?.favourite_leagues && prefs.favourite_leagues.length > 0) {
    filtered = filtered.filter((p) => prefs.favourite_leagues.includes(p.league));
  }
  return filtered.filter((p) => p.pick_prob >= 0.35 && p.fair_odds >= 1.10);
}

const legKey = (slip: AccumulatorSlip) =>
  slip.legs.map((l) => `${l.fixture_id}|${l.market}|${l.selection ?? l.pick_label}`).sort().join(",");

function formatTarget(target: number): string {
  return `${Number(target.toFixed(2))}x`;
}

export function buildAccumulators(
  pool: Pick[], input: AccumulatorInput, prefs?: UserPreferences,
): AccumulatorSlip[] {
  const filtered = eligiblePool(pool, prefs);
  const { num_legs, target_odds } = input;
  const out: AccumulatorSlip[] = [];
  if (target_odds && target_odds > 1) {
    // The slip closest to the target first, then one aimed lower and one
    // higher. A variant that comes out as the same legs is dropped.
    const aims = [
      { odds: target_odds,       label: `Closest to ${formatTarget(target_odds)}` },
      { odds: target_odds * 0.7, label: "Safer variant" },
      { odds: target_odds * 1.5, label: "Higher upside" },
    ];
    const seen = new Set<string>();
    for (const a of aims) {
      const s = buildAimed(filtered, num_legs, a.odds, a.label);
      if (!s || seen.has(legKey(s))) continue;
      seen.add(legKey(s));
      out.push(s);
    }
    return out;
  }
  const targets = [
    { odds: Math.max(2, Math.pow(1.20, num_legs)), label: "Safer bankers" },
    { odds: Math.max(5, Math.pow(1.55, num_legs)), label: "Balanced value" },
    { odds: Math.max(10, Math.pow(1.90, num_legs)), label: "Higher upside" },
  ];
  for (const t of targets) {
    const s = buildOne(filtered, num_legs, t.odds, t.label);
    if (s) out.push(s);
  }
  return out;
}

export interface TargetReport {
  /** The total of the slip that came closest. */
  closest: number;
  /** A leg count that does reach the target from the same picks, if any. */
  suggestedLegs: number | null;
}

/** Null when a slip already lands within 15% of the target (or there is no
 *  target, or no slip). Otherwise what the screen needs to say the target
 *  was missed. The suggestion is only a leg count the builder actually
 *  reached by building it: an estimate from prices alone ignores the
 *  one-per-match and league limits. */
export function targetReport(
  pool: Pick[],
  slips: AccumulatorSlip[],
  input: AccumulatorInput,
  legOptions: number[],
  prefs?: UserPreferences,
): TargetReport | null {
  const target = input.target_odds;
  if (!target || target <= 1 || slips.length === 0) return null;
  const closest = slips.reduce(
    (best, s) => (targetMissRatio(s.total_odds, target) < targetMissRatio(best, target) ? s.total_odds : best),
    slips[0].total_odds,
  );
  if (onTarget(closest, target)) return null;
  const filtered = eligiblePool(pool, prefs);
  const sizes = legOptions
    .filter((n) => n !== input.num_legs)
    .sort((a, b) => Math.abs(a - input.num_legs) - Math.abs(b - input.num_legs) || a - b);
  for (const n of sizes) {
    const s = buildAimed(filtered, n, target, "");
    if (s && onTarget(s.total_odds, target)) return { closest, suggestedLegs: n };
  }
  return { closest, suggestedLegs: null };
}

/** "10", "10.5" and "10,5" all read as a target; anything at or below 1
 *  is not one. */
export function parseTargetOdds(text: string): number | undefined {
  const value = parseFloat(text.trim().replace(",", "."));
  return Number.isFinite(value) && value > 1 ? value : undefined;
}

export function formatSlipForShare(slip: AccumulatorSlip): string {
  const lines: string[] = [];
  lines.push(`🎯 BankerAI ${slip.legs.length}-leg accumulator (${slip.label})`);
  lines.push(`Hit chance: ${Math.round(slip.combined_prob * 100)}%  ·  Model fair odds: ${slip.total_odds.toFixed(2)} (not a bookmaker price)`);
  lines.push("");
  slip.legs.forEach((l, i) => {
    lines.push(`${i + 1}. ${l.flag} ${l.home} vs ${l.away}`);
    lines.push(`   → ${displayPickTerms(l).selection} · fair ${l.fair_odds.toFixed(2)} (${Math.round(l.pick_prob * 100)}%)`);
  });
  lines.push("");
  lines.push("Not financial advice · 18+ · Play responsibly");
  return lines.join("\n");
}
