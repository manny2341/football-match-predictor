"use client";

import Link from "next/link";
import { Gem, Lock } from "lucide-react";
import type { ScoreBreakdown as Breakdown } from "@/lib/api";

const pct = (p: number) => `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
const odds = (o: number) => (o >= 100 ? Math.round(o).toString() : o.toFixed(2));

/**
 * Diamond correct-score breakdown. Every number is a cell (or sum of cells)
 * of the scoreline grid that also gives everyone the five most likely
 * scores, so this view adds detail and can never disagree with them.
 * Fair odds are the model's own price, 1 / probability, not a bookmaker's.
 */
export function ScoreBreakdown({
  breakdown, home, away,
}: { breakdown: Breakdown; home: string; away: string }) {
  const max = Math.max(...breakdown.grid.flat());
  const topExact = Math.max(...breakdown.exact_goals.map((e) => e.p));
  return (
    <section aria-labelledby="score-breakdown" className="rounded-ds-lg border border-ds-border bg-ds-raised p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="score-breakdown" className="flex items-center gap-2 text-ds-sm font-semibold text-ds-fg">
          <Gem size={16} strokeWidth={2} aria-hidden="true" className="text-ds-accent" />
          Correct-score breakdown
        </h2>
        <span className="rounded-ds-sm border border-ds-accent/40 bg-ds-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent">Diamond</span>
      </div>
      <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
        Correct scores are long shots: even the most likely one usually lands less than one time in seven.
        Fair odds are the model&apos;s price. A bookmaker paying more than that is offering value; less, it isn&apos;t.
      </p>

      {/* Ten most likely scores */}
      <h3 className="mt-4 text-ds-xs font-semibold uppercase tracking-wide text-ds-subtle">Ten most likely scores</h3>
      <ol className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {breakdown.top.map((s, i) => (
          <li key={`${s.h}-${s.a}`} className="rounded-ds-md border border-ds-border bg-ds-inset px-3 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-ds-base font-bold tabular-nums text-ds-fg">{s.h}–{s.a}</span>
              <span className="text-[10px] text-ds-subtle">#{i + 1}</span>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2 text-ds-xs tabular-nums">
              <span className="text-ds-muted">{pct(s.p)}</span>
              <span className="font-semibold text-ds-fg">{odds(s.fair_odds)}</span>
            </div>
          </li>
        ))}
      </ol>

      {/* Full grid */}
      <h3 className="mt-5 text-ds-xs font-semibold uppercase tracking-wide text-ds-subtle">Every score up to 5–5</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[300px] border-separate border-spacing-1 text-center text-ds-xs tabular-nums">
          <caption className="sr-only">
            Chance of each correct score. Rows are {home} goals, columns are {away} goals.
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-16 text-left text-[10px] font-medium leading-tight text-ds-subtle">
                <span className="block truncate">{home}</span>↓ v {away} →
              </th>
              {breakdown.grid[0].map((_, j) => (
                <th key={j} scope="col" className="font-semibold text-ds-muted">{j}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {breakdown.grid.map((row, i) => (
              <tr key={i}>
                <th scope="row" className="text-left font-semibold text-ds-muted">{i}</th>
                {row.map((p, j) => {
                  const shade = max > 0 ? p / max : 0;
                  return (
                    <td
                      key={j}
                      title={`${i}–${j}: ${pct(p)} · fair odds ${odds(1 / Math.max(p, 1e-9))}`}
                      className="rounded-ds-sm py-1.5 text-ds-fg"
                      style={{ backgroundColor: `color-mix(in srgb, var(--accent) ${Math.round(shade * 55)}%, transparent)` }}
                    >
                      {p >= 0.0005 ? pct(p) : "<0.1%"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[11px] text-ds-subtle">Any other score (a side scoring 6 or more): {pct(breakdown.other)}</p>

      {/* Exact total goals */}
      <h3 className="mt-5 text-ds-xs font-semibold uppercase tracking-wide text-ds-subtle">Exact total goals</h3>
      <ul className="mt-2 space-y-1.5">
        {breakdown.exact_goals.map((e) => (
          <li key={e.goals} className="grid grid-cols-[2.5rem_minmax(0,1fr)_3rem_3.25rem] items-center gap-2 text-ds-xs tabular-nums">
            <span className="font-semibold text-ds-fg">{e.goals}</span>
            <span className="h-2 overflow-hidden rounded-ds-full bg-ds-inset" aria-hidden="true">
              <span className="block h-full rounded-ds-full bg-ds-accent" style={{ width: `${topExact ? (e.p / topExact) * 100 : 0}%` }} />
            </span>
            <span className="text-right text-ds-muted">{pct(e.p)}</span>
            <span className="text-right font-semibold text-ds-fg">{odds(e.fair_odds)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-ds-subtle">Right-hand figure: fair odds.</p>
    </section>
  );
}

/** What Silver and Gold members see in its place: what it is, and where. */
export function ScoreBreakdownLocked() {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-ds-lg border border-dashed border-ds-border bg-ds-raised p-4">
      <div className="flex min-w-0 items-start gap-3">
        <Lock size={16} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0 text-ds-subtle" />
        <div className="min-w-0">
          <h2 className="text-ds-sm font-semibold text-ds-fg">Correct-score breakdown</h2>
          <p className="mt-0.5 text-ds-xs leading-relaxed text-ds-muted">
            Every score up to 5–5, the ten most likely with fair odds, and exact total goals. Comes with Diamond.
          </p>
        </div>
      </div>
      <Link href="/pricing" className="inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent hover:underline">See Diamond →</Link>
    </section>
  );
}
