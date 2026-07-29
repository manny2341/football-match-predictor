"use client";

import { Gem } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Diamond-only: how the daily Top 5 has actually performed over 30 days.
 *
 * The panel deliberately never shows a win rate on its own. A hit rate is the
 * most flattering and least useful number here — confidence-ranked picks buy
 * favourites, so they win often and still lose money, which is exactly what
 * this window shows (57.1% hit, -3.8% ROI). Rate and return always appear
 * together, and the sample is stated plainly rather than implied to be settled.
 *
 * Numbers come from a precomputed artifact (`club/top5_daily.py --json`) —
 * generating them trains a model per league, far too heavy for a request.
 */
interface Side {
  picks: number;
  hits: number;
  hit_rate: number;
  roi: number;
  units: number;
  avg_price: number;
  days: number;
  acca_wins: number;
  acca_rate: number;
}
interface Report {
  from: string;
  to: string;
  top_n: number;
  window_days: number;
  matches_scored: number;
  by_confidence: Side;
  by_ev: Side;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const signed = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

export function Top5DailyPanel() {
  const [d, setD] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/data/top5-daily.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setD)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return null;
  if (!d) {
    return <div className="h-44 rounded-2xl bg-surface-hover/40 animate-pulse" />;
  }

  const rows: { label: string; s: Side; tone: "gold" | "green" }[] = [
    { label: "Ranked by confidence", s: d.by_confidence, tone: "gold" },
    { label: "Ranked by value (EV)", s: d.by_ev, tone: "green" },
  ];

  return (
    <section className="rounded-2xl border border-cyan-300/25 bg-gradient-to-b from-cyan-300/[0.06] to-transparent p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-h3 font-bold text-ink-primary">
          <Gem size={16} strokeWidth={2} aria-hidden="true" /> Top {d.top_n} daily — last {d.window_days} days
        </h2>
        <span className="text-caption text-ink-tertiary">
          {d.from} → {d.to}
        </span>
      </div>
      <p className="mt-1.5 text-body-sm text-ink-secondary leading-relaxed">
        What the {d.top_n} highest-ranked picks each day actually returned, scored against
        real closing prices. Models were trained only on matches before this window.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {rows.map(({ label, s, tone }) => (
          <div
            key={label}
            className={`rounded-xl border p-4 ${
              tone === "green"
                ? "border-ng-green/30 bg-ng-green/[0.06]"
                : "border-gold/25 bg-gold/[0.05]"
            }`}
          >
            <div className="text-caption uppercase tracking-widest font-semibold text-ink-tertiary">
              {label}
            </div>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="font-display text-2xl font-extrabold text-ink-primary">
                {pct(s.hit_rate)}
              </span>
              <span className="text-caption text-ink-tertiary">
                {s.hits}/{s.picks} won
              </span>
            </div>
            {/* Return sits directly under the rate, never separated from it —
                the rate on its own is the number that misleads. */}
            <div
              className={`mt-1 text-body-sm font-semibold ${
                s.roi >= 0 ? "text-ng-green-light" : "text-danger"
              }`}
            >
              {signed(s.roi)} ROI per bet
              <span className="ml-1.5 font-normal text-ink-tertiary">
                ({s.units >= 0 ? "+" : ""}
                {s.units.toFixed(2)} u · avg odds {s.avg_price.toFixed(2)})
              </span>
            </div>
            <div className="mt-2 text-caption text-ink-tertiary">
              All {d.top_n} landed on {s.acca_wins} of {s.days} full days ({pct(s.acca_rate)})
            </div>
          </div>
        ))}
      </div>

      <p className="mt-4 rounded-xl border border-outline-subtle bg-surface-base/50 p-3 text-caption leading-relaxed text-ink-tertiary">
        <b className="text-ink-secondary">Read this carefully.</b> Both lines are{" "}
        {d.by_confidence.picks} picks over {d.by_confidence.days} full days — far too few to
        settle anything. The ROI margin of error spans roughly ±30 points, so neither
        result is proven, and the higher win rate is currently the one losing money.
        Ranking by value takes shorter odds less often and longer prices more often.
      </p>
    </section>
  );
}
