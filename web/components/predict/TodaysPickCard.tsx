"use client";

import Link from "next/link";
import type { Pick } from "@/lib/api";
import { displayPickTerms } from "@/lib/pickLabel";
import { PickReading } from "@/components/picks/PickReading";
import { KickoffTime } from "@/components/KickoffTime";
import { matchDay, pickKickoff } from "@/lib/kickoffTime";

/** The card was always tagged "Today's pick". The slate runs days ahead, so on
 *  24 Dec 2026 that tag sat on a match played on the 26th. */
const DAY_TAG = { today: "Today's pick", tomorrow: "Tomorrow's pick", later: "Next pick" } as const;

/**
 * The compact "Today's pick" card.
 *
 * Recovered from the old landing-page hero rather than rebuilt: it was the
 * right card all along — a fixture, the market, a banded confidence meter and
 * the fair price. The bookmaker leg of the price strip appears only when there
 * is a price: an empty "BOOK — →" read as a broken component. Replacing
 * it with the full PremiumMatchCard on the homepage made the first screen a
 * wall of reasoning bullets when what it needed was a glanceable sample.
 *
 * Its two honesty guards are intact and worth keeping: no invented fixture
 * while loading, and no edge figure when there is no book price to compute one
 * against.
 */

export function TodaysPickCard({ pick }: { pick: Pick | undefined }) {
  // No invented fixture. This rendered a hardcoded Liverpool v Wolves at 83%
  // during pre-render and swapped to the real pick when the fetch landed —
  // visibly changing under the reader, and until it did, the product's
  // headline example was a match that was never predicted. A skeleton says
  // "loading"; a fabricated pick says something untrue.
  if (!pick) {
    return (
      <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-5" aria-hidden="true">
        <div className="h-3 w-24 rounded bg-ds-hover animate-pulse" />
        <div className="mt-4 h-6 w-3/4 rounded bg-ds-hover animate-pulse" />
        <div className="mt-3 h-8 w-40 rounded bg-ds-hover animate-pulse" />
        <div className="mt-5 h-2 w-full rounded bg-ds-hover animate-pulse" />
        <div className="mt-4 h-10 w-full rounded bg-ds-hover animate-pulse" />
      </div>
    );
  }
  const p = pick;
  const kickoff = pickKickoff(p);
  const display = displayPickTerms(p);
  const pct = Math.round(p.pick_prob * 100);
  // No book price, no edge. This fell back to a hardcoded "+7", which the
  // template then rendered as "++7% edge" beside a bookmaker column showing
  // an em dash — an edge figure invented for a pick with nothing to price
  // against, on the product's front page.
  const edge = p.book_odds ? ((p.pick_prob * p.book_odds - 1) * 100).toFixed(0) : null;

  // A fixture card, not a light show. Was: gradient surface + backdrop blur +
  // two blurred colour orbs + shadow-2xl, with gold, green and blue all
  // competing inside one 400px box. Now a bordered panel — the reference
  // sports products separate with hairlines, not glow.
  return (
    <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-5">
      <div>
        {/* Header — "Today's AI Pick" tag. It also said "Live" for a match
            that had not kicked off. */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1 text-ds-xs font-medium text-ds-subtle">
            <span className="w-1.5 h-1.5 rounded-ds-full bg-ds-accent" aria-hidden="true" />
            <span suppressHydrationWarning>{DAY_TAG[matchDay(kickoff) ?? "later"]}</span>
          </span>
          <KickoffTime {...kickoff} show="dayTime" className="text-ds-xs font-semibold tabular-nums text-ds-fg" />
        </div>

        {/* Match */}
        <div className="flex items-center gap-2 text-caption text-ink-tertiary mb-1">
          <span aria-hidden="true">{p.flag}</span>
          <span className="text-ink-secondary font-semibold">{p.league_name}</span>
        </div>
        <div className="font-display text-h2 font-extrabold text-ink-primary leading-tight">
          {p.home} <span className="text-ink-tertiary text-body font-normal">vs</span> {p.away}
        </div>

        {/* Prediction badge row */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {display.market && (
            <span className="text-ds-xs uppercase tracking-wide px-2 py-0.5 rounded-ds-sm bg-ds-inset border border-ds-border text-ds-subtle font-medium">
              {display.market}
            </span>
          )}
          <span className="text-ds-sm px-2 py-1 rounded-ds-md font-semibold bg-ds-accent text-ds-accent-fg">
            {display.selection}
          </span>
        </div>

        {/* Confidence bar with risk-band tick — number now has meaning at a glance */}
        <div className="mt-4 pt-4 border-t border-outline-subtle/60">
          <div className="flex items-center justify-between text-caption mb-2">
            <span className="text-ink-tertiary uppercase tracking-widest font-semibold">Estimated chance</span>
            <span className="flex items-center gap-2">
              <span className="font-display font-bold text-ds-base tabular-nums text-ds-fg">
                {pct}%
              </span>
              <span className="text-ds-xs font-medium uppercase tracking-wide px-1 py-0.5 rounded-ds-sm border border-ds-border text-ds-subtle">
                {pct >= 80 ? "High" : pct >= 65 ? "Strong" : "Moderate"}
              </span>
            </span>
          </div>
          <div className="relative h-1.5 w-full rounded-ds-full bg-ds-inset overflow-hidden">
            <div
              className="h-full rounded-ds-full bg-ds-accent"
              style={{ width: `${pct}%` }}
            />
            {/* Risk-band ticks */}
            <div className="absolute top-0 left-[50%] h-full w-px bg-outline-strong/60" aria-hidden="true" />
            <div className="absolute top-0 left-[65%] h-full w-px bg-outline-strong/60" aria-hidden="true" />
            <div className="absolute top-0 left-[80%] h-full w-px bg-ds-border-strong" aria-hidden="true" />
          </div>
          {/* Each label sits under its own tick. Spread evenly, "80%" landed
              at the far right, so a 90% bar looked as if it stopped short of it. */}
          <div className="relative mt-1 h-4 text-[11px] leading-4 text-ink-tertiary tabular-nums" aria-hidden="true">
            <span className="absolute left-0">0</span>
            {[50, 65, 80].map((tick) => (
              <span key={tick} className="absolute -translate-x-1/2" style={{ left: `${tick}%` }}>{tick}%</span>
            ))}
          </div>
        </div>

        {/* Value narrative strip — reads as a story: fair → book → edge */}
        <div className="mt-4 flex items-center gap-2 flex-wrap rounded-2xl border border-outline-subtle bg-surface-base/50 p-3">
          <span className="text-[10px] uppercase tracking-widest font-bold text-ink-tertiary">Fair</span>
          <span className="font-display font-bold text-ds-base tabular-nums text-ds-fg">
            {p.fair_odds.toFixed(2)}
          </span>
          {p.book_odds ? (
            <>
              <span className="text-ink-tertiary text-caption" aria-hidden="true">→</span>
              <span className="text-[10px] uppercase tracking-widest font-bold text-ink-tertiary">Book</span>
              <span className="font-display font-extrabold text-body tabular-nums text-ink-primary">
                {p.book_odds.toFixed(2)}
              </span>
            </>
          ) : (
            <span className="text-caption text-ink-tertiary">· compare with your bookmaker&apos;s price</span>
          )}
          {edge !== null && (
            <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-ds-sm border border-ds-border text-ds-win text-body-sm font-black tabular-nums">
              {Number(edge) >= 0 ? "+" : ""}{edge}% edge
            </span>
          )}
        </div>

        <PickReading probability={p.pick_prob} fairOdds={p.fair_odds} className="mt-3" />

        {/* Bottom CTA */}
        <Link
          href="/picks"
          className="mt-4 flex min-h-11 items-center justify-center bg-surface-hover border border-outline-subtle hover:border-ng-green/40 text-ink-primary text-caption font-semibold rounded-xl transition-all"
        >
          View analysis →
        </Link>
      </div>
    </div>
  );
}
