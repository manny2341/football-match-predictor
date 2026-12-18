import type { Metadata } from "next";
import Link from "next/link";
import { serverAllFixturesWithStatus } from "@/lib/serverApi";
import { PredictionsIndexClient } from "./PredictionsIndexClient";
import { competitionSlug } from "@/lib/fixtureSlug";
import { DAY_PAGES, unknownScheduleNote } from "@/lib/fixtureLists";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Football Predictions — Every Upcoming Fixture",
  description:
    "Match previews for upcoming fixtures across 35 leagues: recent form, head-to-head records and data-driven analysis, with a public track record behind it.",
  alternates: { canonical: "/predictions" },
};

export default async function PredictionsIndex() {
  const { fixtures, reachable, failedLeagues, unknownLeagues } = await serverAllFixturesWithStatus();
  const unknownNote = reachable && failedLeagues.length === 0 ? unknownScheduleNote(unknownLeagues) : null;
  const now = Date.now();
  const upcoming = fixtures
    .filter((fixture) => {
      if (!fixture.date) return false;
      const time = new Date(fixture.date).getTime();
      return Number.isFinite(time) && time >= now;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const competitionCount = new Set(upcoming.map((fixture) => fixture.league)).size;
  // Server-rendered links to every competition hub. The list below is a
  // client-paginated filter, so without these a crawler reached 40 fixtures.
  const competitions = [...new Map(
    upcoming
      .filter((f) => f.league_name)
      .map((f) => [f.league_name as string, { name: f.league_name as string, flag: f.flag }]),
  ).values()];

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-8">
      <header className="space-y-2">
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          Football predictions
        </h1>
        <p className="text-ink-secondary">
          {reachable
            ? `${upcoming.length} upcoming fixtures across ${competitionCount} competitions.`
            : "Upcoming fixture coverage is temporarily unavailable."}{" "}
          Each available preview shows form and head-to-head context. Published
          selections are graded afterwards on the{" "}
          <Link href="/track-record" className="underline underline-offset-4">track record</Link>.
        </p>
      </header>

      {!reachable && (
        <div role="alert" className="card p-6">
          <h2 className="font-display text-h2 font-bold text-ink-primary">Fixtures could not be loaded</h2>
          <p className="mt-2 text-body-sm text-ink-secondary">
            The schedule service did not respond. This is not a claim that no
            matches are scheduled. Reload the page to try again.
          </p>
        </div>
      )}

      {unknownNote && <p role="status" className="text-ds-sm text-ink-tertiary">{unknownNote}</p>}

      {reachable && failedLeagues.length > 0 && (
        <p role="status" className="rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 p-4 text-ds-sm text-ds-warn">
          Some competition schedules could not be loaded, so this list is
          incomplete. Available competitions are shown below.
        </p>
      )}

      {reachable && upcoming.length === 0 && (
        <div className="card p-6">
          <h2 className="font-display text-h2 font-bold text-ink-primary">No upcoming fixtures reported</h2>
          <p className="mt-2 text-body-sm text-ink-secondary">
            The schedule loaded successfully but currently contains no future
            fixtures. Check again when the next round is announced.
          </p>
        </div>
      )}

      <nav aria-labelledby="day-pages-heading" className="space-y-3">
        <h2 id="day-pages-heading" className="font-semibold text-ink-primary">Predictions by day</h2>
        <ul className="flex flex-wrap gap-2">
          {DAY_PAGES.map((p) => (
            <li key={p.kind}>
              <Link href={p.path}
                className="inline-flex min-h-11 items-center rounded-ds-md border border-outline-strong px-3 text-body-sm text-ink-secondary hover:border-ng-green hover:text-ink-primary transition-colors">
                {p.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {competitions.length > 0 && (
        <nav aria-labelledby="competition-hubs-heading" className="space-y-3">
          <h2 id="competition-hubs-heading" className="font-semibold text-ink-primary">
            Predictions by competition
          </h2>
          <ul className="flex flex-wrap gap-2">
            {competitions.map((c) => (
              <li key={c.name}>
                <Link
                  href={`/predictions/league/${competitionSlug(c.name)}`}
                  className="inline-flex min-h-11 items-center gap-1 rounded-ds-md border border-outline-strong px-3 text-body-sm text-ink-secondary hover:border-ng-green hover:text-ink-primary transition-colors"
                >
                  <span aria-hidden="true">{c.flag}</span> {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {upcoming.length > 0 && <PredictionsIndexClient fixtures={upcoming} />}
    </div>
  );
}
