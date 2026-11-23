/**
 * "Did our percentages hold up?" — published chance against what happened.
 *
 * Groups settled picks by the chance the model gave them and, for each
 * group, compares the average stated chance with the share that won. If the
 * percentages are honest, picks rated 70-80% win about 70-80% of the time.
 * It is also the plainest way to show a reader what a percentage means.
 *
 * Only won or lost picks count: pending (correct === null) and void picks
 * are neither, exactly as in the headline win rate. Every figure is computed
 * from the rows passed in, never stored or typed (CLAUDE.md rule 1).
 *
 * No imports, so the node unit tests can load it directly.
 */

export interface CalibrationPick {
  pick_prob: number;
  correct: boolean | null;
  status?: string;
}

export interface CalibrationBand {
  /** "70–80%" */
  label: string;
  lo: number;
  hi: number;
  /** Settled picks in the band. */
  n: number;
  hits: number;
  /** Mean of the model's stated chance across the band, 0-1. */
  predicted: number;
  /** Share that won, 0-1. */
  actual: number;
}

/** Bands below this many settled picks are flagged, not hidden. */
export const CALIBRATION_SMALL_SAMPLE = 50;

const EDGES = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0000001];

export function computeCalibration(picks: CalibrationPick[]): CalibrationBand[] {
  const settled = picks.filter((p) =>
    (p.correct === true || p.correct === false)
    && p.status !== "void"
    && typeof p.pick_prob === "number" && p.pick_prob > 0 && p.pick_prob <= 1);

  const bands: CalibrationBand[] = [];
  for (let i = 0; i < EDGES.length - 1; i++) {
    const lo = EDGES[i];
    const hi = EDGES[i + 1];
    const inBand = settled.filter((p) => p.pick_prob >= lo && p.pick_prob < hi);
    if (!inBand.length) continue;
    const hits = inBand.filter((p) => p.correct === true).length;
    const predicted = inBand.reduce((sum, p) => sum + p.pick_prob, 0) / inBand.length;
    const label = lo === 0 ? "Under 50%" : hi > 1 ? "90% and up" : `${Math.round(lo * 100)}–${Math.round(hi * 100)}%`;
    bands.push({ label, lo, hi: Math.min(hi, 1), n: inBand.length, hits, predicted, actual: hits / inBand.length });
  }
  return bands;
}
