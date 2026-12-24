import { cache, Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { serverLeagues } from "@/lib/serverApi";
import { competitionSlug } from "@/lib/fixtureSlug";
import { byDay, CHANCE_BUDGET_MS, LAGOS, listFixtures, type ListedFixture } from "@/lib/fixtureLists";
import { FixtureChanceList } from "@/components/predictions/FixtureChanceList";
import { fitTitle, leanPhrases } from "@/lib/searchTitle";
import { SITE_URL } from "@/lib/site";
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
 *
 * 18 Dec 2026: these pages sat at position 57 on average in Search Console
 * (28 days, 17 pages, 1.9k impressions, 17 clicks) against 8 for team pages
 * and 12 for match pages. They were a bare list of links with an undated
 * title. They now carry what the day and team pages already show (each
 * match's home/draw/away chances, owner-approved for public pages on 9 Nov
 * 2026), a title naming the next round's dates, and breadcrumb and item-list
 * structured data.
 */
export const dynamic = "force-dynamic";

interface Props { params: Promise<{ competition: string }> }

interface Hub {
  name: string;
  flag?: string;
  fixtures: ListedFixture[];
  complete: boolean;
  /** A competition BankerAI covers that has nothing scheduled right now. */
  between?: boolean;
  /** The fixtures with their chances, when those were not ready in time. */
  pending?: Promise<ListedFixture[]>;
}

/** Shared by the metadata and the page, so one visit prices a league once. */
const resolveHub = cache(async (slug: string): Promise<Hub | null> => {
  const list = await listFixtures(
    (f) => !!f.league_name && competitionSlug(f.league_name) === slug,
    undefined, CHANCE_BUDGET_MS,
  );
  if (!list.fixtures.length) {
    // An unreachable feed is not a missing competition.
    if (!list.complete) return { name: "", fixtures: [], complete: false };
    // Its live feed is down (ESPN refusing the API, Dec 2026): unavailable,
    // not "between rounds", so it is neither 404'd nor noindexed as empty.
    if (list.unknown.some((u) => competitionSlug(u.name) === slug)) {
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
    name: list.fixtures[0].competition,
    flag: list.fixtures[0].flag,
    fixtures: list.fixtures,
    complete: list.complete,
    pending: list.pending?.then((l) => l.fixtures),
  };
});

/** The next round: every fixture within four days of the first kick-off. */
function nextRound(fixtures: ListedFixture[]): ListedFixture[] {
  if (!fixtures.length) return [];
  const end = fixtures[0].t + 4 * 86_400_000;
  return fixtures.filter((f) => f.t <= end);
}

function lagosParts(t: number): { day: string; month: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: LAGOS })
    .formatToParts(new Date(t));
  return {
    day: parts.find((p) => p.type === "day")?.value ?? "",
    month: parts.find((p) => p.type === "month")?.value ?? "",
  };
}

/** "19 Dec", "19–21 Dec" or "30 Dec–3 Jan", in Lagos days. */
function roundDates(round: ListedFixture[]): string {
  if (!round.length) return "";
  const a = lagosParts(round[0].t);
  const b = lagosParts(round[round.length - 1].t);
  if (a.day === b.day && a.month === b.month) return `${a.day} ${a.month}`;
  if (a.month === b.month) return `${a.day}–${b.day} ${b.month}`;
  return `${a.day} ${a.month}–${b.day} ${b.month}`;
}

/** The round's single likeliest result, as a plain estimate. */
function likeliest(round: ListedFixture[]): string | null {
  let best: { f: ListedFixture; c: NonNullable<ListedFixture["chances"]>; p: number } | null = null;
  for (const f of round) {
    const c = f.chances;
    if (!c) continue;
    const p = Math.max(c.home, c.draw, c.away);
    if (!best || p > best.p) best = { f, c, p };
  }
  if (!best) return null;
  return `${best.f.home} vs ${best.f.away}, ${leanPhrases(best.c, best.f.home, best.f.away).long}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "es"}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { competition } = await params;
  const hub = await resolveHub(competition);
  if (!hub || !hub.name) {
    return {
      title: hub ? "Fixtures temporarily unavailable" : "Competition not found",
      robots: { index: false, follow: true },
    };
  }
  if (hub.between) {
    return {
      title: `${hub.name} Predictions`,
      description: `No ${hub.name} fixtures are scheduled right now. Predictions return with the next round.`,
      robots: { index: false, follow: true },
    };
  }
  const round = nextRound(hub.fixtures);
  const dates = roundDates(round);
  // Search queries are "bundesliga predictions" and "bundesliga tips", and a
  // dated title says the page is current. Same 60-character rule as the
  // match pages (lib/searchTitle.ts), richest title that fits.
  // "Tips" only where the page shows the model's chances: European and
  // national-team rounds carry none while that model is under review.
  const priced = round.some((f) => f.chances || f.note === "loading");
  const title = fitTitle([
    priced ? `${hub.name} Predictions & Tips (${dates})` : "",
    `${hub.name} Predictions (${dates})`,
    `${hub.name} Predictions`,
  ]);
  const lead = likeliest(round);
  const description =
    `${hub.name} predictions for ${dates}: `
    + (priced
      ? `home, draw and away chances for ${plural(round.length, "match")}, worked out before kick-off.`
      : `${plural(round.length, "match")} with recent form and the head-to-head record.`)
    + (lead ? ` Likeliest result: ${lead}.` : "")
    + " Published picks are graded on the track record.";
  return {
    // Absolute: Google prints the site name beside every result already.
    title: { absolute: title },
    description,
    alternates: { canonical: `/predictions/league/${competition}` },
    openGraph: { title, description, type: "website", images: OG_IMAGES },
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

  const path = `/predictions/league/${competition}`;
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { name: "Home", item: SITE_URL },
        { name: "Football predictions", item: `${SITE_URL}/predictions` },
        { name: `${hub.name} predictions`, item: `${SITE_URL}${path}` },
      ].map((c, i) => ({ "@type": "ListItem", position: i + 1, ...c })),
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `${hub.name} predictions`,
      itemListElement: hub.fixtures.slice(0, 50).map((f, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: `${f.home} vs ${f.away} prediction`,
        url: `${SITE_URL}/predictions/${f.slug}`,
      })),
    },
  ];

  return (
    <>
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      {hub.pending ? (
        <Suspense fallback={<HubBody hub={hub} />}>
          <HubWithChances hub={hub} pending={hub.pending} />
        </Suspense>
      ) : <HubBody hub={hub} />}
    </>
  );
}

async function HubWithChances({ hub, pending }: { hub: Hub; pending: Promise<ListedFixture[]> }) {
  return <HubBody hub={{ ...hub, fixtures: await pending }} />;
}

function HubBody({ hub }: { hub: Hub }) {
  const round = nextRound(hub.fixtures);
  const lead = likeliest(round);
  const hasChances = hub.fixtures.some((f) => f.chances || f.note === "loading");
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
          {hub.fixtures.length} upcoming fixture{hub.fixtures.length === 1 ? "" : "s"}, the next
          round on {roundDates(round)}.
          {lead && <> The likeliest result in that round: {lead}.</>}
        </p>
        <p className="text-body-sm text-ink-tertiary">
          {hasChances && (
            <>
              The 1, X and 2 figures are the model&apos;s estimated chances of a home win, a draw
              and an away win, worked out before kick-off. They are estimates, not picks.{" "}
            </>
          )}
          Open a match for both sides&apos; recent form and the head-to-head record. Published
          picks are graded afterwards on the{" "}
          <Link href="/track-record" className="underline underline-offset-4">track record</Link>,
          losses included.
        </p>
      </header>

      {!hub.complete && (
        <p role="status" className="rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 p-4 text-ds-sm text-ds-warn">
          Some schedules could not be loaded, so this list may be incomplete.
        </p>
      )}

      {byDay(hub.fixtures).map(({ day, fixtures }) => (
        <section key={day} className="space-y-3">
          <h2 className="font-semibold text-ink-primary">{day}</h2>
          <FixtureChanceList fixtures={fixtures} meta="time" />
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
