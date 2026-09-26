import type { Metadata } from "next";
import Link from "next/link";
import { serverAllFixturesWithStatus } from "@/lib/serverApi";
import { PredictionsIndexClient } from "./PredictionsIndexClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Football Predictions — Every Upcoming Fixture",
  description:
    "Match previews for upcoming fixtures across 35 leagues: recent form, head-to-head records and data-driven analysis, with a public track record behind it.",
  alternates: { canonical: "/predictions" },
};

export default async function PredictionsIndex() {
  const { fixtures, reachable, failedLeagues } = await serverAllFixturesWithStatus();
  const now = Date.now();
  const upcoming = fixtures
    .filter((fixture) => {
      if (!fixture.date) return false;
      const time = new Date(fixture.date).getTime();
      return Number.isFinite(time) && time >= now;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const competitionCount = new Set(upcoming.map((fixture) => fixture.league)).size;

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

      {upcoming.length > 0 && <PredictionsIndexClient fixtures={upcoming} />}
    </div>
  );
}
