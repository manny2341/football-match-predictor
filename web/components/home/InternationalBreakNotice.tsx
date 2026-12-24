import Link from "next/link";
import { Globe2 } from "lucide-react";
import type { InternationalBreak } from "@/lib/internationalBreak";
import { KickoffTime } from "@/components/KickoffTime";

/**
 * "International break: here is why there are no picks, and what is on."
 *
 * Pure render, no hooks, so it works in the server-rendered homepage and
 * inside the client picks page alike. Says plainly that national-team picks
 * are held back while that model is checked; shows no chance or pick for
 * these games (lib/internationalBreak.ts explains why).
 */
export function InternationalBreakNotice({ info, className = "" }: { info: InternationalBreak; className?: string }) {
  const more = info.total - info.games.length;
  return (
    <section
      aria-labelledby="intl-break-heading"
      className={`rounded-ds-lg border border-ds-border bg-ds-raised p-4 sm:p-5 ${className}`}
    >
      <div className="flex items-start gap-3">
        <Globe2 size={20} className="mt-0.5 shrink-0 text-ds-accent" aria-hidden="true" />
        <div className="min-w-0 space-y-1.5">
          <h2 id="intl-break-heading" className="font-display text-ds-lg font-bold leading-tight text-ds-fg">
            International break
          </h2>
          <p className="text-ds-sm leading-relaxed text-ds-muted">
            League football pauses while national teams play. We don&apos;t publish picks on
            national-team games while that model is being checked, so there are few or no picks
            for now.
            {info.leagueReturns && (
              <>
                {" "}The leagues are back{" "}
                <b className="text-ds-fg">
                  {info.leagueReturns.dayLabel === "Today" || info.leagueReturns.dayLabel === "Tomorrow"
                    ? info.leagueReturns.dayLabel.toLowerCase()
                    : `on ${info.leagueReturns.dayLabel}`}
                </b>{" "}
                ({info.leagueReturns.count} match{info.leagueReturns.count === 1 ? "" : "es"}).
              </>
            )}
          </p>
        </div>
      </div>

      <h3 className="mt-4 text-ds-xs font-semibold uppercase tracking-wide text-ds-subtle">
        National-team games
      </h3>
      <ul className="mt-2 divide-y divide-ds-border overflow-hidden rounded-ds-md border border-ds-border">
        {info.games.map((g) => (
          <li key={g.slug} className="flex items-center gap-3 py-1.5 pl-3 pr-2">
            <Link href={`/predictions/${g.slug}`} className="min-w-0 flex-1 py-1">
              <span className="block truncate text-ds-sm font-semibold text-ds-fg">
                {g.home} vs {g.away}
              </span>
              <span className="block truncate text-ds-xs text-ds-muted">
                <KickoffTime value={g.t} precision={g.dateOnly ? "date" : "datetime"} show="relDayTime" /> · <span aria-hidden="true">{g.flag} </span>{g.competition}
              </span>
            </Link>
            <Link
              href={g.predictorHref}
              aria-label={`Check ${g.home} vs ${g.away} in the Match Predictor`}
              className="inline-flex min-h-11 shrink-0 items-center rounded-ds-md border border-ds-border px-3 text-ds-xs font-semibold text-ds-accent hover:bg-ds-hover"
            >
              Predictor
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-ds-xs leading-relaxed text-ds-subtle">
        {more > 0 && <>And {more} more on the <Link href="/predictions" className="text-ds-accent underline underline-offset-2">predictions page</Link>. </>}
        The Match Predictor rates these games with a note that the national-team model is still
        under review. Not published picks, and not on the record.
      </p>
    </section>
  );
}
