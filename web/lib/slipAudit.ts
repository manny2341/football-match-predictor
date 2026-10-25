/**
 * Slip Danger Radar — deterministic rule-based scorer.
 *
 * Runs client-side on a fully-loaded slip (no server calls, no LLM tokens)
 * and returns per-leg danger badges + a ranked "drop these" list. The AI
 * narrator layer (see /api/audit) uses this output as its factual base so
 * the model doesn't need to re-derive risk — it just explains.
 *
 * Signals:
 *   1. Confidence — how close to the 45% floor is this leg?
 *   2. Odds outlier — is this leg an outsize step above the slip median?
 *   3. Correlation cluster — >2 legs from the same league or market family
 *      quietly kill hit chance because they aren't independent.
 *   4. Value-vs-risk — high odds + low confidence = statistically weakest.
 */
import type { Pick } from "@/lib/api";

export type DangerLevel = "safe" | "watch" | "danger";

export interface LegAudit {
  index: number;
  leg: Pick;
  score: number;               // 0 (safest) → 100 (most dangerous)
  level: DangerLevel;
  reasons: string[];           // 1-3 short human-readable reasons
}

export interface SlipAudit {
  legs: LegAudit[];
  verdict: DangerLevel;        // overall — worst level in the slip
  verdict_summary: string;     // one-line summary
  correlation_penalty: number; // 0..1 — same as accumulator lib's calc
  drop_suggestions: {
    indices: number[];         // legs to drop (worst first)
    improved_prob_pct: number; // adjusted hit-chance % after dropping
    new_total_odds: number;
    new_leg_count: number;
  } | null;
}

/** Same market family bucketing as accumulator.ts. Duplicated here to
 *  keep this module self-contained (no cyclic imports). */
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

/** Median of a numeric array. */
function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function scoreLevel(score: number): DangerLevel {
  if (score >= 60) return "danger";
  if (score >= 30) return "watch";
  return "safe";
}

/** Multiplies leg probabilities and applies the same league/market
 *  correlation shave as the accumulator engine. Used to preview the
 *  impact of dropping legs. */
function adjustedProbFor(legs: Pick[]): number {
  if (legs.length === 0) return 0;
  const naive = legs.reduce((p, l) => p * l.pick_prob, 1);
  if (legs.length === 1) return naive;
  const leagueCounts = new Map<string, number>();
  const marketCounts = new Map<string, number>();
  for (const l of legs) {
    leagueCounts.set(l.league, (leagueCounts.get(l.league) || 0) + 1);
    marketCounts.set(marketFamily(l.market), (marketCounts.get(marketFamily(l.market)) || 0) + 1);
  }
  let penalty = 0;
  for (const c of leagueCounts.values()) if (c > 1) penalty += 0.05 * (c - 1);
  for (const c of marketCounts.values()) if (c > 1) penalty += 0.03 * (c - 1);
  penalty = Math.min(0.30, penalty);
  return naive * (1 - penalty);
}

function correlationPenaltyFor(legs: Pick[]): number {
  if (legs.length <= 1) return 0;
  const leagueCounts = new Map<string, number>();
  const marketCounts = new Map<string, number>();
  for (const l of legs) {
    leagueCounts.set(l.league, (leagueCounts.get(l.league) || 0) + 1);
    marketCounts.set(marketFamily(l.market), (marketCounts.get(marketFamily(l.market)) || 0) + 1);
  }
  let penalty = 0;
  for (const c of leagueCounts.values()) if (c > 1) penalty += 0.05 * (c - 1);
  for (const c of marketCounts.values()) if (c > 1) penalty += 0.03 * (c - 1);
  return Math.min(0.30, penalty);
}

/** Main entrypoint: score every leg + compute an overall verdict + suggest
 *  drops. Deterministic — same input always produces the same output. */
export function auditSlip(legs: Pick[]): SlipAudit {
  if (legs.length === 0) {
    return {
      legs: [], verdict: "safe", verdict_summary: "Empty slip",
      correlation_penalty: 0, drop_suggestions: null,
    };
  }

  const oddsMedian = median(legs.map((l) => l.fair_odds));

  // Count how many legs share each league / market family — used for the
  // correlation-cluster signal.
  const leagueCounts = new Map<string, number>();
  const marketCounts = new Map<string, number>();
  for (const l of legs) {
    leagueCounts.set(l.league, (leagueCounts.get(l.league) || 0) + 1);
    marketCounts.set(marketFamily(l.market), (marketCounts.get(marketFamily(l.market)) || 0) + 1);
  }

  const audits: LegAudit[] = legs.map((leg, index) => {
    let score = 0;
    const reasons: string[] = [];

    // 1. Confidence proximity to the 45% floor. Every 1% below 60% adds
    //    ~1.3 danger points, capped at 30.
    const confidencePct = leg.pick_prob * 100;
    if (confidencePct < 60) {
      const conf_penalty = Math.min(30, (60 - confidencePct) * 1.3);
      score += conf_penalty;
      if (confidencePct < 50) {
        reasons.push(`Lower estimated chance (${Math.round(confidencePct)}% — close to the 45% floor)`);
      } else {
        reasons.push(`Moderate estimated chance (${Math.round(confidencePct)}%)`);
      }
    }

    // 2. Odds outlier vs slip median. Legs at >2x the median are
    //    disproportionately risky. Adds up to 25 points.
    if (oddsMedian > 0 && leg.fair_odds > oddsMedian * 2) {
      const ratio = leg.fair_odds / oddsMedian;
      const odds_penalty = Math.min(25, (ratio - 2) * 20);
      score += odds_penalty;
      reasons.push(`Odds outlier: @${leg.fair_odds.toFixed(2)} is ${ratio.toFixed(1)}× the slip median`);
    }

    // 3. Correlation cluster — this leg belongs to a bucket of 3+ same-league
    //    or 3+ same-market siblings. Adds 15-25 points.
    const leagueSiblings = (leagueCounts.get(leg.league) || 0) - 1;
    if (leagueSiblings >= 2) {
      score += 15;
      reasons.push(`${leagueSiblings + 1} legs from ${leg.league_name} — correlation risk`);
    }
    const famSiblings = (marketCounts.get(marketFamily(leg.market)) || 0) - 1;
    if (famSiblings >= 2) {
      score += 15;
      reasons.push(`${famSiblings + 1} legs on the same market — correlation risk`);
    }

    // 4. Value-vs-risk combo — high odds AND low confidence = worst.
    if (leg.fair_odds > 3 && leg.pick_prob < 0.55) {
      score += 15;
      reasons.push("High odds paired with a lower estimated chance — statistically the weakest shape");
    }

    // Cap and quantise.
    score = Math.min(100, Math.round(score));

    return {
      index,
      leg,
      score,
      level: scoreLevel(score),
      reasons: reasons.slice(0, 3),
    };
  });

  const correlation_penalty = correlationPenaltyFor(legs);

  // Overall verdict = worst leg's level.
  const worst = audits.reduce((w, a) => (a.score > w.score ? a : w), audits[0]);
  const verdict = worst.level;

  const dangerCount = audits.filter((a) => a.level === "danger").length;
  const watchCount = audits.filter((a) => a.level === "watch").length;
  const verdict_summary =
    verdict === "danger"
      ? `${dangerCount} dangerous leg${dangerCount === 1 ? "" : "s"}${watchCount ? ` + ${watchCount} to watch` : ""}`
      : verdict === "watch"
        ? `${watchCount} leg${watchCount === 1 ? "" : "s"} to watch`
        : "Clean slip — no significant red flags";

  // Drop suggestions — sort audits by score desc, propose dropping the
  // worst 1 or 2 legs if it materially improves hit chance.
  let drop_suggestions: SlipAudit["drop_suggestions"] = null;
  if (legs.length >= 3 && (dangerCount > 0 || watchCount >= 2)) {
    const sorted = [...audits].sort((a, b) => b.score - a.score);
    // Try dropping the top-1 and top-2 worst legs; pick whichever gives
    // the best hit-chance uplift while keeping the slip ≥ 2 legs.
    const dropCount = Math.min(dangerCount + Math.floor(watchCount / 2), 2, legs.length - 2);
    if (dropCount > 0) {
      const toDrop = sorted.slice(0, dropCount).map((a) => a.index);
      const kept = legs.filter((_, i) => !toDrop.includes(i));
      const newProb = adjustedProbFor(kept);
      const newTotal = kept.reduce((o, l) => o * l.fair_odds, 1);
      drop_suggestions = {
        indices: toDrop,
        improved_prob_pct: Math.round(newProb * 100 * 10) / 10,
        new_total_odds: Math.round(newTotal * 100) / 100,
        new_leg_count: kept.length,
      };
    }
  }

  return { legs: audits, verdict, verdict_summary, correlation_penalty, drop_suggestions };
}

/** Presentation helper. Consumed by the audit modal. */
export function dangerColor(level: DangerLevel): { badge: string; border: string; icon: string; label: string } {
  switch (level) {
    case "safe":
      return {
        badge: "bg-ng-green/15 text-ng-green-light border-ng-green/40",
        border: "border-l-ng-green-light",
        icon: "🔒",
        label: "Safe",
      };
    case "watch":
      return {
        badge: "bg-gold/15 text-gold border-gold/40",
        border: "border-l-gold",
        icon: "⚠️",
        label: "Watch",
      };
    case "danger":
      return {
        badge: "bg-danger/15 text-danger border-danger/40",
        border: "border-l-danger",
        icon: "🚨",
        label: "Danger",
      };
  }
}
