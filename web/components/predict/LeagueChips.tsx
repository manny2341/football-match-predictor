"use client";

import { useEffect, useRef } from "react";
import { track } from "@vercel/analytics";
import type { League } from "@/lib/api";

/**
 * Horizontal league selector.
 *
 * The dropdown still exists and still works — it is the accessible control and
 * the only sane way to reach the fortieth league. But a <select> hides the
 * catalogue behind a tap, so a visitor could not see that BankerAI covers the
 * Premier League, La Liga and Serie A without opening it. On a homepage whose
 * job is to show the product, coverage that has to be discovered is coverage
 * that is not communicated.
 *
 * Leagues with no published schedule are shown last and marked, rather than
 * hidden: "Bundesliga — no fixtures" is honest and tells the reader we cover
 * it. Silently dropping it would read as not covering it at all.
 */
export function LeagueChips({
  leagues,
  value,
  onChange,
}: {
  leagues: League[];
  value: string;
  onChange: (code: string) => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);

  // Keep the active chip in view when the league changes from elsewhere —
  // the dropdown, a deep link — so the rail never contradicts the form.
  useEffect(() => {
    const el = railRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [value]);

  if (leagues.length === 0) return null;

  // Scheduled first: a chip you can act on is worth more than one you cannot.
  const ordered = [...leagues].sort((a, b) => {
    const av = a.has_fixtures === false ? 1 : 0;
    const bv = b.has_fixtures === false ? 1 : 0;
    return av - bv;
  });

  return (
    <div className="mb-3">
      <div className="flex items-baseline justify-between mb-2">
        <span className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
          Choose a league
        </span>
        <span className="text-ds-xs text-ds-subtle tabular-nums">{leagues.length} covered</span>
      </div>

      <div
        ref={railRef}
        role="group"
        aria-label="Choose a league"
        // Scrolls inside itself so the page body never moves sideways.
        className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {ordered.map((l) => {
          const active = l.code === value;
          const unscheduled = l.has_fixtures === false;
          return (
            <button
              key={l.code}
              type="button"
              data-active={active}
              aria-pressed={active}
              onClick={() => {
                onChange(l.code);
                track("league_selected", { league: l.code, from: "chips" });
              }}
              className={[
                "motion-press shrink-0 min-h-[40px] px-3.5 rounded-full text-ds-sm whitespace-nowrap",
                "border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/40",
                active
                  ? "bg-ds-accent text-ds-accent-fg border-transparent font-semibold"
                  : unscheduled
                    ? "bg-transparent text-ds-subtle border-ds-border hover:text-ds-fg"
                    : "bg-ds-raised text-ds-fg border-ds-border-strong hover:border-ds-accent",
              ].join(" ")}
            >
              {l.name}
              {unscheduled && (
                <span className="ml-1.5 text-ds-xs opacity-70">no fixtures</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
