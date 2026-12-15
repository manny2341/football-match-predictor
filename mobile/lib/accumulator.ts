/**
 * Accumulator builder — mobile version.
 * Same logic as web/lib/accumulator.ts.
 */
import type { Pick } from "@/lib/api";
import type { UserPreferences, RiskTolerance } from "@/lib/preferences";
import { displayPickTerms } from "@/lib/marketTerms";
import { marketFamily } from "../../shared/markets";
import { slipChance } from "../../shared/accumulatorChance";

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

const MAX_PER_MARKET = 2;
const MAX_PER_LEAGUE = 3;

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

function buildOne(pool: Pick[], numLegs: number, targetTotal: number, label: string): AccumulatorSlip | null {
  const gm = Math.pow(targetTotal, 1 / numLegs);
  const min = Math.max(1.05, gm * 0.75);
  const max = gm * 1.50;
  const legs = pickLegs(pool, numLegs, min, max);
  if (legs.length < numLegs) return null;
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

export function buildAccumulators(
  pool: Pick[], input: AccumulatorInput, prefs?: UserPreferences,
): AccumulatorSlip[] {
  let filtered = pool;
  if (prefs?.favourite_leagues && prefs.favourite_leagues.length > 0) {
    filtered = filtered.filter((p) => prefs.favourite_leagues.includes(p.league));
  }
  filtered = filtered.filter((p) => p.pick_prob >= 0.35 && p.fair_odds >= 1.10);
  const { num_legs, target_odds } = input;
  const targets = target_odds
    ? [
        { odds: target_odds * 0.7, label: "Safer variant" },
        { odds: target_odds,       label: "On target" },
        { odds: target_odds * 1.5, label: "Higher upside" },
      ]
    : [
        { odds: Math.max(2, Math.pow(1.20, num_legs)), label: "Safer bankers" },
        { odds: Math.max(5, Math.pow(1.55, num_legs)), label: "Balanced value" },
        { odds: Math.max(10, Math.pow(1.90, num_legs)), label: "Higher upside" },
      ];
  const out: AccumulatorSlip[] = [];
  for (const t of targets) {
    const s = buildOne(filtered, num_legs, t.odds, t.label);
    if (s) out.push(s);
  }
  return out;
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
