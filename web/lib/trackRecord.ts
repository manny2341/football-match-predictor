/**
 * Track-record maths — rolling hit rate, ROI, streaks, hash commitment.
 *
 * All client-side + deterministic. Same pick history in → same numbers out,
 * so anyone can verify by downloading our JSON and recomputing.
 *
 * The commitment hash gives the trust proof:
 *   1. We publish the SHA-256 hash of tomorrow's picks TODAY
 *   2. Tomorrow, the picks are revealed
 *   3. Anyone can rehash the revealed picks and compare
 *   4. If we changed a pick after the fact, the hash won't match
 */
import type { Pick } from "@/lib/api";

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

/**
 * SHA-256 hash of a stable, minimal representation of the picks.
 * We commit to the ordering, teams, and confidence so a tester can rehash.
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
