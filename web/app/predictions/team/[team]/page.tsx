import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SITE_URL } from "@/lib/site";
import {
  serverNationalTeamResults, serverTeamForm, type NationalTeamResults, type TeamForm,
} from "@/lib/serverApi";
import { DAY_PAGES, longDay, teamFixtures, type FixtureList, type ListedFixture } from "@/lib/fixtureLists";
import { FixtureChanceList } from "@/components/predictions/FixtureChanceList";
import { slugifyTeam } from "@/lib/fixtureSlug";

/**
 * One page per team: /predictions/team/arsenal.
 *
 * "Arsenal prediction" and "Super Eagles next match" are searched without an
 * opponent, and the match pages only answer "Arsenal vs Chelsea prediction".
 * This lists the team's upcoming fixtures across every competition we cover,
 * with the model's 1X2 chances where there are any, and its recent form.
 *
 * Addressed by the searched name (home_display / away_display), the same
 * names the match-page URLs use. Public data only; see lib/fixtureLists.ts.
 *
 * National teams play only in international windows, so between them they
 * have no upcoming fixture and this page used to 404 ("france prediction"
 * brought clicks while /predictions/team/france was a 404, 22 Nov 2026).
 * A national team now keeps its page on its recent results, each linking to
 * that match's result page, until its next fixture is scheduled.
 */
export const dynamic = "force-dynamic";

interface Props { params: Promise<{ team: string }> }

const pct = (p: number) => `${Math.round(p * 100)}%`;

function teamName(list: FixtureList, slug: string): string | null {
  const f = list.fixtures[0];
  if (!f) return null;
  return f.homeSlug === slug ? f.home : f.away;
}

async function resolveTeam(slug: string) {
  const [list, national] = await Promise.all([teamFixtures(slug), serverNationalTeamResults(slug)]);
  const name = teamName(list, slug) ?? national?.name ?? null;
  // A 404 only when every source answered: a schedule feed that failed, or a
  // results feed still loading after a restart, must not 404 a real team.
  const known = list.complete && national !== null && national.ready;
  return { list, national, name, known };
}

type NationalMatch = NationalTeamResults["matches"][number];

function shortDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

function outcome(m: NationalMatch, slug: string): "W" | "D" | "L" {
  const home = slugifyTeam(m.home_display) === slug;
  const mine = home ? m.home_goals : m.away_goals;
  const theirs = home ? m.away_goals : m.home_goals;
  return mine > theirs ? "W" : mine < theirs ? "L" : "D";
}

function RecentResults({ name, slug, matches }: { name: string; slug: string; matches: NationalMatch[] }) {
  if (!matches.length) return null;
  return (
    <section className="card p-5 space-y-3" aria-labelledby="results-heading">
      <h2 id="results-heading" className="font-semibold text-ink-primary">{name}: recent results</h2>
      <ul className="text-body-sm text-ink-secondary space-y-1">
        {matches.map((m) => {
          const r = outcome(m, slug);
          return (
            <li key={`${m.date}-${m.slug}`} className="flex items-start gap-3 border-t border-outline-subtle pt-2 first:border-t-0 first:pt-0">
              <span aria-label={r === "W" ? "Won" : r === "L" ? "Lost" : "Drew"}
                className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-caption font-bold ${
                  r === "W" ? "bg-ds-accent/20 text-ds-accent" : r === "D" ? "bg-outline-strong text-ink-secondary" : "bg-danger/15 text-danger"}`}>
                {r}
              </span>
              <span className="min-w-0 flex-1">
                <Link href={`/predictions/${m.slug}`} className="font-semibold text-ink-primary underline underline-offset-4 break-words">
                  {m.home_display} {m.home_goals}–{m.away_goals} {m.away_display}
                </Link>
                <span className="block text-caption text-ink-tertiary">{shortDate(m.date)} · {m.league_name}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The model's most likely outcome, as the match page states it: "Viking 61%", "Draw 34%". */
function leanPhrase(c: { home: number; draw: number; away: number }, home: string, away: string): string {
  const rows: [string, number][] = [[home, c.home], ["Draw", c.draw], [away, c.away]];
  const [label, p] = rows.reduce((a, b) => (b[1] > a[1] ? b : a));
  return `${label} ${pct(p)}`;
}

function opponent(f: ListedFixture, slug: string) {
  return f.homeSlug === slug ? { name: f.away, venue: "home" } : { name: f.home, venue: "away" };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { team } = await params;
  const { list, national, name, known } = await resolveTeam(team);
  if (!name) {
    return { title: known ? "Team not found" : "Team temporarily unavailable", robots: { index: false, follow: true } };
  }
  const next = list.fixtures[0];
  if (!next) {
    // A national team between international windows: no fixture, recent results.
    const last = national?.matches[0];
    const title = `${name} Prediction: Next Match and Recent Results`;
    const description =
      (last ? `${name}'s last match: ${last.home_display} ${last.home_goals}-${last.away_goals} ${last.away_display} `
        + `(${last.league_name}, ${shortDate(last.date)}). ` : "")
      + `No ${name} fixture is scheduled yet: the next one is listed here with its preview as soon as it is, `
      + `beside recent results and a public track record that keeps the losses.`;
    return {
      title,
      description,
      alternates: { canonical: `/predictions/team/${team}` },
      openGraph: { title: `${title} · BankerAI`, description, type: "website" },
    };
  }
  const opp = opponent(next, team);
  // Name the game in the title. "Next Match and Form" ranked 5-11 for team
  // searches ("aston villa prediction", "denmark prediction", ...) and drew
  // 1 click from ~350 impressions in 8-21 Nov 2026 (Search Console): the
  // result never said which match it was about. Match pages, whose titles
  // carry the fixture, date and lean, drew clicks at similar positions.
  // "vs"/"at" plus the team's name first keeps this distinct from the match
  // page's own "Home vs Away Prediction" title, so the two do not compete.
  const when = new Date(next.t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
  const leanText = next.chances ? leanPhrase(next.chances, next.home, next.away) : null;
  const title = `${name} Prediction: ${opp.venue === "home" ? "vs" : "at"} ${opp.name} (${when})`
    + (leanText ? `, ${leanText}` : "");
  const matchup = `${next.home} vs ${next.away}`;
  const description =
    // An absolute date: Google keeps a snippet for days, so "tomorrow" goes
    // stale in the results page.
    `${matchup}, ${longDay(next.t)} (${next.competition}). `
    + (next.chances
      ? `The model's chances: ${next.home} ${pct(next.chances.home)}, draw ${pct(next.chances.draw)}, ${next.away} ${pct(next.chances.away)}. `
      : "")
    + `${name}'s recent form, ${list.fixtures.length} upcoming fixture${list.fixtures.length === 1 ? "" : "s"} `
    + `and a public track record that keeps the losses.`;
  return {
    title,
    description,
    alternates: { canonical: `/predictions/team/${team}` },
    openGraph: { title: `${title} · BankerAI`, description, type: "website" },
  };
}

function FormSummary({ name, competition, form }: { name: string; competition: string; form: TeamForm | null }) {
  if (!form?.record) return null;
  const { W, D, L } = form.record;
  const badges = (form.form_string ?? "").split("").filter((r) => r === "W" || r === "D" || r === "L").slice(0, 5);
  return (
    <section className="card p-5 space-y-3" aria-labelledby="form-heading">
      <h2 id="form-heading" className="font-semibold text-ink-primary">
        {name}: recent form in the {competition}
      </h2>
      <div className="flex items-center gap-2" aria-label={`Last five: ${badges.join(" ")}`}>
        {badges.map((r, i) => (
          <span key={i} aria-hidden="true"
            className={`inline-flex items-center justify-center w-7 h-7 rounded text-caption font-bold ${
              r === "W" ? "bg-ds-accent/20 text-ds-accent" : r === "D" ? "bg-outline-strong text-ink-secondary" : "bg-danger/15 text-danger"}`}>
            {r}
          </span>
        ))}
      </div>
      <dl className="text-body-sm text-ink-secondary space-y-1">
        <div className="flex justify-between"><dt>Last 5</dt><dd className="tabular-nums">{W}W {D}D {L}L</dd></div>
        <div className="flex justify-between"><dt>Goals</dt><dd className="tabular-nums">{form.goals_for} scored · {form.goals_against} conceded</dd></div>
        {form.streak && <div className="flex justify-between"><dt>Streak</dt><dd>{form.streak}</dd></div>}
      </dl>
      {!!form.matches?.length && (
        <ul className="text-body-sm text-ink-secondary space-y-1">
          {form.matches.slice(0, 5).map((m, i) => (
            <li key={i} className="flex flex-col gap-1 border-t border-outline-subtle pt-2 sm:flex-row sm:justify-between">
              <span className="min-w-0 break-words">
                {m.date} · {m.venue === "H" ? "v" : "at"} {m.opponent}
              </span>
              <span className="tabular-nums font-semibold text-ink-primary">{m.result} {m.score}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function TeamPage({ params }: Props) {
  const { team } = await params;
  const { list, national, name, known } = await resolveTeam(team);
  if (!name && known) notFound();
  if (!name) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
        <h1 className="font-display text-h1 font-bold text-ink-primary">Fixtures temporarily unavailable</h1>
        <div role="alert" className="card p-6">
          <p className="text-body-sm text-ink-secondary">
            A schedule feed did not respond, so this team&apos;s fixtures cannot be listed right
            now. This is not a statement that it has no matches. Reload the page to try again.
          </p>
        </div>
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          ← All upcoming fixtures
        </Link>
      </div>
    );
  }

  const recent = national?.name ? national.matches : [];
  if (!list.fixtures.length) {
    return <NationalBetweenWindows team={team} name={name} matches={recent} />;
  }

  // Form comes from the competition of the next fixture that has chances
  // (a domestic league); national-team and UEFA form is not tracked here.
  const domestic = list.fixtures.find((f) => f.chances || f.note === "preview-only" || f.note === "unpriced");
  const feed = domestic ? (domestic.homeSlug === team ? domestic.homeFeed : domestic.awayFeed) : null;
  const form = domestic?.league && feed ? await serverTeamForm(domestic.league, feed) : null;
  const next = list.fixtures[0];
  const competitions = [...new Map(list.fixtures.map((f) => [f.competition, f])).values()];

  const pageUrl = `${SITE_URL}/predictions/team/${team}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: "Home", item: SITE_URL },
      { name: "Football predictions", item: `${SITE_URL}/predictions` },
      { name: `${name} predictions`, item: pageUrl },
    ].map((c, i) => ({ "@type": "ListItem", position: i + 1, ...c })),
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <header className="space-y-2">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          Football predictions
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">{name} predictions</h1>
        <p className="text-ink-secondary">
          {list.fixtures.length} upcoming fixture{list.fixtures.length === 1 ? "" : "s"}. The
          numbers are the model&apos;s home (1), draw (X) and away (2) chances: estimates, not
          published picks. Published picks are graded on the{" "}
          <Link href="/track-record" className="underline underline-offset-4">track record</Link>,
          losses included.
        </p>
      </header>

      {!list.complete && (
        <p role="status" className="rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 p-4 text-ds-sm text-ds-warn">
          Some competition schedules could not be loaded, so this list may be incomplete.
        </p>
      )}

      <section className="space-y-2" aria-labelledby="next-heading">
        <h2 id="next-heading" className="font-semibold text-ink-primary">Next match</h2>
        <FixtureChanceList fixtures={[next]} meta="day" />
        <Link href={`/predictions/${next.slug}`}
          className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent underline underline-offset-4">
          {next.home} vs {next.away}: form, head-to-head and every market →
        </Link>
      </section>

      {list.fixtures.length > 1 && (
        <section className="space-y-2" aria-labelledby="later-heading">
          <h2 id="later-heading" className="font-semibold text-ink-primary">After that</h2>
          <FixtureChanceList fixtures={list.fixtures.slice(1)} meta="day" />
        </section>
      )}

      {next.note === "national-or-uefa" && (
        <p className="text-ds-sm text-ink-tertiary">
          National-team and UEFA games are listed without chances: that model is still being
          checked, so we don&apos;t publish numbers on them yet.
        </p>
      )}

      {domestic && <FormSummary name={name} competition={domestic.competition} form={form} />}

      <RecentResults name={name} slug={team} matches={recent} />

      <nav className="flex flex-wrap gap-x-6 text-body-sm" aria-label="More predictions">
        {competitions.map((c) => (
          <Link key={c.competition} href={`/predictions/league/${c.competitionSlug}`}
            className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
            {c.competition} predictions
          </Link>
        ))}
        {DAY_PAGES.map((p) => (
          <Link key={p.kind} href={p.path}
            className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
            Predictions {p.label.toLowerCase()}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** A national team with no fixture on the schedule: its recent results, and
 *  why there is nothing to price yet. */
function NationalBetweenWindows({ team, name, matches }: { team: string; name: string; matches: NationalMatch[] }) {
  const pageUrl = `${SITE_URL}/predictions/team/${team}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: "Home", item: SITE_URL },
      { name: "Football predictions", item: `${SITE_URL}/predictions` },
      { name: `${name} predictions`, item: pageUrl },
    ].map((c, i) => ({ "@type": "ListItem", position: i + 1, ...c })),
  };
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <header className="space-y-2">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          Football predictions
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">{name} predictions</h1>
        <p className="text-ink-secondary">
          No {name} match is on the schedule yet. National teams play in international
          windows; the next fixture is listed here, with its match preview, as soon as it is
          scheduled. Until then, these are {name}&apos;s recent results.
        </p>
      </header>

      <RecentResults name={name} slug={team} matches={matches} />

      <p className="text-ds-sm text-ink-tertiary">
        National-team games are previewed without chances: that model is still being checked,
        so we don&apos;t publish numbers on them yet. Published picks on club football are graded
        on the <Link href="/track-record" className="underline underline-offset-4">track record</Link>,
        losses included.
      </p>

      <nav className="flex flex-wrap gap-x-6 text-body-sm" aria-label="More predictions">
        <Link href="/predictions"
          className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          All upcoming fixtures
        </Link>
        {DAY_PAGES.map((p) => (
          <Link key={p.kind} href={p.path}
            className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
            Predictions {p.label.toLowerCase()}
          </Link>
        ))}
      </nav>
    </div>
  );
}
