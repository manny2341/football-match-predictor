import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { serverAllFixturesWithStatus, serverLeagues, type ApiFixture } from "@/lib/serverApi";
import { competitionSlug, fixturePageSlug } from "@/lib/fixtureSlug";
import { KickoffTime } from "@/components/KickoffTime";
import { OG_IMAGES } from "@/lib/ogImage";

/**
 * One page per competition: /predictions/league/premier-league.
 *
 * "Premier League predictions" and "La Liga predictions this weekend" are
 * searched far more than any single pairing, and nothing on the site answered
 * them: /predictions lists every competition behind a client-side filter and
 * paginates 40 at a time, so a crawler saw one page of one mixed list. This
 * renders the competition's upcoming fixtures on the server, each linking to
 * its match page, which is also how those pages get internal links at all.
 *
 * Same public data as the match pages: the schedule and nothing tier-gated.
 */
export const dynamic = "force-dynamic";

interface Props { params: Promise<{ competition: string }> }

interface Hub {
  name: string;
  flag?: string;
  fixtures: ApiFixture[];
  complete: boolean;
  /** A competition BankerAI covers that has nothing scheduled right now. */
  between?: boolean;
}

async function resolveHub(slug: string): Promise<Hub | null> {
  const result = await serverAllFixturesWithStatus();
  const now = Date.now();
  const fixtures = result.fixtures
    .filter((f) => f.league_name && competitionSlug(f.league_name) === slug)
    .filter((f) => {
      const t = f.date ? new Date(f.date).getTime() : NaN;
      return Number.isFinite(t) && t >= now;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!fixtures.length) {
    // An unreachable feed is not a missing competition.
    if (!result.reachable || result.failedLeagues.length) {
      return { name: "", fixtures: [], complete: false };
    }
    // A covered competition between rounds, or whose schedule feed has
    // nothing yet, is not a missing page: /predictions/league/
    // superliga-romaniei was a 404 in Search Console on 26 Nov 2026 while
    // the league was still on /leagues. Say so, and keep it out of the index
    // until fixtures return (noindex, follow).
    const leagues = await serverLeagues<{ name: string; flag?: string }[]>();
    const known = Array.isArray(leagues)
      ? leagues.find((l) => l.name && competitionSlug(l.name) === slug)
      : undefined;
    if (known) return { name: known.name, flag: known.flag, fixtures: [], complete: true, between: true };
    return null;
  }
  return {
    name: fixtures[0].league_name as string,
    flag: fixtures[0].flag,
    fixtures,
    complete: result.failedLeagues.length === 0,
  };
}

function dayLabel(date: string): string {
  return new Date(date).toLocaleDateString("en-NG", {
    weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos",
  });
}


export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { competition } = await params;
  const hub = await resolveHub(competition);
  if (!hub || !hub.name) {
    return { title: "Competition not found", robots: { index: false, follow: true } };
  }
  if (hub.between) {
    return {
      title: `${hub.name} Predictions`,
      description: `No ${hub.name} fixtures are scheduled right now. Predictions return with the next round.`,
      robots: { index: false, follow: true },
    };
  }
  const title = `${hub.name} Predictions`;
  const description =
    `${hub.name} predictions for the next ${hub.fixtures.length} fixtures: recent form, `
    + "head-to-head and, for league matches, the model's home, draw and away chances, "
    + "with a public track record that keeps the losses.";
  return {
    title,
    description,
    alternates: { canonical: `/predictions/league/${competition}` },
    openGraph: { title: `${title} · BankerAI`, description, type: "website", images: OG_IMAGES },
  };
}

export default async function CompetitionHub({ params }: Props) {
  const { competition } = await params;
  const hub = await resolveHub(competition);
  if (!hub) notFound();
  if (!hub.name) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          Fixtures temporarily unavailable
        </h1>
        <div role="alert" className="card p-6">
          <p className="text-body-sm text-ink-secondary">
            A schedule feed did not respond, so this competition&apos;s fixtures
            cannot be listed right now. This is not a statement that no matches
            are scheduled. Reload the page to try again.
          </p>
        </div>
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          ← All upcoming fixtures
        </Link>
      </div>
    );
  }

  if (hub.between) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
        <header className="space-y-2">
          <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
            <span aria-hidden="true">{hub.flag}</span> Football predictions
          </div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">{hub.name} predictions</h1>
        </header>
        <div className="card p-6 space-y-2">
          <p className="text-ink-primary font-semibold">No {hub.name} fixtures are scheduled right now.</p>
          <p className="text-body-sm text-ink-secondary">
            Predictions for this competition return when its next fixtures are published. Every
            published pick is graded afterwards on the{" "}
            <Link href="/track-record" className="underline underline-offset-4">track record</Link>,
            losses included.
          </p>
        </div>
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ds-accent font-semibold underline underline-offset-4">
          See all upcoming fixtures →
        </Link>
      </div>
    );
  }

  const byDay = new Map<string, ApiFixture[]>();
  for (const f of hub.fixtures) {
    const key = dayLabel(f.date as string);
    byDay.set(key, [...(byDay.get(key) ?? []), f]);
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <header className="space-y-2">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          <span aria-hidden="true">{hub.flag}</span> Football predictions
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          {hub.name} predictions
        </h1>
        <p className="text-ink-secondary">
          {hub.fixtures.length} upcoming fixture{hub.fixtures.length === 1 ? "" : "s"}.
          Open a match for both sides&apos; recent form, the head-to-head record
          and, for league matches, the model&apos;s chances. Published picks are graded afterwards on the{" "}
          <Link href="/track-record" className="underline underline-offset-4">track record</Link>,
          losses included.
        </p>
      </header>

      {!hub.complete && (
        <p role="status" className="rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 p-4 text-ds-sm text-ds-warn">
          Some schedules could not be loaded, so this list may be incomplete.
        </p>
      )}

      {[...byDay.entries()].map(([day, list]) => (
        <section key={day} className="space-y-3">
          <h2 className="font-semibold text-ink-primary">{day}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((f) => (
              <li key={`${f.home}-${f.away}-${f.date}`}>
                <Link
                  href={`/predictions/${fixturePageSlug(f)}`}
                  className="card flex min-h-16 flex-col justify-center px-4 py-3 hover:border-ng-green transition-colors"
                >
                  <span className="text-body-sm font-semibold text-ink-primary">
                    {f.home_display || f.home} vs {f.away_display || f.away} prediction
                  </span>
                  <span className="text-caption text-ink-tertiary tabular-nums">
                    <KickoffTime value={f.date} show="time" />
                    {f.predictable === false ? " · Preview only" : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <nav className="text-body-sm">
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          ← All competitions
        </Link>
      </nav>
    </div>
  );
}
