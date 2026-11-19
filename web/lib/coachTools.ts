/**
 * Pure helpers behind the Coach's slip, picks and rollover tools
 * (app/api/coach/route.ts). Kept free of runtime imports so the logic is
 * unit-testable with `node --test` and so the route stays a thin adapter:
 * fetch the reader's own tier-gated data, hand it here, return the result.
 *
 * Two rules from CLAUDE.md shape everything in this file:
 *   - The Coach may only offer selections the server already served this
 *     reader (the /picks ledger or the audited /picks/pool). Nothing here
 *     invents a pick, a price or a probability.
 *   - Every chance is reported as the model computed it, including the
 *     unflattering combined chance of a long slip or a rollover.
 *
 * Tool results are re-sent with every later chat turn and the route caps a
 * request at 64,000 characters, so each result is compact by design.
 */
import type { Pick } from "@/lib/api";
import type { AccumulatorInput, AccumulatorSlip, AccumulatorTiers } from "@/lib/accumulator";
import type { RiskTolerance } from "@/lib/preferences";

export type CoachDay = "today" | "tomorrow" | "weekend" | "all";

export interface CoachPick {
  match: string;
  league: string;
  kickoff: string | null;
  market: string;
  selection: string;
  chance_pct: number;
  fair_odds: number;
  bookmaker_odds: number | null;
}

export interface CoachSlip {
  risk: RiskTolerance;
  legs: CoachPick[];
  total_fair_odds: number;
  /** Correlation-adjusted: the figure a reader should trust. */
  combined_chance_pct: number;
  /** Straight product of the legs, shown so the discount is visible. */
  independent_chance_pct: number;
  /** "About 1 in N" for the combined chance. */
  one_in: number;
  banker_legs: number;
}

const ROUND1 = (x: number) => Math.round(x * 10) / 10;
const ROUND2 = (x: number) => Math.round(x * 100) / 100;

/** Odds a reader actually receives come from their bookmaker, not from us. */
export const FAIR_ODDS_NOTE =
  "Odds here are BankerAI fair odds (1 / estimated chance). A bookmaker's price will differ, usually lower.";

export function compactPick(p: Pick): CoachPick {
  return {
    match: `${p.home} vs ${p.away}`,
    league: p.league_name || p.league,
    kickoff: p.date ?? null,
    market: p.market || "1X2",
    selection: p.selection || p.pick_label,
    chance_pct: Math.round(p.pick_prob * 100),
    fair_odds: ROUND2(p.fair_odds),
    bookmaker_odds: p.book_odds ?? null,
  };
}

export function compactSlip(slip: AccumulatorSlip): CoachSlip {
  const p = Math.max(slip.combined_prob, 1e-6);
  return {
    risk: slip.tier,
    legs: slip.legs.map(compactPick),
    total_fair_odds: ROUND2(slip.total_odds),
    combined_chance_pct: ROUND1(slip.combined_prob * 100),
    independent_chance_pct: ROUND1(slip.combined_prob_naive * 100),
    one_in: Math.max(1, Math.round(1 / p)),
    banker_legs: slip.banker_legs,
  };
}

export interface PickFilter {
  day?: CoachDay;
  /** League code ("E0") or a fragment of its name ("premier"). */
  league?: string;
  /** Fragment of the market or selection ("btts", "over 2.5", "double"). */
  market?: string;
  min_chance_pct?: number;
}

/**
 * Filter the reader's served picks, strongest first. Filter first, cap last:
 * the cap must never choose which picks get considered (CLAUDE.md, the
 * recurring bug class). `onDay` is injected so tests do not depend on today.
 */
export function filterPicks(
  picks: Pick[],
  filter: PickFilter,
  onDay: (iso: string | null, day: CoachDay) => boolean,
): Pick[] {
  const league = filter.league?.trim().toLowerCase();
  const market = filter.market?.trim().toLowerCase();
  const floor = (filter.min_chance_pct ?? 0) / 100;
  return picks
    .filter((p) => Number.isFinite(p.pick_prob) && Number.isFinite(p.fair_odds))
    .filter((p) => p.status === undefined || p.status === "pending")
    .filter((p) => onDay(p.date ?? null, filter.day ?? "all"))
    .filter((p) => !league
      || p.league.toLowerCase() === league
      || (p.league_name || "").toLowerCase().includes(league))
    .filter((p) => !market
      || (p.market || "").toLowerCase().includes(market)
      || (p.selection || p.pick_label || "").toLowerCase().includes(market))
    .filter((p) => p.pick_prob >= floor)
    .sort((a, b) => b.pick_prob - a.pick_prob);
}

export interface SlipRequest {
  target_odds?: number;
  legs?: number;
  risk?: RiskTolerance;
}

export interface SlipChoice {
  found: boolean;
  /** True when the slip's total odds landed within the target band. */
  on_target: boolean | null;
  slip: CoachSlip | null;
  candidates_considered: number;
  reason?: string;
}

/** A slip counts as "about N odds" between 85% and 125% of the target. */
export const TARGET_BAND = { low: 0.85, high: 1.25 } as const;

const RISKS: RiskTolerance[] = ["safe", "balanced", "aggressive"];

/**
 * Choose the slip that best answers "give me N odds": among every slip the
 * existing builder produces across leg counts and risk tiers, the one with
 * the highest correlation-adjusted chance whose total lands in the target
 * band. If none lands, the nearest total is returned and flagged, so the
 * Coach says "closest I can do" instead of pretending.
 *
 * `build` is buildAccumulatorTiers, injected to keep this module pure.
 */
export function chooseSlip(
  pool: Pick[],
  request: SlipRequest,
  build: (pool: Pick[], input: AccumulatorInput) => AccumulatorTiers,
): SlipChoice {
  const target = request.target_odds;
  const legCounts = request.legs
    ? [request.legs]
    : target
      ? [2, 3, 4, 5, 6, 7, 8, 10]
      : [3];
  const risks = request.risk ? [request.risk] : RISKS;

  const slips: AccumulatorSlip[] = [];
  for (const num_legs of legCounts) {
    for (const risk of risks) {
      const tiers = build(pool, { num_legs, target_odds: target, risk });
      slips.push(...tiers[risk]);
    }
  }

  if (slips.length === 0) {
    return {
      found: false, on_target: null, slip: null, candidates_considered: 0,
      reason: "Not enough qualifying picks in your pool to build that slip right now.",
    };
  }

  if (!target) {
    const best = slips.reduce((a, b) => (b.combined_prob > a.combined_prob ? b : a));
    return { found: true, on_target: null, slip: compactSlip(best), candidates_considered: slips.length };
  }

  const inBand = slips.filter((s) =>
    s.total_odds >= target * TARGET_BAND.low && s.total_odds <= target * TARGET_BAND.high);
  if (inBand.length) {
    const best = inBand.reduce((a, b) => (b.combined_prob > a.combined_prob ? b : a));
    return { found: true, on_target: true, slip: compactSlip(best), candidates_considered: slips.length };
  }

  const distance = (s: AccumulatorSlip) => Math.abs(Math.log(s.total_odds / target));
  const nearest = slips.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  return {
    found: true, on_target: false, slip: compactSlip(nearest), candidates_considered: slips.length,
    reason: `No slip from your pool lands near ${target} odds; this is the closest total available.`,
  };
}

export interface RolloverMath {
  days: number;
  daily_fair_odds: number;
  daily_chance_pct: number;
  /** Chance that every day lands. One loss ends the run. */
  all_days_chance_pct: number;
  /** "About 1 in N"; null when the daily chance is zero. */
  one_in: number | null;
  /** Stake multiplier if every day lands, at the daily odds given. */
  return_multiplier: number;
  /** Chance a single day must beat for those odds to be fair value. */
  breakeven_daily_chance_pct: number;
}

/**
 * The arithmetic of a rollover: each day's stake rides on the next, so the
 * run succeeds only if every day lands. Stated plainly because the
 * compounding is the part a rollover pitch leaves out.
 */
export function rolloverMath(days: number, dailyOdds: number, dailyChance: number): RolloverMath {
  const p = Math.min(Math.max(dailyChance, 0), 1);
  const all = Math.pow(p, days);
  return {
    days,
    daily_fair_odds: ROUND2(dailyOdds),
    daily_chance_pct: ROUND1(p * 100),
    all_days_chance_pct: ROUND1(all * 100),
    one_in: all > 0 ? Math.max(1, Math.round(1 / all)) : null,
    return_multiplier: ROUND2(Math.pow(dailyOdds, days)),
    breakeven_daily_chance_pct: ROUND1(100 / dailyOdds),
  };
}

/**
 * Today's strongest single pick whose fair odds sit near the requested daily
 * odds (within 25%), used as the honest estimate of one day of a rollover.
 * Returns null when nothing in the reader's pool is close.
 */
export function bestSingleNear(picks: Pick[], dailyOdds: number): Pick | null {
  const near = picks.filter((p) =>
    Number.isFinite(p.fair_odds)
    && p.fair_odds >= dailyOdds * 0.75
    && p.fair_odds <= dailyOdds * 1.25);
  if (!near.length) return null;
  return near.reduce((a, b) => (b.pick_prob > a.pick_prob ? b : a));
}
