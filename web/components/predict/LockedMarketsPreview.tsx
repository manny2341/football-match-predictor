"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import type { OpenMatch } from "@/lib/api";
import { decisionHref } from "@/lib/decision";
import { HIDDEN_CHANCE, lockedMarketPreview } from "../../../shared/marketPreview";

/**
 * Shown to a free reader in place of the paid market grid.
 *
 * It used to be a lock and a list of market names ("BTTS, Over/Under
 * 0.5–5.5, European + Asian handicaps…"). A reader who does not already know
 * those terms had nothing to picture. Now each market is laid out the way the
 * grid shows it, with one plain line on what it means and the chance hidden,
 * and today's open match is one tap away with every number showing.
 */
export function LockedMarketsPreview({
  home, away, openMatch, isOpenMatch, priceLabel,
}: {
  home: string;
  away: string;
  openMatch: OpenMatch | null;
  /** True when the match on screen is today's open match. */
  isOpenMatch: boolean;
  priceLabel: string;
}) {
  const markets = lockedMarketPreview(home, away);
  return (
    <section className="card space-y-4 border-2 border-dashed border-ng-green/40 p-5 sm:p-6 animate-slide-up"
      aria-labelledby="locked-markets-title">
      <div className="space-y-1 text-center">
        <div className="flex justify-center text-ink-secondary"><Lock size={16} strokeWidth={2} aria-hidden="true" /></div>
        <h2 id="locked-markets-title" className="font-display text-h2 font-bold text-ink-primary">
          Every market for this match
        </h2>
        <p className="mx-auto max-w-md text-body-sm text-ink-secondary">
          Free shows the match result above. Silver shows a chance and fair odds for each
          selection below, on every match.
        </p>
      </div>

      {openMatch && !isOpenMatch && (
        <div className="rounded-ds-md border border-ng-green/40 bg-ds-inset p-4 text-center space-y-2">
          <p className="text-body-sm text-ink-primary">
            <b>See it with the numbers:</b> today&apos;s open match is{" "}
            <b>{openMatch.home_display} v {openMatch.away_display}</b>
            {openMatch.league_name ? <> ({openMatch.flag} {openMatch.league_name})</> : null}.
            Every market shows on it, free, and it doesn&apos;t use your daily checks.
          </p>
          <a
            href={decisionHref("/predict", {
              league: openMatch.league, leagueName: openMatch.league_name,
              date: openMatch.date ?? undefined,
              home: openMatch.home, away: openMatch.away, source: "predictor",
            })}
            className="inline-flex min-h-11 items-center rounded-lg border border-ng-green px-4 font-semibold text-ng-green hover:bg-ng-green/10"
          >
            Open {openMatch.home_display} v {openMatch.away_display}
          </a>
        </div>
      )}

      <ul className="grid gap-3 sm:grid-cols-2" aria-label="Markets included with Silver">
        {markets.map((market) => (
          <li key={market.title} className="rounded-ds-md border border-ds-border bg-ds-inset p-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-ds-muted">{market.title}</div>
            <p className="mt-1 text-ds-xs leading-relaxed text-ds-subtle">{market.explain}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {market.options.map((option) => (
                <span key={option}
                  className="inline-flex items-center gap-1.5 rounded border border-ds-border px-2 py-1 text-xs text-ink-secondary">
                  {option}
                  <span className="font-bold tabular-nums text-ds-subtle" aria-label="chance hidden">{HIDDEN_CHANCE}</span>
                </span>
              ))}
            </div>
            {market.more && <p className="mt-1.5 text-[11px] text-ds-subtle">{market.more}</p>}
          </li>
        ))}
      </ul>
      <p className="text-center text-[11px] text-ds-subtle">
        Some markets depend on the league&apos;s data, so a few matches show fewer.
      </p>

      <div className="text-center">
        <Link
          href="/subscribe/silver"
          className="inline-flex min-h-11 items-center bg-gradient-brand text-white font-semibold px-5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
        >
          Unlock all markets · {priceLabel}
        </Link>
      </div>
    </section>
  );
}
