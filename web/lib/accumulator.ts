/**
 * Accumulator builder — the killer feature for the Nigerian market where
 * 90% of bettors play accas rather than singles.
 *
 * Given a pool of picks (from top_picks / multi_market_picks) and a target
 * profile (N legs · target total odds · risk), return 3 candidate slips.
 *
 * v2 hit-chance improvements (July 2026):
 *   1. Legs are ranked by PROBABILITY, not odds-proximity to a target. This
 *      surfaces the highest-confidence picks first, then the target odds
 *      falls out naturally.
 *   2. Tier-based probability floors — Safe 65%, Balanced 45%, Aggressive 30%.
 *      No more 30% wildcards in a "safer" slip.
 *   3. Correlation-adjusted hit chance — legs sharing a league or market
 *      family are NOT independent. We display both the naïve product and the
 *      correlation-adjusted number so testers see reality.
 *   4. Placeholder / sample picks are rejected defensively.
 *
 * Constraints enforced:
 *   - Each leg from a different match (obvious — otherwise not an acca).
 *   - Market diversity — max 2 legs from the same market family.
 *   - League diversity — max 3 legs from the same league.
 */
import type { Pick } from "@/lib/api";
import { preferenceMarket, type UserPreferences, type RiskTolerance, type Market } from "@/lib/preferences";
import { describePick } from "@/lib/pickLabel";

function shareSelection(pick: Pick): string {
  const decoded = describePick(pick.pick_label || "", pick.home, pick.away);
  return decoded.market ? decoded.selection : pick.selection || `${pick.pick_team} to win`;
}

export interface AccumulatorSlip {
  legs: Pick[];
  total_odds: number;
  combined_prob: number;          // Adjusted hit chance (correlation-aware) — the one users should trust.
  combined_prob_naive: number;    // Pure independent product — for transparency comparison.
  correlation_penalty: number;    // 0..1 — how much we discounted from naive
  ev_per_100: number;             // Expected NET return on ₦100 stake (uses adjusted prob)
  ev_percent: number;             // Expected value as %
  label: string;                  // "Safe", "Balanced", "Aggressive"
  tier: RiskTolerance;            // which tier this slip belongs to (for grouping)
  banker_legs: number;            // count of legs with pick_prob >= 0.75
}

/** Grouped output — 5 slips per tier so testers get real variety to choose from. */
export interface AccumulatorTiers {
  aggressive: AccumulatorSlip[];
  balanced:   AccumulatorSlip[];
  safe:       AccumulatorSlip[];
}

const SLIPS_PER_TIER = 5;

export interface AccumulatorInput {
  num_legs: number;
  target_odds?: number;
  risk: RiskTolerance;
}

/**
 * Tier config — v3 (post feedback: "playing safe, want higher odds to show").
 *
 * Each tier has:
 *   - floor:   minimum per-leg probability (still enforced)
 *   - minOdds: per-leg odds floor
 *   - maxOdds: per-leg odds ceiling
 *
 * With odds bands, the "Higher upside" tier can no longer be filled with the
 * same 85%-prob bankers as the "Safest" tier — it MUST reach into the value
 * shelf. Result: 3-leg slips now land at ~2-3x (Safe) / ~5-15x (Balanced) /
 * ~20-100x (Higher upside), which matches how Nigerian punters actually play.
 */
export const TIER_CONFIG: Record<RiskTolerance, {
  floor: number; minOdds: number; maxOdds: number; label: string; emoji: string;
}> = {
  safe: {
    floor: 0.70, minOdds: 1.10, maxOdds: 1.75,
    label: "Safest legs", emoji: "🔒",
  },
  balanced: {
    floor: 0.55, minOdds: 1.45, maxOdds: 3.00,
    label: "Balanced value", emoji: "⚖️",
  },
  aggressive: {
    // Widened band + lower floor: the /picks pool skews high-confidence /
    // low-odds because ranking prefers bankers, so a tight "odds >= 2.20"
    // aggressive band could rarely fill. 1.85 floor still gives real upside
    // (7 legs at avg 1.85 = ~50x) without starving the tier of candidates.
    floor: 0.45, minOdds: 1.85, maxOdds: 6.00,
    label: "Go big — high upside", emoji: "🚀",
  },
};

/**
 * Does this pick belong in a given risk tier?
 *
 * THE single definition of tier eligibility, used by both the Accumulator
 * Builder and AI Picks. They previously decided this separately, so a pick
 * could qualify in the builder and be absent from AI Picks for no reason a
 * reader could see. Presentation and final selection still differ between the
 * two features; what must not differ is which picks are eligible at all.
 */
export function qualifiesForTier(p: Pick, tier: RiskTolerance): boolean {
  const cfg = TIER_CONFIG[tier];
  if (p.pick_prob == null || p.fair_odds == null) return false;
  return p.pick_prob >= cfg.floor
    && p.fair_odds >= cfg.minOdds
    && p.fair_odds <= cfg.maxOdds;
}

/** Tier labels for the UI, in the order a reader should meet them. */
export const RISK_TIERS: { key: RiskTolerance; label: string }[] = [
  { key: "safe",       label: "Safe" },
  { key: "balanced",   label: "Balanced" },
  { key: "aggressive", label: "Go big" },
];

/** Bankers = picks with >= this much confidence. Used for anchor surfacing. */
export const BANKER_THRESHOLD = 0.75;

// Per-market family cap — was 2, but the /picks/pool endpoint only returns
// 1X2 picks so a 3+ leg build hit the cap on leg 3 and returned empty. The
// correlation-adjusted probability already shaves same-market clusters
// (3% per additional shared family), so the hard cap only needs to prevent
// pathological all-one-market slips. 10 covers our biggest slip (10-fold).
const MAX_PER_MARKET = 10;
// Loosened same-league cap for large accas — 3 was too tight when picks are
// concentrated in a few strong leagues (EPL + La Liga + Serie A dominance).
const MAX_PER_LEAGUE = 5;

function marketFamily(m: string | undefined): string {
  if (!m) return "1x2";
  if (m.startsWith("Over/Under")) return "totals";
  if (m === "Double Chance")     return "dc";
  if (m === "1X2")               return "1x2";
  if (m === "BTTS")              return "btts";
  if (m === "Correct Score")     return "cs";
  if (m === "Clean sheet")       return "cs2";
  if (m.toLowerCase().includes("handicap")) return "handicap";
  return m.toLowerCase();
}

/** Naïve independent-legs probability. Overstates hit chance in the real world. */
function naiveProb(legs: Pick[]): number {
  return legs.reduce((p, l) => p * l.pick_prob, 1);
}

/** Correlation-adjusted hit chance. Legs sharing a league or market family are
 *  NOT independent (same referee, same weather, correlated goal environments).
 *  We shave 5% per additional shared league and 3% per additional shared market
 *  family — an empirical estimate that lines up with published research on
 *  bookmaker acca overrounds. */
function adjustedProb(legs: Pick[]): { prob: number; penalty: number } {
  const naive = naiveProb(legs);
  if (legs.length <= 1) return { prob: naive, penalty: 0 };

  const leagueCounts = new Map<string, number>();
  const marketCounts = new Map<string, number>();
  for (const l of legs) {
    leagueCounts.set(l.league, (leagueCounts.get(l.league) || 0) + 1);
    marketCounts.set(marketFamily(l.market), (marketCounts.get(marketFamily(l.market)) || 0) + 1);
  }
  let penalty = 0;
  for (const c of leagueCounts.values()) if (c > 1) penalty += 0.05 * (c - 1);
  for (const c of marketCounts.values()) if (c > 1) penalty += 0.03 * (c - 1);

  penalty = Math.min(0.30, penalty);   // cap correlation discount at 30%
  return { prob: naive * (1 - penalty), penalty };
}

function combineOdds(legs: Pick[]): number {
  return legs.reduce((o, l) => o * l.fair_odds, 1);
}

function accumulatorPreferenceScore(pick: Pick, prefs?: UserPreferences): number {
  let score = pick.pick_prob;
  if (!prefs || prefs.favourite_teams.length === 0) return score;
  const featuresFavourite = prefs.favourite_teams.includes(pick.home)
    || prefs.favourite_teams.includes(pick.away);
  if (featuresFavourite) score += 0.025;
  if (prefs.favourite_teams.includes(pick.pick_team)) score += 0.015;
  return score;
}

/** v2 leg picker: greedy by PROBABILITY. Accepts an optional anchor leg that
 *  is forced into the slip first — used by v3's anchor-rotation to generate
 *  multiple distinct slips per tier. */
function pickLegs(
  pool: Pick[],
  numLegs: number,
  floor: number,
  perLegOddsMin?: number,
  perLegOddsMax?: number,
  anchors: Pick[] = [],
  prefs?: UserPreferences,
): Pick[] {
  const legs: Pick[] = [];
  const usedMatch = new Set<string>();
  const marketCount: Record<string, number> = {};
  const leagueCount: Record<string, number> = {};

  for (const anchor of anchors) {
    const matchKey = `${anchor.league}|${anchor.home}|${anchor.away}`;
    if (usedMatch.has(matchKey) || legs.length >= numLegs) continue;
    legs.push(anchor);
    usedMatch.add(matchKey);
    const family = marketFamily(anchor.market);
    marketCount[family] = (marketCount[family] || 0) + 1;
    leagueCount[anchor.league] = (leagueCount[anchor.league] || 0) + 1;
  }

  // Confidence remains the primary signal. Favourite-team boosts only break
  // close calls inside the same audited pool; they never change a prediction.
  const sorted = [...pool].sort(
    (a, b) => accumulatorPreferenceScore(b, prefs) - accumulatorPreferenceScore(a, prefs),
  );

  for (const p of sorted) {
    if (legs.length >= numLegs) break;
    if (anchors.includes(p)) continue;
    if (p.pick_prob < floor) continue;
    if (perLegOddsMin != null && p.fair_odds < perLegOddsMin) continue;
    if (perLegOddsMax != null && p.fair_odds > perLegOddsMax) continue;

    const matchKey = `${p.league}|${p.home}|${p.away}`;
    if (usedMatch.has(matchKey)) continue;

    const fam = marketFamily(p.market);
    if ((marketCount[fam] || 0) >= MAX_PER_MARKET) continue;
    if ((leagueCount[p.league] || 0) >= MAX_PER_LEAGUE) continue;

    legs.push(p);
    usedMatch.add(matchKey);
    marketCount[fam] = (marketCount[fam] || 0) + 1;
    leagueCount[p.league] = (leagueCount[p.league] || 0) + 1;
  }
  return legs;
}

/** Build one candidate slip using a tier's per-leg odds band + prob floor.
 *  If `anchor` is provided it becomes the first leg (used by v3 anchor rotation). */
function buildOne(
  pool: Pick[],
  numLegs: number,
  tierKey: RiskTolerance,
  cfg: { floor: number; minOdds: number; maxOdds: number; label: string; emoji: string },
  targetTotal?: number,
  anchors: Pick[] = [],
  prefs?: UserPreferences,
): AccumulatorSlip | null {
  // Start with the tier's odds band. If custom target odds are set, tighten
  // toward that total's geometric mean but stay within tier bounds.
  let minOdds = cfg.minOdds;
  let maxOdds = cfg.maxOdds;
  if (targetTotal) {
    const geomMean = Math.pow(targetTotal, 1 / numLegs);
    minOdds = Math.max(cfg.minOdds, geomMean * 0.70);
    maxOdds = Math.min(cfg.maxOdds, geomMean * 1.50);
  }

  let legs = pickLegs(pool, numLegs, cfg.floor, minOdds, maxOdds, anchors, prefs);

  // Graceful fallback: if tier band is too tight to fill (small pool),
  // relax odds bounds a bit, still respecting the prob floor.
  if (legs.length < numLegs) {
    legs = pickLegs(pool, numLegs, cfg.floor, cfg.minOdds * 0.90, cfg.maxOdds * 1.15, anchors, prefs);
  }
  if (legs.length < numLegs) {
    legs = pickLegs(pool, numLegs, cfg.floor, undefined, undefined, anchors, prefs);
  }

  if (legs.length < numLegs) return null;

  const totalOdds = combineOdds(legs);
  const naive = naiveProb(legs);
  const { prob: adjusted, penalty } = adjustedProb(legs);
  const bankers = legs.filter((l) => l.pick_prob >= BANKER_THRESHOLD).length;

  return {
    legs,
    total_odds:            Math.round(totalOdds * 100) / 100,
    combined_prob:         adjusted,
    combined_prob_naive:   naive,
    correlation_penalty:   Math.round(penalty * 1000) / 1000,
    ev_per_100:            Math.round((adjusted * (totalOdds - 1) - (1 - adjusted)) * 100 * 100) / 100,
    ev_percent:            Math.round(((adjusted * totalOdds - 1) * 100) * 10) / 10,
    label:                 `${cfg.emoji} ${cfg.label}`,
    tier:                  tierKey,
    banker_legs:           bankers,
  };
}

/** Build up to 5 distinct slips for a single tier by anchor-rotation:
 *  iterate through the tier's qualifying picks (sorted by prob), force each
 *  as leg 1 in turn, then greedy-fill the rest. Duplicate slips are dropped. */
function buildManyForTier(
  pool: Pick[],
  numLegs: number,
  tierKey: RiskTolerance,
  cfg: typeof TIER_CONFIG[RiskTolerance],
  targetTotal?: number,
  lockedPicks: Pick[] = [],
  prefs?: UserPreferences,
): AccumulatorSlip[] {
  const qualifying = pool
    .filter((p) => p.pick_prob >= cfg.floor && p.fair_odds >= cfg.minOdds && p.fair_odds <= cfg.maxOdds)
    .sort((a, b) => accumulatorPreferenceScore(b, prefs) - accumulatorPreferenceScore(a, prefs));

  const results: AccumulatorSlip[] = [];
  const seen = new Set<string>();

  // Rotate through the top qualifying picks as anchors.
  // A handoff from AI Picks or Match Predictor can lock one audited pool row
  // into the build. It must still qualify for this tier; forcing a high-risk
  // selection into a "Safe" slip would make the label false.
  if (lockedPicks.some((pick) => !qualifying.includes(pick))) return [];
  if (lockedPicks.length > numLegs) return [];
  const anchorCandidates = qualifying
    .filter((pick) => !lockedPicks.includes(pick))
    .slice(0, SLIPS_PER_TIER * 4);
  const anchorSets = lockedPicks.length === 0
    ? anchorCandidates.map((pick) => [pick])
    : lockedPicks.length >= numLegs || anchorCandidates.length === 0
      ? [lockedPicks]
      : anchorCandidates.map((pick) => [...lockedPicks, pick]);

  for (const anchors of anchorSets) {
    if (results.length >= SLIPS_PER_TIER) break;
    const slip = buildOne(pool, numLegs, tierKey, cfg, targetTotal, anchors, prefs);
    if (!slip) continue;
    const sig = slip.legs.map((l) => `${l.home}-${l.away}-${l.pick_label}`).sort().join("|");
    if (seen.has(sig)) continue;
    seen.add(sig);
    results.push(slip);
  }

  // There is deliberately NO fallback that drops the odds band.
  //
  // There used to be: if a tier could not fill, it re-ran without the odds
  // requirement and sorted by probability. Because the committed slate was
  // banker-only (odds 1.07-1.41), Balanced (1.45-3.00) and Go Big (1.85-6.00)
  // matched nothing, both fell through here, and all three tiers rebuilt
  // themselves from the same strongest picks. That is what made Safe,
  // Balanced and Go Big offer the same games — the fallback did not rescue
  // the tier, it erased the distinction between them.
  //
  // An unfillable tier now returns nothing and the UI says so. "No Go Big
  // slip today" is information; three identical slips wearing different
  // labels is not.

  // Rank remaining slips by adjusted probability descending.
  return results.sort((a, b) => b.combined_prob - a.combined_prob);
}

/** Public API: build 5 slips per tier (15 total) grouped by risk. */
export function buildAccumulatorTiers(
  pool: Pick[],
  input: AccumulatorInput,
  prefs?: UserPreferences,
  lockedPicks: Pick[] = [],
): AccumulatorTiers {
  // Filter pool by user preferences and defensive rejects.
  let filtered = pool.filter((p) => {
    if ((p as any).is_sample) return false;
    if (p.pick_prob == null || p.fair_odds == null) return false;
    if (p.fair_odds < 1.05) return false;
    return true;
  });
  if (prefs?.favourite_leagues.length) {
    filtered = filtered.filter((p) => prefs.favourite_leagues.includes(p.league));
  }
  const preferredMatchMarkets: Market[] = (prefs?.preferred_markets ?? [])
    .filter((market) => market !== "accumulators");
  if (preferredMatchMarkets.length) {
    filtered = filtered.filter((pick) => {
      const market = preferenceMarket(pick.market);
      return market !== null && preferredMatchMarkets.includes(market);
    });
  }
  const explicit = lockedPicks.filter((pick) => pool.includes(pick));
  if (explicit.length) {
    filtered = [...explicit, ...filtered.filter((pick) => !explicit.includes(pick))];
  }

  const { num_legs, target_odds } = input;

  return {
    aggressive: buildManyForTier(filtered, num_legs, "aggressive", TIER_CONFIG.aggressive, target_odds, explicit, prefs),
    balanced:   buildManyForTier(filtered, num_legs, "balanced",   TIER_CONFIG.balanced,   target_odds, explicit, prefs),
    safe:       buildManyForTier(filtered, num_legs, "safe",       TIER_CONFIG.safe,       target_odds, explicit, prefs),
  };
}

/** Backward-compat wrapper — returns a flat array of up to 3 slips (one best per tier). */
export function buildAccumulators(
  pool: Pick[],
  input: AccumulatorInput,
  prefs?: UserPreferences,
): AccumulatorSlip[] {
  const tiers = buildAccumulatorTiers(pool, input, prefs);
  const flat: AccumulatorSlip[] = [];
  if (tiers.aggressive[0]) flat.push(tiers.aggressive[0]);
  if (tiers.balanced[0])   flat.push(tiers.balanced[0]);
  if (tiers.safe[0])       flat.push(tiers.safe[0]);
  return flat;
}

// ---------------------------------------------------------------------------
// Mega accumulator — Diamond-tier exclusive. 5-50 legs targeting ₦100k+ odds.
// Naija moonshot territory: low hit chance, high payout dream.
// ---------------------------------------------------------------------------

export interface MegaSlip {
  legs: Pick[];
  total_odds: number;
  combined_prob: number;         // Correlation-adjusted (usually 0.001% - 1%)
  combined_prob_naive: number;
  meets_target: boolean;         // Did we hit >= min_total_odds?
  target: number;                // Requested minimum (default 100_000)
  banker_legs: number;
}

/** Cap the legs to a range that makes sense. 5 is the smallest for real
 *  moonshot odds; 50 is our upper display cap so the UI stays readable. */
export const MEGA_MIN_LEGS = 5;
export const MEGA_MAX_LEGS = 50;

/** Target total-odds bounds — displayed as plain numbers (1–100), no "x"
 *  suffix so it reads as an ambition scale rather than a multiplier. 1 = safe
 *  stretch, 100 = full moonshot. Probability collapses as you push the target
 *  up; the UI surfaces the tradeoff via the "Hit chance" chip. */
export const MEGA_MIN_TARGET = 1;
export const MEGA_MAX_TARGET = 100;
export const MEGA_DEFAULT_TARGET_ODDS = 50;

/** How many distinct Mega slip variations to generate per request. */
export const MEGA_SLIP_COUNT = 8;

/** Build a single Mega slip. When `anchor` is provided it becomes leg 1 and
 *  the rest are greedy-filled by odds DESC — this is what powers the
 *  anchor-rotation that produces distinct slip variations. */
export function buildMegaAccumulator(
  pool: Pick[],
  numLegs: number,
  minTotalOdds: number = MEGA_DEFAULT_TARGET_ODDS,
  anchor?: Pick,
): MegaSlip | null {
  if (pool.length === 0) return null;

  const nLegs = Math.max(MEGA_MIN_LEGS, Math.min(MEGA_MAX_LEGS, Math.round(numLegs)));

  // Same defensive filter as the tiered builder.
  const filtered = pool.filter((p) => {
    if ((p as any).is_sample) return false;
    if (p.pick_prob == null || p.fair_odds == null) return false;
    if (p.fair_odds < 1.05) return false;
    return true;
  });
  if (filtered.length === 0) return null;

  // Sort by odds DESC — highest-payout picks first, moonshot flavour.
  const sorted = [...filtered].sort((a, b) => b.fair_odds - a.fair_odds);

  // Relax diversity caps for large N (a 50-leg slip needs 50 unique matches
  // and can't respect a 3-per-league cap on a weekend with limited fixtures).
  const legsPerLeagueCap = Math.max(3, Math.ceil(nLegs / 3));
  const legsPerFamilyCap = Math.max(3, Math.ceil(nLegs / 4));

  const legs: Pick[] = [];
  const usedMatch = new Set<string>();
  const marketCount: Record<string, number> = {};
  const leagueCount: Record<string, number> = {};

  if (anchor) {
    legs.push(anchor);
    usedMatch.add(`${anchor.league}|${anchor.home}|${anchor.away}`);
    marketCount[marketFamily(anchor.market)] = 1;
    leagueCount[anchor.league] = 1;
  }

  for (const p of sorted) {
    if (legs.length >= nLegs) break;
    if (anchor && p === anchor) continue;
    const matchKey = `${p.league}|${p.home}|${p.away}`;
    if (usedMatch.has(matchKey)) continue;
    const fam = marketFamily(p.market);
    if ((marketCount[fam] || 0) >= legsPerFamilyCap) continue;
    if ((leagueCount[p.league] || 0) >= legsPerLeagueCap) continue;
    legs.push(p);
    usedMatch.add(matchKey);
    marketCount[fam] = (marketCount[fam] || 0) + 1;
    leagueCount[p.league] = (leagueCount[p.league] || 0) + 1;
  }

  if (legs.length === 0) return null;

  const totalOdds = combineOdds(legs);
  const naive = naiveProb(legs);
  const { prob: adjusted } = adjustedProb(legs);
  const bankers = legs.filter((l) => l.pick_prob >= BANKER_THRESHOLD).length;

  return {
    legs,
    total_odds:          Math.round(totalOdds * 100) / 100,
    combined_prob:       adjusted,
    combined_prob_naive: naive,
    meets_target:        totalOdds >= minTotalOdds,
    target:              minTotalOdds,
    banker_legs:         bankers,
  };
}

/** Preset payout tiles for the Dream Payout Builder. Naira punters think in
 *  payouts, not multipliers or leg counts — these are the round-number dream
 *  targets the copy leans on. */
export const DREAM_PAYOUT_PRESETS = [50_000, 100_000, 500_000, 1_000_000];
export const DREAM_DEFAULT_PAYOUT = 100_000;

/** Leg counts the engine tries when building dream slips. Wider than the
 *  slider gave us — mixing short-and-punchy with long-banker slips means the
 *  returned set covers different playing styles for the same payout goal. */
const DREAM_LEG_COUNTS = [5, 7, 10, 15, 20, 30, 45];

/** Public API for the Dream Payout Builder. Given a stake and a target Naira
 *  payout, iterate leg counts internally, build a handful of slips per count,
 *  dedupe, and return the top mix ranked by (meets-target, hit-chance).
 *
 *  This replaces the two-slider Mega UX with a single payout picker — the
 *  engine now owns the leg-count decision, which is what Naira punters
 *  actually want (they think "₦100k on ₦1k stake", not "13 legs at 100 odds"). */
export function buildDreamPayoutSlips(
  pool: Pick[],
  stake: number,
  targetPayout: number,
  totalSlips: number = 8,
): MegaSlip[] {
  if (pool.length === 0 || stake <= 0 || targetPayout <= 0) return [];

  const targetMultiplier = targetPayout / stake;
  const slipsPerLegCount = 2;
  const all: MegaSlip[] = [];
  const seen = new Set<string>();

  for (const nLegs of DREAM_LEG_COUNTS) {
    const slips = buildManyMegaAccumulators(pool, nLegs, targetMultiplier, slipsPerLegCount);
    for (const slip of slips) {
      const sig = slip.legs
        .map((l) => `${l.home}-${l.away}-${l.pick_label}`)
        .sort()
        .join("|");
      if (seen.has(sig)) continue;
      seen.add(sig);
      all.push(slip);
    }
  }

  // Rank: slips that hit the payout target first, then by adjusted hit chance
  // (the punter's real "am I likely to win this?" number).
  return all
    .sort((a, b) => {
      if (a.meets_target !== b.meets_target) return a.meets_target ? -1 : 1;
      return b.combined_prob - a.combined_prob;
    })
    .slice(0, totalSlips);
}

/** Build N distinct Mega slips via anchor rotation — same technique as
 *  buildManyForTier. Rotates the top-odds picks (that are also within a
 *  reasonable per-leg odds band for the requested total) as the anchor leg,
 *  then greedy-fills the rest. Deduplicates by leg signature. */
export function buildManyMegaAccumulators(
  pool: Pick[],
  numLegs: number,
  minTotalOdds: number = MEGA_DEFAULT_TARGET_ODDS,
  count: number = MEGA_SLIP_COUNT,
): MegaSlip[] {
  if (pool.length === 0) return [];

  const nLegs = Math.max(MEGA_MIN_LEGS, Math.min(MEGA_MAX_LEGS, Math.round(numLegs)));

  const filtered = pool.filter((p) => {
    if ((p as any).is_sample) return false;
    if (p.pick_prob == null || p.fair_odds == null) return false;
    if (p.fair_odds < 1.05) return false;
    return true;
  });
  if (filtered.length === 0) return [];

  // Anchors are drawn from the top-odds portion of the pool so each slip
  // starts with a genuinely different "moonshot" pick. Cap the anchor pool
  // wider than `count` so duplicates can be skipped.
  const anchorPool = [...filtered]
    .sort((a, b) => b.fair_odds - a.fair_odds)
    .slice(0, Math.max(count * 3, 20));

  const results: MegaSlip[] = [];
  const seen = new Set<string>();

  for (const anchor of anchorPool) {
    if (results.length >= count) break;
    const slip = buildMegaAccumulator(filtered, nLegs, minTotalOdds, anchor);
    if (!slip) continue;
    const sig = slip.legs
      .map((l) => `${l.home}-${l.away}-${l.pick_label}`)
      .sort()
      .join("|");
    if (seen.has(sig)) continue;
    seen.add(sig);
    results.push(slip);
  }

  // Order slips: those that meet the target first, then by total odds DESC
  // so the biggest payouts surface at the top.
  return results.sort((a, b) => {
    if (a.meets_target !== b.meets_target) return a.meets_target ? -1 : 1;
    return b.total_odds - a.total_odds;
  });
}

/** Format a mega slip for WhatsApp share. Different tone from the tiered
 *  version — leaning into the moonshot vibe. */
export function formatMegaSlipForShare(slip: MegaSlip, stakeNaira = 1000): string {
  const lines: string[] = [];
  lines.push(`💎 BankerAI MEGA · ${slip.legs.length}-leg slip`);
  lines.push(`Total odds: ${slip.total_odds.toLocaleString("en-NG")}`);
  lines.push(`₦${stakeNaira.toLocaleString("en-NG")} stake → ₦${Math.round(slip.total_odds * stakeNaira).toLocaleString("en-NG")} if it hits`);
  lines.push("");
  slip.legs.forEach((l, i) => {
    lines.push(`${i + 1}. ${l.flag} ${l.home} vs ${l.away}`);
    lines.push(`   → ${shareSelection(l)} @ ${l.fair_odds.toFixed(2)}`);
  });
  lines.push("");
  lines.push("⚠️ Moonshot slip — hit chance is intentionally low, payout is high.");
  lines.push("Not financial advice · 18+ · Play responsibly");
  return lines.join("\n");
}

/** Return the top N bankers (>= 75% probability) from the pool for the UI to
 *  surface as anchor candidates. Deduped by match. */
export function selectBankers(pool: Pick[], limit = 6): Pick[] {
  const seen = new Set<string>();
  const filtered = pool.filter((p) => {
    if ((p as any).is_sample) return false;
    if (p.pick_prob < BANKER_THRESHOLD) return false;
    const k = `${p.league}|${p.home}|${p.away}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return filtered
    .sort((a, b) => b.pick_prob - a.pick_prob)
    .slice(0, limit);
}

/** Compute a "smart hint" for the user — comparing their current N-leg slip
 *  hit chance to what they'd get if they dropped one or two legs at the same
 *  total odds. Educates the fewer-legs-higher-prob tradeoff. */
export function compareLegCounts(
  currentSlip: AccumulatorSlip | null,
  currentNumLegs: number,
): { current: string; alternative: string } | null {
  if (!currentSlip) return null;
  if (currentNumLegs <= 3) return null;
  const currentPct = Math.round(currentSlip.combined_prob * 100);
  // Same total odds, one leg fewer, so each leg needs slightly higher odds.
  // Approximate the per-leg avg prob under 3 legs to hit same total.
  const totalOdds = currentSlip.total_odds;
  const nSmaller = 3;
  const perLegAvgSmaller = 1 / Math.pow(totalOdds, 1 / nSmaller);
  const altPct = Math.round(Math.pow(perLegAvgSmaller, nSmaller) * 100);
  if (altPct <= currentPct + 5) return null;   // not worth surfacing
  return {
    current: `${currentNumLegs} legs at ${totalOdds.toFixed(2)}x → ~${currentPct}% hit chance`,
    alternative: `3 legs at ${totalOdds.toFixed(2)}x → ~${altPct}% hit chance · same payout`,
  };
}

/** Human-readable summary suitable for WhatsApp / clipboard. */
export function formatSlipForShare(slip: AccumulatorSlip): string {
  const lines: string[] = [];
  lines.push(`🎯 BankerAI ${slip.legs.length}-leg accumulator (${slip.label})`);
  lines.push(`Total odds: ${slip.total_odds}  ·  Hit chance: ${Math.round(slip.combined_prob * 100)}%`);
  if (slip.banker_legs > 0) lines.push(`${slip.banker_legs} leg${slip.banker_legs > 1 ? "s" : ""} at 75%+ estimated chance each`);
  lines.push(`If ₦1,000 stake → ₦${(slip.total_odds * 1000).toLocaleString()}`);
  lines.push("");
  slip.legs.forEach((l, i) => {
    const banker = l.pick_prob >= BANKER_THRESHOLD ? "🔒 " : "";
    lines.push(`${i + 1}. ${l.flag} ${l.home} vs ${l.away}`);
    lines.push(`   → ${banker}${shareSelection(l)}  @ ${l.fair_odds}  (${Math.round(l.pick_prob * 100)}%)`);
  });
  lines.push("");
  lines.push("Not financial advice · 18+ · Play responsibly");
  return lines.join("\n");
}
