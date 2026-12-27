/**
 * Track-record maths — identical shape to web/lib/trackRecord.ts.
 * Kept as its own file so the two apps can evolve independently.
 */
import type { Pick } from "@/lib/api";

export interface RollingMetrics {
  hits: number;
  total: number;
  hit_rate: number;
  current_streak: { type: "W" | "L"; length: number } | null;
  best_win_streak: number;
  worst_loss_streak: number;
}

export function computeMetrics(picks: Pick[]): RollingMetrics {
  const scored = picks.filter((p) => p.correct !== null);
  const hits = scored.filter((p) => p.correct).length;
  const total = scored.length;
  const hit_rate = total ? hits / total : 0;

  const sorted = [...scored].sort((a, b) =>
    (a.date || "").localeCompare(b.date || ""),
  );
  let bestW = 0, worstL = 0, curW = 0, curL = 0;
  for (const p of sorted) {
    if (p.correct) { curW += 1; bestW = Math.max(bestW, curW); curL = 0; }
    else           { curL += 1; worstL = Math.max(worstL, curL); curW = 0; }
  }
  const last = sorted[sorted.length - 1];
  const current_streak = last
    ? { type: (last.correct ? "W" : "L") as "W" | "L", length: last.correct ? curW : curL }
    : null;

  return {
    hits,
    total,
    hit_rate,
    current_streak,
    best_win_streak: bestW,
    worst_loss_streak: worstL,
  };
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

/** Settled picks by result. Compared with true and false, not truthiness: a
 *  pick without a result is neither, and must not be listed as lost. */
export function splitByResult<T extends { correct: boolean | null }>(picks: T[]): { won: T[]; lost: T[] } {
  return {
    won: picks.filter((p) => p.correct === true),
    lost: picks.filter((p) => p.correct === false),
  };
}
