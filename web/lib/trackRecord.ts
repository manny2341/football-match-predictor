/**
 * Track-record maths — rolling hit rate, ROI, streaks, hash commitment.
 *
 * All client-side + deterministic. Same pick history in → same numbers out,
 * so anyone can verify by downloading our JSON and recomputing.
 *
 * The commitment hash gives the trust proof:
 *   1. We write tomorrow's picks to the record TODAY, before kickoff
 *   2. Tomorrow, the picks are revealed
 *   3. Anyone can rehash the revealed picks and compare
 *   4. If we changed a pick after the fact, the hash won't match
 */
import type { Pick } from "@/lib/api";

/**
 * The day the first pick was published. Everything before this date is model
 * training, not a published call, and must never be described as a record.
 * Kept here so copy anywhere on the site cites one date rather than drifting.
 */
export const FIRST_PICK_DATE = "2026-07-24";
export const FIRST_PICK_LABEL = "24 July 2026";

/**
 * Size of the historical set the model is fitted on — counted from the match
 * CSVs in club/data, data/ and epl/data, deduplicated on (date, home, away).
 * This is training data, NOT predictions: the site said "100K+ predictions
 * analysed since 2024" when no pick existed before FIRST_PICK_DATE.
 * Recount before changing: scripts/count_training_matches.py
 */
export const TRAINING_MATCHES = 143_411;
export const TRAINING_SPAN = "2012–2026";

/**
 * Leagues the model supports.
 *
 * Every "N leagues" line on the site reads this — marketing copy, metadata,
 * the footer, the handbook. The count was hardcoded in 17 places across 12
 * files, so adding Finland made all 17 wrong at once and each would have had
 * to be found by hand.
 *
 * The hero stat still prefers the live count from /leagues and uses this only
 * as its initial value, so it self-corrects even if this constant lags. Prose
 * can't do that mid-sentence, hence the constant.
 *
 * Update when a league is added: `curl $API/leagues | jq length`.
 */
export const SUPPORTED_LEAGUES = 35;

export interface RollingMetrics {
  hits: number;
  total: number;
  hit_rate: number;
  roi_per_bet: number;       // avg units gained per unit staked (flat-stake)
  total_units: number;       // total P&L in units
  current_streak: { type: "W" | "L"; length: number } | null;
  best_win_streak: number;
  worst_loss_streak: number;
  avg_odds: number;
  n_by_league: Record<string, number>;
}

export function computeMetrics(picks: Pick[]): RollingMetrics {
  const scored = picks.filter((p) => p.correct !== null);
  const hits = scored.filter((p) => p.correct).length;
  const total = scored.length;
  const hit_rate = total ? hits / total : 0;

  // Assume 1-unit flat stake at the fair odds we published.
  let total_units = 0;
  let avg_odds_sum = 0;
  for (const p of scored) {
    avg_odds_sum += p.fair_odds || 0;
    if (p.correct) total_units += (p.fair_odds || 1) - 1;
    else total_units -= 1;
  }
  const roi_per_bet = total ? total_units / total : 0;
  const avg_odds = total ? avg_odds_sum / total : 0;

  // Streaks — walked chronologically
  const sorted = [...scored].sort((a, b) =>
    (a.date || "").localeCompare(b.date || ""),
  );
  let bestW = 0, worstL = 0, curW = 0, curL = 0;
  for (const p of sorted) {
    if (p.correct) {
      curW += 1; bestW = Math.max(bestW, curW); curL = 0;
    } else {
      curL += 1; worstL = Math.max(worstL, curL); curW = 0;
    }
  }
  const last = sorted[sorted.length - 1];
  const current_streak = last
    ? { type: (last.correct ? "W" : "L") as "W" | "L", length: last.correct ? curW : curL }
    : null;

  const n_by_league: Record<string, number> = {};
  for (const p of scored) {
    n_by_league[p.league] = (n_by_league[p.league] || 0) + 1;
  }

  return {
    hits, total, hit_rate, roi_per_bet, total_units,
    current_streak, best_win_streak: bestW, worst_loss_streak: worstL,
    avg_odds, n_by_league,
  };
}

export interface TimeSeriesPoint {
  date: string;            // YYYY-MM-DD
  index: number;           // 1-indexed pick number
  roi_cumulative: number;  // running P&L in units
  hit_rate_rolling: number; // 0..1, rolling over ROLL_WINDOW picks
  correct: boolean;
  odds: number;
}

const ROLL_WINDOW = 20;

/**
 * Walk the scored picks in chronological order and produce a time series
 * suitable for the /track-record charts. Two things per point:
 *   - cumulative P&L (flat-stake, unit-based)
 *   - rolling hit rate over the last ROLL_WINDOW picks
 */
export function computeSeries(picks: Pick[]): TimeSeriesPoint[] {
  const scored = picks
    .filter((p) => p.correct !== null && p.date)
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));

  const points: TimeSeriesPoint[] = [];
  let cumulative = 0;
  const window: boolean[] = [];

  scored.forEach((p, i) => {
    const won = !!p.correct;
    cumulative += won ? (p.fair_odds || 1) - 1 : -1;
    window.push(won);
    if (window.length > ROLL_WINDOW) window.shift();
    const hitRateRolling = window.length > 0
      ? window.filter(Boolean).length / window.length
      : 0;
    points.push({
      date: (p.date || "").slice(0, 10),
      index: i + 1,
      roi_cumulative: cumulative,
      hit_rate_rolling: hitRateRolling,
      correct: won,
      odds: p.fair_odds || 1,
    });
  });

  return points;
}

export function filterByWindow(picks: Pick[], days: number): Pick[] {
  const now = Date.now();
  const cutoff = now - days * 86_400_000;
  return picks.filter((p) => {
    if (!p.date) return false;
    const t = new Date(p.date).getTime();
    return t >= cutoff && t <= now;
  });
}

export interface MonthlyPoint {
  month: string;         // "2026-07"
  hits: number;
  losses: number;
  total: number;
  hit_rate: number;      // 0..1
  profit_units: number;  // net units at 1u flat stake
  roi: number;           // profit_units / total, 0..1 (can be negative)
  avg_odds: number;      // mean fair odds across the month's graded picks
  /** Month rendered for display, e.g. "July 2026". Computed here so every
   *  consumer formats it identically. */
  label: string;
}

/**
 * Group scored picks into month buckets so the page can show a bar chart
 * of monthly performance (both hit-rate and P&L). Sorted chronologically.
 */
export function computeMonthlySeries(picks: Pick[]): MonthlyPoint[] {
  const scored = picks.filter((p) => p.correct !== null && p.date);
  const buckets: Record<string, {
    hits: number; total: number; profit: number; odds_sum: number;
  }> = {};
  for (const p of scored) {
    const month = (p.date || "").slice(0, 7);  // "YYYY-MM"
    if (!month) continue;
    if (!buckets[month]) buckets[month] = { hits: 0, total: 0, profit: 0, odds_sum: 0 };
    const b = buckets[month];
    b.total += 1;
    b.odds_sum += p.fair_odds || 0;
    if (p.correct) {
      b.hits += 1;
      b.profit += (p.fair_odds || 1) - 1;
    } else {
      b.profit -= 1;
    }
  }
  return Object.entries(buckets)
    .map(([month, b]) => {
      const [y, m] = month.split("-");
      const label = new Date(Number(y), Number(m) - 1, 1)
        .toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      return {
        month,
        hits: b.hits,
        losses: b.total - b.hits,
        total: b.total,
        hit_rate: b.total ? b.hits / b.total : 0,
        profit_units: b.profit,
        roi: b.total ? b.profit / b.total : 0,
        avg_odds: b.total ? b.odds_sum / b.total : 0,
        label,
      };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Colour band for a confidence % — used on pick badges + row highlights.
 * 5-band scale so radial indicators + list rows can grade at a glance:
 *   95-100 → dark green
 *   80-94  → green
 *   65-79  → light green
 *   50-64  → yellow
 *   <50    → grey
 *
 * Labels describe the MODEL'S PROBABILITY and nothing else. The 80-94 band was
 * called "Banker" — in Nigerian betting slang that means a near-certain result,
 * which is precisely the certainty language this product must not use: an 85%
 * pick loses roughly one time in seven. Labels are now plainly comparative so
 * they cannot be read as a promise.
 */
export function confidenceBand(pickProb: number): {
  key: "long-shot" | "moderate" | "strong" | "high" | "very-high";
  label: string;
  fg: string;      // Tailwind text-* class
  bg: string;      // Tailwind bg-* class
  border: string;
  ring: string;    // hex/rgba for radial stroke
} {
  const pct = pickProb * 100;
  if (pct >= 95) return {
    key: "very-high", label: "Very high",
    fg: "text-emerald-300", bg: "bg-emerald-500/20", border: "border-emerald-400/50",
    ring: "#10b981",
  };
  if (pct >= 80) return {
    key: "high", label: "High",
    fg: "text-ng-green-light", bg: "bg-ng-green/20", border: "border-ng-green/50",
    ring: "#22c55e",
  };
  if (pct >= 65) return {
    key: "strong", label: "Strong",
    fg: "text-lime-300", bg: "bg-lime-500/15", border: "border-lime-400/40",
    ring: "#a3e635",
  };
  if (pct >= 50) return {
    key: "moderate", label: "Moderate",
    fg: "text-gold", bg: "bg-gold/15", border: "border-gold/40",
    ring: "#facc15",
  };
  return {
    key: "long-shot", label: "Long-shot",
    fg: "text-ink-secondary", bg: "bg-surface-hover", border: "border-outline-subtle",
    ring: "#94a3b8",
  };
}

/**
 * SHA-256 fingerprint of a stable, minimal representation of the picks.
 *
 * This is a CONSISTENCY check, not a time commitment. It is computed in the
 * browser from the slate the API is serving right now, so a reader can confirm
 * the page matches the model's output. Nothing stores it, and no past digest is
 * retained — so it cannot prove the slate is unchanged since yesterday, and no
 * copy anywhere should say that it can. Persisting a daily digest server-side
 * is what would make that claim true; until then the UI says what this is.
 */
export async function computeCommitmentHash(picks: Pick[]): Promise<string> {
  const rows = picks
    .filter((p) => p.home && p.away)
    .map((p) =>
      [
        p.date || "",
        p.league,
        p.home,
        p.away,
        p.pick_team,
        p.pick_prob.toFixed(4),
        (p.fair_odds || 0).toFixed(2),
      ].join("|"),
    );
  const text = rows.join("\n");
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function fmtHash(h: string): string {
  return h ? `${h.slice(0, 8)}…${h.slice(-8)}` : "";
}
