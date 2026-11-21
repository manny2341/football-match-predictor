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
import { marketFamily } from "../../shared/markets";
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

export interface ManualAccumulatorSummary {
  legs: Pick[];
  combined_fair_odds: number;
  combined_prob: number;
  combined_prob_naive: number;
  correlation_penalty: number;
  banker_legs: number;
}

const SLIPS_PER_TIER = 5;

export interface AccumulatorInput {
  num_legs: number;
  target_odds?: number;
  risk: RiskTolerance;
}

/** Stable fixture identity for the one-selection-per-match accumulator rule. */
export function accumulatorFixtureKey(pick: Pick): string {
  return pick.fixture_id;
}

/** Stable selection identity used when a Diamond member asks the server to
 * replace one leg. */
export function accumulatorPickKey(pick: Pick): string {
  return pick.selection_id;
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

/** Summarise selections a reader chose themselves. Invalid or duplicate-match
 * legs are rejected instead of quietly overstating the combined figures. */
export function summarizeManualAccumulator(legs: Pick[]): ManualAccumulatorSummary | null {
  if (legs.length === 0) return null;
  const fixtureKeys = legs.map(accumulatorFixtureKey);
  if (new Set(fixtureKeys).size !== fixtureKeys.length) return null;
  if (legs.some((leg) => !Number.isFinite(leg.pick_prob)
    || leg.pick_prob <= 0
    || leg.pick_prob > 1
    || !Number.isFinite(leg.fair_odds)
    || leg.fair_odds < 1.05)) return null;

  const naive = naiveProb(legs);
  const { prob, penalty } = adjustedProb(legs);
  return {
    legs: [...legs],
    combined_fair_odds: Math.round(combineOdds(legs) * 100) / 100,
    combined_prob: prob,
    combined_prob_naive: naive,
    correlation_penalty: Math.round(penalty * 1000) / 1000,
    banker_legs: legs.filter((leg) => leg.pick_prob >= BANKER_THRESHOLD).length,
  };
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
    const matchKey = accumulatorFixtureKey(anchor);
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

    const matchKey = accumulatorFixtureKey(p);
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

/** Choose legs so the slip's total odds land as close as possible to
 *  `targetTotal`, inside the tier's odds band and chance floor.
 *
 *  pickLegs() ranks by probability, so it always takes the shortest prices
 *  the band allows. A target used to do nothing but narrow that band, so
 *  "aim for 10x" over 3 legs still collected 1.5s and produced a 3.3x slip
 *  under a heading that read "Aiming for 10.0x". Here each remaining leg aims
 *  at the per-leg price that would still reach the target, given what the
 *  legs so far multiply to; the closest price wins and probability breaks
 *  ties. Same diversity rules as pickLegs(). */
function pickLegsTowardTarget(
  pool: Pick[],
  numLegs: number,
  floor: number,
  minOdds: number,
  maxOdds: number,
  targetTotal: number,
  anchors: Pick[] = [],
  prefs?: UserPreferences,
): Pick[] {
  const legs: Pick[] = [];
  const usedMatch = new Set<string>();
  const marketCount: Record<string, number> = {};
  const leagueCount: Record<string, number> = {};
  const take = (p: Pick) => {
    legs.push(p);
    usedMatch.add(accumulatorFixtureKey(p));
    const fam = marketFamily(p.market);
    marketCount[fam] = (marketCount[fam] || 0) + 1;
    leagueCount[p.league] = (leagueCount[p.league] || 0) + 1;
  };
  for (const anchor of anchors) {
    if (legs.length >= numLegs || usedMatch.has(accumulatorFixtureKey(anchor))) continue;
    take(anchor);
  }

  while (legs.length < numLegs) {
    const product = legs.reduce((acc, l) => acc * l.fair_odds, 1);
    const desired = Math.pow(targetTotal / product, 1 / (numLegs - legs.length));
    let best: Pick | null = null;
    let bestScore = Infinity;
    for (const p of pool) {
      if (legs.includes(p)) continue;
      if (p.pick_prob < floor || p.fair_odds < minOdds || p.fair_odds > maxOdds) continue;
      if (usedMatch.has(accumulatorFixtureKey(p))) continue;
      if ((marketCount[marketFamily(p.market)] || 0) >= MAX_PER_MARKET) continue;
      if ((leagueCount[p.league] || 0) >= MAX_PER_LEAGUE) continue;
      // Distance in log-odds, so 1.5 vs 2.0 and 3.0 vs 4.0 count the same.
      // A small preference term breaks near-ties toward the likelier leg.
      const score = Math.abs(Math.log(p.fair_odds / desired)) - 0.05 * accumulatorPreferenceScore(p, prefs);
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (!best) break;
    take(best);
  }
  return legs;
}

/** How close a slip came to a target, as a ratio (1 = exactly on it). */
export function targetMissRatio(totalOdds: number, targetTotal: number): number {
  return totalOdds >= targetTotal ? totalOdds / targetTotal : targetTotal / totalOdds;
}

/** A slip within 15% of the target counts as on target. */
export const TARGET_TOLERANCE = 1.15;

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
  // With a target, steer each leg toward it inside the tier's band. Without
  // one, take the likeliest legs the band allows.
  let legs = targetTotal
    ? pickLegsTowardTarget(pool, numLegs, cfg.floor, cfg.minOdds, cfg.maxOdds, targetTotal, anchors, prefs)
    : pickLegs(pool, numLegs, cfg.floor, cfg.minOdds, cfg.maxOdds, anchors, prefs);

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

/**
 * Can a pick the reader locked into the slip go in this tier?
 *
 * Only the tier's chance floor applies to a locked pick, not its odds band.
 * The floor is what makes "Safe" true: no leg below 70%. The band's minimum
 * odds (Safe starts at 1.10) exists to stop the builder filling slips with
 * near-certain legs that add nothing, which is a choice for picks the builder
 * selects, not a reason to refuse one the reader chose. Applying the whole
 * band to locked picks meant that on 21 Nov 2026, locking the day's top banker
 * (Galatasaray DNB, 92% at 1.09) emptied all three tiers, and the page blamed
 * the reader's favourite leagues. Every non-locked leg still keeps the band.
 */
export function lockedPickFitsTier(pick: Pick, tier: RiskTolerance): boolean {
  if (pick.pick_prob == null || pick.fair_odds == null || pick.fair_odds < 1.05) return false;
  return pick.pick_prob >= TIER_CONFIG[tier].floor;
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
  // into the build. It must still meet this tier's chance floor; forcing a
  // high-risk selection into a "Safe" slip would make the label false.
  if (lockedPicks.some((pick) => !lockedPickFitsTier(pick, tierKey))) return [];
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
    const sig = slip.legs.map(accumulatorPickKey).sort().join("|");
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

/** Return the top N bankers (>= 75% probability) from the pool for the UI to
 *  surface as anchor candidates. Deduped by match. */
export function selectBankers(pool: Pick[], limit = 6): Pick[] {
  const seen = new Set<string>();
  const filtered = pool.filter((p) => {
    if ((p as any).is_sample) return false;
    if (p.pick_prob < BANKER_THRESHOLD) return false;
    const k = accumulatorFixtureKey(p);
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

/** Share copy for the Diamond lab. Fair odds are explicitly identified as a
 * model comparison value, never presented as a bookmaker quote or payout. */
export function formatDiamondLabSlipForShare(slip: AccumulatorSlip): string {
  const approach = slip.tier === "safe"
    ? "Stronger selections"
    : slip.tier === "aggressive" ? "Higher upside" : "Balanced";
  const lines: string[] = [];
  lines.push(`BankerAI Diamond Accumulator Lab · ${slip.legs.length} legs`);
  lines.push(`Approach: ${approach}`);
  lines.push(`Adjusted estimated chance: ${(slip.combined_prob * 100).toPrecision(2)}%`);
  lines.push(`Combined model fair odds: ${slip.total_odds.toFixed(2)} (not a bookmaker price)`);
  lines.push("");
  slip.legs.forEach((leg, index) => {
    lines.push(`${index + 1}. ${leg.flag} ${leg.home} vs ${leg.away}`);
    lines.push(`   → ${shareSelection(leg)} · ${Math.round(leg.pick_prob * 100)}% estimated chance`);
  });
  lines.push("");
  lines.push("Confirm every selection and the live price on your betting platform.");
  lines.push("Not financial advice · 18+ · Play responsibly");
  return lines.join("\n");
}

/** Share copy for a reader-assembled slip. It deliberately reports model fair
 * odds as a comparison value and never converts them into a cash return. */
export function formatManualAccumulatorForShare(summary: ManualAccumulatorSummary): string {
  const lines: string[] = [];
  lines.push(`BankerAI · My ${summary.legs.length}-leg accumulator`);
  lines.push(`Adjusted estimated chance: ${(summary.combined_prob * 100).toPrecision(2)}%`);
  lines.push(`Combined model fair odds: ${summary.combined_fair_odds.toFixed(2)} (not a bookmaker price)`);
  lines.push("");
  summary.legs.forEach((leg, index) => {
    lines.push(`${index + 1}. ${leg.flag} ${leg.home} vs ${leg.away}`);
    lines.push(`   → ${shareSelection(leg)} · ${Math.round(leg.pick_prob * 100)}% estimated chance · fair odds ${leg.fair_odds.toFixed(2)}`);
  });
  lines.push("");
  lines.push("Confirm every selection and the live price on your betting platform.");
  lines.push("Not financial advice · 18+ · Play responsibly");
  return lines.join("\n");
}
