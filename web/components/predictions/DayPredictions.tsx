import { cache, Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import {
  CHANCE_BUDGET_MS, DAY_PAGES, byCompetition, byDay, dayFixtures, daysFor, type DayKind,
  type FixtureList, unknownScheduleNote,
} from "@/lib/fixtureLists";
import { FixtureChanceList } from "@/components/predictions/FixtureChanceList";
import { OG_IMAGES } from "@/lib/ogImage";
import { BankerTeaser } from "@/components/BankerTeaser";
import { serverBankerOfTheDay } from "@/lib/serverApi";

/**
 * The body of /predictions/today, /predictions/tomorrow and
 * /predictions/weekend. See lib/fixtureLists.ts for why they exist and what
 * they may show.
 */

const HEADING: Record<DayKind, string> = {
  today: "Football predictions today",
  tomorrow: "Football predictions for tomorrow",
  weekend: "Football predictions this weekend",
};

/** "Friday 13 November" or "Saturday 14 and Sunday 15 November". */
function dateLine(kind: DayKind, now: number): string {
  const days = daysFor(kind, now).map((d) => new Date(`${d}T12:00:00+01:00`));
  const part = (d: Date, o: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-GB", { ...o, timeZone: "Africa/Lagos" });
  const whole = (d: Date) =>
    `${part(d, { weekday: "long" })} ${part(d, { day: "numeric" })} ${part(d, { month: "long" })}`;
  if (days.length === 1) return whole(days[0]);
  const [a, b] = days;
  return part(a, { month: "long" }) === part(b, { month: "long" })
    ? `${part(a, { weekday: "long" })} ${part(a, { day: "numeric" })} and ${whole(b)}`
    : `${whole(a)} and ${whole(b)}`;
}

/** Shared by the metadata and the page, so one visit reads the chances once. */
const dayList = cache((kind: DayKind) => dayFixtures(kind, Date.now(), CHANCE_BUDGET_MS));

export async function dayMetadata(kind: DayKind): Promise<Metadata> {
  const now = Date.now();
  const list = await dayList(kind);
  const n = list.fixtures.length;
  const priced = list.fixtures.filter((f) => f.chances).length;
  const when = dateLine(kind, now);
  const title = `${HEADING[kind]}: ${when}`;
  const description =
    `${n} football match${n === 1 ? "" : "es"} on ${when}`
    + (priced ? `, ${priced} with the model's home, draw and away chances` : "")
    + ". Form and head-to-head on every match page, and a public track record that keeps the losses.";
  const path = DAY_PAGES.find((p) => p.kind === kind)?.path as string;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title: `${title} · BankerAI`, description, type: "website", images: OG_IMAGES },
  };
}

export async function DayPredictions({ kind }: { kind: DayKind }) {
  const now = Date.now();
  const [list, bankerDay] = await Promise.all([dayList(kind), serverBankerOfTheDay()]);
  const path = DAY_PAGES.find((p) => p.kind === kind)?.path as string;
  const hasEloOnly = list.fixtures.some((f) => f.note === "national-or-uefa");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: "Home", item: SITE_URL },
      { name: "Football predictions", item: `${SITE_URL}/predictions` },
      { name: HEADING[kind], item: `${SITE_URL}${path}` },
    ].map((c, i) => ({ "@type": "ListItem", position: i + 1, ...c })),
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <header className="space-y-3">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          {dateLine(kind, now)}
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">{HEADING[kind]}</h1>
        <p className="text-ink-secondary">
          {list.reachable
            ? `${list.fixtures.length} match${list.fixtures.length === 1 ? "" : "es"} still to kick off. `
            : ""}
          The numbers are the model&apos;s home (1), draw (X) and away (2) chances: estimates,
          not published picks. Open a match for form and head-to-head. Published picks are
          graded on the{" "}
          <Link href="/track-record" className="underline underline-offset-4">track record</Link>,
          losses included.
        </p>
        <p className="text-ds-sm font-semibold text-ds-accent md:hidden">
          Tap any match for form, head-to-head and every market ›
        </p>
        <nav aria-label="Other days" className="flex flex-wrap gap-2">
          {DAY_PAGES.map((p) => (
            <Link
              key={p.kind}
              href={p.path}
              aria-current={p.kind === kind ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-ds-md border px-3 text-body-sm transition-colors ${
                p.kind === kind
                  ? "border-ds-accent text-ink-primary font-semibold"
                  : "border-outline-strong text-ink-secondary hover:border-ng-green hover:text-ink-primary"}`}
            >
              {p.label}
            </Link>
          ))}
        </nav>
        <BankerTeaser banker={bankerDay?.banker} />
      </header>

      {!list.reachable && (
        <div role="alert" className="card p-6">
          <h2 className="font-display text-h2 font-bold text-ink-primary">Fixtures could not be loaded</h2>
          <p className="mt-2 text-body-sm text-ink-secondary">
            The schedule service did not respond. This is not a claim that no matches are on.
            Reload the page to try again.
          </p>
        </div>
      )}

      {list.reachable && !list.complete && (
        <p role="status" className="rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 p-4 text-ds-sm text-ds-warn">
          Some competition schedules could not be loaded, so this list may be incomplete.
        </p>
      )}
      {list.reachable && list.complete && unknownScheduleNote(list.unknown) && (
        <p role="status" className="text-ds-sm text-ink-tertiary">{unknownScheduleNote(list.unknown)}</p>
      )}

      {list.reachable && list.fixtures.length === 0 && (
        <div className="card p-6 space-y-2">
          <h2 className="font-display text-h2 font-bold text-ink-primary">No matches left to kick off</h2>
          <p className="text-body-sm text-ink-secondary">
            Every competition we cover has finished for {kind === "weekend" ? "the weekend" : "the day"},
            or has nothing scheduled. See{" "}
            <Link href="/predictions" className="underline underline-offset-4">all upcoming fixtures</Link>.
          </p>
        </div>
      )}

      {hasEloOnly && (
        <p className="text-ds-sm text-ink-tertiary">
          National-team and UEFA games are listed without chances: that model is still being
          checked, so we don&apos;t publish numbers on them yet.
        </p>
      )}

      {list.pending ? (
        <Suspense fallback={<DayMatches kind={kind} fixtures={list.fixtures} />}>
          <DayMatchesWithChances kind={kind} pending={list.pending} />
        </Suspense>
      ) : <DayMatches kind={kind} fixtures={list.fixtures} />}

      <nav className="text-body-sm">
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          ← All upcoming fixtures
        </Link>
      </nav>
    </div>
  );
}

async function DayMatchesWithChances({ kind, pending }: { kind: DayKind; pending: Promise<FixtureList> }) {
  return <DayMatches kind={kind} fixtures={(await pending).fixtures} />;
}

function DayMatches({ kind, fixtures }: { kind: DayKind; fixtures: FixtureList["fixtures"] }) {
  const sections = kind === "weekend"
    ? byDay(fixtures).map((d) => ({ day: d.day, groups: byCompetition(d.fixtures) }))
    : [{ day: null as string | null, groups: byCompetition(fixtures) }];
  return (
    <>
      {sections.map((s) => (
        <div key={s.day ?? "day"} className="space-y-6">
          {s.day && <h2 className="font-display text-h2 font-bold text-ink-primary">{s.day}</h2>}
          {s.groups.map((g) => {
            const Heading = s.day ? "h3" : "h2";
            return (
            <section key={g.name} className="space-y-2" aria-label={`${g.name}${s.day ? `, ${s.day}` : ""}`}>
              <Heading className="flex items-baseline justify-between gap-3">
                <span className="font-semibold text-ink-primary">
                  <span aria-hidden="true">{g.flag} </span>{g.name}
                </span>
                <Link href={`/predictions/league/${g.slug}`}
                  className="shrink-0 text-ds-xs text-ink-tertiary underline underline-offset-4 hover:text-ink-primary">
                  All {g.name}
                </Link>
              </Heading>
              <FixtureChanceList fixtures={g.fixtures} meta="time" />
            </section>
            );
          })}
        </div>
      ))}
    </>
  );
}
