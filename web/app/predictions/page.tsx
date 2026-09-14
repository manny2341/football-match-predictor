import type { Metadata } from "next";
import Link from "next/link";
import { serverAllFixtures } from "@/lib/serverApi";
import { fixtureSlug } from "@/lib/fixtureSlug";

/**
 * The hub that makes the fixture pages reachable.
 *
 * A sitemap gets a URL discovered; internal links are what make it worth
 * crawling again. Every fixture page links back here, and this links out to
 * all of them, so the set is a connected component rather than 500 orphans.
 */
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Football Predictions — Every Upcoming Fixture",
  description:
    "Match previews for every upcoming fixture across 35 leagues: recent form, head-to-head records and data-driven analysis, with a public track record behind it.",
  alternates: { canonical: "/predictions" },
};

export default async function PredictionsIndex() {
  const fixtures = await serverAllFixtures();
  const upcoming = fixtures
    .filter((f) => f.date && new Date(f.date) >= new Date(Date.now() - 6 * 3600_000))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const byLeague = new Map<string, typeof upcoming>();
  for (const f of upcoming) {
    const k = f.league_name ?? f.league ?? "Other";
    if (!byLeague.has(k)) byLeague.set(k, []);
    byLeague.get(k)!.push(f);
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-8">
      <header className="space-y-2">
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          Football predictions
        </h1>
        <p className="text-ink-secondary">
          {upcoming.length} upcoming fixtures across {byLeague.size} competitions.
          Form, head-to-head and analysis for each — and every pick we publish is
          graded afterwards on the{" "}
          <Link href="/track-record" className="underline underline-offset-4">track record</Link>.
        </p>
      </header>

      {upcoming.length === 0 && (
        <p className="text-ink-tertiary">
          No fixtures are currently scheduled. Check back after the next round of
          matches is announced.
        </p>
      )}

      {[...byLeague.entries()].map(([league, list]) => (
        <section key={league} className="space-y-3">
          <h2 className="font-semibold text-ink-primary flex items-center gap-2">
            <span>{list[0].flag}</span> {league}
            <span className="text-caption text-ink-tertiary font-normal">
              {list.length} fixtures
            </span>
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((f) => (
              <li key={`${f.league}-${f.home}-${f.away}-${f.date}`}>
                <Link
                  href={`/predictions/${fixtureSlug(f.home, f.away)}`}
                  className="block card px-4 py-3 hover:border-ng-green transition-colors"
                >
                  <div className="text-body-sm font-semibold text-ink-primary">
                    {f.home} vs {f.away}
                  </div>
                  <div className="text-caption text-ink-tertiary tabular-nums">
                    {f.date
                      ? new Date(f.date).toLocaleString("en-NG", {
                          day: "numeric", month: "short", hour: "2-digit",
                          minute: "2-digit", timeZone: "Africa/Lagos",
                        })
                      : "Date TBC"}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
