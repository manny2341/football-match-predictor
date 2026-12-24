import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { BoardRow } from "@/lib/predictionBoard";
import { KickoffTime } from "@/components/KickoffTime";
import type { DayCounts } from "@/lib/dayPages";
import { DayLinks } from "@/components/home/DayLinks";

/**
 * The next matches and the model's chances, as a scannable list: what a
 * football prediction site is expected to open on.
 *
 * Pure render, no hooks: the rows (including the "Today" / "Tomorrow"
 * labels) are computed on the server, so the HTML and the hydrated page
 * always agree. Each match links to its public match page, where the form,
 * head-to-head and the Predictor hand-off are.
 *
 * The three numbers are model estimates for the full-time result, labelled
 * as such. They are not published picks and say nothing about the record;
 * the record lives on the Track Record page and is linked below the list.
 */
export function PredictionBoard({ rows, dayCounts = null }: { rows: BoardRow[]; dayCounts?: DayCounts | null }) {
  if (!rows.length) return null;

  // Day → competition → matches, in kick-off order.
  const days: { label: string; leagues: { name: string; slug: string; flag?: string; rows: BoardRow[] }[] }[] = [];
  for (const r of rows) {
    let day = days.find((d) => d.label === r.dayLabel);
    if (!day) { day = { label: r.dayLabel, leagues: [] }; days.push(day); }
    let league = day.leagues.find((l) => l.name === r.leagueName);
    if (!league) { league = { name: r.leagueName, slug: r.leagueSlug, flag: r.flag, rows: [] }; day.leagues.push(league); }
    league.rows.push(r);
  }
  const firstDay = days[0].label;
  // The nearest day page that has matches on it; all matches when none does.
  const allMatches = dayCounts?.today !== 0
    ? { href: "/predictions/today", label: "All of today's matches" }
    : dayCounts.tomorrow > 0 ? { href: "/predictions/tomorrow", label: "All of tomorrow's matches" }
    : dayCounts.weekend > 0 ? { href: "/predictions/weekend", label: "All of this weekend's matches" }
    : { href: "/predictions", label: "All upcoming matches" };
  const heading = firstDay === "Today" ? "Today's football predictions" : "Upcoming football predictions";

  return (
    <section aria-labelledby="prediction-board">
      <div className="px-1">
        <h2 id="prediction-board" className="font-display text-[22px] font-bold leading-tight tracking-[-0.01em] text-ds-fg">
          {heading}
        </h2>
        <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
          The model&apos;s chance of a home win, a draw and an away win. Tap a match for form,
          head-to-head and every market.
        </p>
      </div>

      {/* Every match on each day, not just the ones the board prices:
          national-team days showed one game here while 23 were on. */}
      <DayLinks counts={dayCounts} className="mt-3 mb-1" />

      {days.map((day) => (
        <div key={day.label} className="mt-1">
          {/* Always named unless the heading already says "Today's": with one
              day in the list it was left out, and matches two days away read
              as tonight's. */}
          {(days.length > 1 || day.label !== "Today") && (
            <h3 className="px-1 pb-1 pt-2 text-ds-sm font-bold text-ds-fg">{day.label}</h3>
          )}
          {day.leagues.map((league) => (
            <div key={league.name} className="mb-2 overflow-hidden rounded-ds-md border border-ds-border bg-ds-raised">
              <Link
                href={`/predictions/league/${league.slug}`}
                className="flex min-h-9 items-center gap-2 border-b border-ds-border bg-ds-hover pl-3 pr-2.5 text-ds-xs font-semibold text-ds-fg"
              >
                <span className="min-w-0 flex-1 truncate">
                  <span aria-hidden="true">{league.flag}</span> {league.name}
                  <span className="text-ds-accent" aria-hidden="true"> ›</span>
                </span>
                {/* Column labels in every competition's bar, so they stay in
                    view however far down the list a reader has scrolled.
                    "1 X 2" read as three unexplained numbers (owner, 9 Nov). */}
                <span className="flex shrink-0 gap-1 text-[10px] font-semibold uppercase tracking-wide text-ds-subtle" aria-hidden="true">
                  <span className="w-[42px] text-center">Home</span>
                  <span className="w-[42px] text-center">Draw</span>
                  <span className="w-[42px] text-center">Away</span>
                </span>
                {/* Matches the rows' chevron (gap 6 - 2 + 16 = 20px) so the
                    labels stay over their columns. */}
                <span className="w-3 shrink-0" aria-hidden="true" />
              </Link>
              <ul>
                {league.rows.map((r) => {
                  const top = Math.max(r.pHome, r.pDraw, r.pAway);
                  return (
                    <li key={r.slug} className="border-b border-ds-border last:border-b-0">
                      <Link
                        href={`/predictions/${r.slug}`}
                        aria-label={`${r.home} vs ${r.away}, ${r.dayLabel} ${r.time} WAT. Model chances: ${r.home} ${pct(r.pHome)}, draw ${pct(r.pDraw)}, ${r.away} ${pct(r.pAway)}.`}
                        className="flex min-h-[56px] items-center gap-1.5 px-2.5 py-2 transition-colors hover:bg-ds-hover active:bg-ds-hover"
                      >
                        {/* No zone label: the row has no room. The time is the
                            reader's own, with +1 / -1 when that is another day
                            than the Lagos day heading the group. */}
                        <KickoffTime value={r.date} show="time" zoneLabel={false} className="w-10 shrink-0 whitespace-nowrap text-[11px] tabular-nums text-ds-subtle" />
                        <span className="min-w-0 flex-1 text-ds-sm leading-snug text-ds-fg">
                          <span className="block truncate">{r.home}</span>
                          <span className="block truncate">{r.away}</span>
                        </span>
                        <span className="flex shrink-0 gap-1" aria-hidden="true">
                          <Chance p={r.pHome} top={r.pHome === top} />
                          <Chance p={r.pDraw} top={r.pDraw === top} />
                          <Chance p={r.pAway} top={r.pAway === top} />
                        </span>
                        {/* Tap cue: phones have no hover to show the row opens. */}
                        <ChevronRight size={16} aria-hidden="true" className="-ml-0.5 shrink-0 text-ds-subtle" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ))}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
          <Link href={allMatches.href} className="inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent hover:underline">
            {allMatches.label} →
          </Link>
        <Link href="/track-record" className="inline-flex min-h-11 items-center text-ds-xs text-ds-muted underline underline-offset-2">
          Estimates, not published picks. See our graded record
        </Link>
      </div>
    </section>
  );
}

function pct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

function Chance({ p, top }: { p: number; top: boolean }) {
  return (
    <span
      className={`inline-flex h-8 w-[42px] items-center justify-center rounded-ds-sm text-[13px] font-bold tabular-nums ${
        top ? "bg-ds-accent text-ds-accent-fg" : "bg-ds-inset text-ds-muted"
      }`}
    >
      {Math.round(p * 100)}<span className="text-[10px] font-semibold">%</span>
    </span>
  );
}
