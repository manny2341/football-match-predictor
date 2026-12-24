import Link from "next/link";
import { DAY_PAGES, type DayCounts } from "@/lib/dayPages";

/**
 * Today / Tomorrow / This weekend, each with how many matches are on,
 * linking to the day pages. Pure render, no hooks.
 *
 * 13 Nov 2026: the owner found "football predictions today" too hidden. The
 * homepage board lists only league matches the model prices, so on a day of
 * national-team football it showed one game (Leganes v Burgos) while 23 were
 * on, and nothing on the homepage linked the day pages at all.
 */
export function DayLinks({ counts, className = "" }: { counts: DayCounts | null; className?: string }) {
  return (
    <nav aria-label="Football predictions by day" className={`grid grid-cols-3 gap-2 ${className}`}>
      {DAY_PAGES.map((p) => {
        const n = counts?.[p.kind];
        // A day with nothing left to play is not a link: on 24 Dec 2026 Today
        // and Tomorrow both opened pages with no matches.
        if (n === 0) {
          return (
            <span key={p.kind} className="flex min-h-14 flex-col justify-center rounded-ds-md border border-dashed border-ds-border px-3 py-2">
              <span className="text-ds-sm font-semibold leading-tight text-ds-muted">{p.short}</span>
              <span className="whitespace-nowrap text-ds-xs leading-tight text-ds-subtle">No matches</span>
            </span>
          );
        }
        return (
          <Link
            key={p.kind}
            href={p.path}
            className="flex min-h-14 flex-col justify-center rounded-ds-md border border-ds-border bg-ds-raised px-3 py-2 transition-colors hover:border-ds-accent hover:bg-ds-hover"
          >
            <span className="text-ds-sm font-semibold leading-tight text-ds-fg">{p.short}</span>
            <span className="whitespace-nowrap text-ds-xs leading-tight text-ds-muted tabular-nums">
              {typeof n === "number" ? `${n} match${n === 1 ? "" : "es"}` : "All matches"}
              <span className="text-ds-accent" aria-hidden="true"> ›</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
