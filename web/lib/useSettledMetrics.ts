"use client";

import { useEffect, useState } from "react";
import { api, type Pick } from "@/lib/api";
import { computeMetrics, filterByWindow } from "@/lib/trackRecord";

/**
 * Performance figures for any "at a glance" widget.
 *
 * Exists because four separate components each called
 * `api.picks({ mode: "backtest", n: 100 })` and labelled the result
 * "Last 100 picks". The backtest re-scores past fixtures; it says nothing
 * about how the published product did, and "100" was the request size rather
 * than a sample that existed. Every one of them was presenting a simulation as
 * the live record, and fixing them one at a time invites a fifth.
 *
 * Live settled picks win. The backtest is a labelled fallback, never a silent
 * one, and `sample` always travels with the numbers so a caller cannot render
 * a percentage without its denominator.
 */
export interface SettledMetrics {
  metrics: ReturnType<typeof computeMetrics>;
  /** Last 7 days, derived from the SAME rows as `metrics`. Exposed here so a
   *  caller never issues a second fetch for a windowed figure — two fetches
   *  can disagree, and the page would then show both numbers at once. */
  recent: ReturnType<typeof computeMetrics>;
  /** Settled picks the figures are computed from. 0 means "unknown", not 0%. */
  sample: number;
  /** Always true now — kept so callers that branch on it keep compiling.
   *  Backtest figures are no longer served anywhere. */
  isLive: boolean;
}

export function useSettledMetrics(n = 100): SettledMetrics | null {
  const [state, setState] = useState<SettledMetrics | null>(null);

  useEffect(() => {
    let cancelled = false;

    const finish = (picks: Pick[], isLive: boolean) => {
      if (cancelled) return;
      const metrics = computeMetrics(picks);
      const recent = computeMetrics(filterByWindow(picks, 7));
      setState({ metrics, recent, sample: metrics.total, isLive });
    };

    api.picksHistory({ n })
      .then((live) => {
        // Settled picks only. The backtest fallback is gone: it re-scores
        // historical fixtures and says nothing about how the published
        // product performed, and every component that fell back to it
        // eventually presented it as the live record. An empty state is
        // honest; a simulation wearing the live record's label is not.
        finish(live.picks.filter((p) => p.correct !== null), true);
      })
      .catch(() => { if (!cancelled) setState(null); });

    return () => { cancelled = true; };
  }, [n]);

  return state;
}

/** Percentage that refuses to render over an empty sample. "0%" for zero
 *  settled picks reads as the model going 0-for-something. */
export function pctOrDash(value: number, sample: number, signed = false): string {
  if (sample === 0) return "—";
  const v = (value * 100).toFixed(0);
  return signed && value >= 0 ? `+${v}%` : `${v}%`;
}

/** Sample label, so the denominator is never separated from the figure. */
export function sampleLabel(sample: number, isLive: boolean): string {
  if (sample === 0) return "No settled picks yet";
  const noun = `settled pick${sample === 1 ? "" : "s"}`;
  return isLive ? `Last ${sample} ${noun}` : `Backtest · ${sample} picks`;
}
