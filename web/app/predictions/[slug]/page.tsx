import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { SITE_URL } from "@/lib/site";
import {
  serverAllFixturesWithStatus, serverTeamForm, serverH2H, serverFixtureChances,
  serverPlayedFixture, serverNationalTeams, serverTeamResults,
  type ApiFixture, type UnknownCompetition, type TeamForm, type H2H, type FixtureChances, type PlayedFixture,
} from "@/lib/serverApi";
import {
  competitionSlug, fixturePageSlug, legacyFixtureSlug, parseFixtureSlug, slugifyTeam,
} from "@/lib/fixtureSlug";
import { decisionHref } from "@/lib/decision";
import { KickoffTime } from "@/components/KickoffTime";
import { buildMatchPreview } from "@/lib/matchPreview";
import { OG_IMAGES } from "@/lib/ogImage";
import { fitTitle, leanPhrases } from "@/lib/searchTitle";
import { listFixtures, type ListedFixture } from "@/lib/fixtureLists";
import { FixtureChanceList } from "@/components/predictions/FixtureChanceList";

/**
 * One page per fixture — the programmatic surface.
 *
 * The site had ~14 indexable routes competing for head terms against
 * aggregators with six figures of pages each. That is not a contest metadata
 * can win. Every upcoming fixture across 35 leagues is a long-tail query with
 * real volume ("arsenal vs chelsea prediction") and thin competition, and we
 * already hold the data to answer it honestly: both sides' recent form, the
 * head-to-head record, and a track record that shows losses.
 *
 * Rendered on demand rather than at build time. generateStaticParams returning
 * every fixture would fan out to ~1,500 API calls per deploy against a single
 * Railway container. The underlying public schedule/form reads retain their
 * one-hour server cache; the sitemap is what gets these pages discovered.
 *
 * Kept for an hour once rendered (ISR), not rebuilt per request. These pages
 * were force-dynamic: on 24 Nov 2026 they rendered 4,597 times for ~85 human
 * views, mostly PerplexityBot, Applebot, PetalBot and Bingbot, and that CPU
 * took the Vercel Hobby account over its fair-use limit (site paused 25 Nov).
 * Replaying that day's request times, a one-hour copy saves about half the
 * renders. The data under the page already refreshes hourly (FIXTURE_TTL), so
 * nothing gets staler than it was; a played-match page refreshes every 15
 * minutes because its lookup does (serverPlayedFixture).
 *
 * Public data only. Nothing tier-gated appears here — a page served to
 * crawlers must not contain what subscribers pay for.
 */
export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

interface Props { params: Promise<{ slug: string }> }

interface FixtureResolution {
  fixture: ApiFixture | null;
  invalidSlug: boolean;
  complete: boolean;
  /** Set when the slug is a fixture's pre-display-name URL. */
  movedTo?: string;
  /** Set when the match has been played: the page stays up as a result page. */
  played?: PlayedFixture;
  /** Upcoming fixtures for either side of a played match. */
  nextForTeams?: ApiFixture[];
  /** Neither upcoming nor a known result: the team page to send readers to. */
  teamPage?: string;
}

/**
 * Could this fixture sit in a competition whose feed is down? Then its absence
 * from the schedule is not proof it does not exist: uzbekistan-vs-jordan was
 * 404'd that way on 15 Dec 2026 and failed a whole Search Console validation.
 * National-team feeds only hold national teams, so a club pairing (or a
 * made-up slug) is still a definite 404 while they are down.
 */
async function mayBeInUnknownFeed(slug: string, unknown: UnknownCompetition[]): Promise<boolean> {
  if (!unknown.length) return false;
  if (unknown.some((u) => !u.international)) return true;
  const parsed = parseFixtureSlug(slug);
  if (!parsed) return false;
  const national = await serverNationalTeams();
  // Without the list, nothing can be ruled out.
  if (!national?.teams?.length) return true;
  const slugs = new Set(national.teams.map((t) => t.slug));
  return slugs.has(parsed.home) || slugs.has(parsed.away);
}

/**
 * A team page that exists for one of these sides, from the results feed.
 *
 * "Listed" above means a team with an upcoming fixture, so a league between
 * seasons has none: seven Liga MX play-off pages (club-america-vs-necaxa...)
 * were 404s in Search Console on 20-22 Dec 2026, failing the 404 validation,
 * while /predictions/team/club-america was there with its results. European
 * ties carry the feed's long names, so "fc-thun" is also tried as "thun".
 *
 * null means a lookup did not answer (or the API is still loading results
 * after a deploy), which is not the same as "no such team".
 */
async function knownTeamPage(sides: string[]): Promise<string | null | undefined> {
  let unanswered = false;
  for (const side of sides) {
    const candidates = [...new Set([side, side.replace(/^(fc|afc|cf|sc)-/, ""), side.replace(/-(fc|cf)$/, "")])];
    for (const c of candidates) {
      if (!c) continue;
      const r = await serverTeamResults(c);
      if (!r?.ready) unanswered = true;
      else if (r.name) return c;
    }
  }
  return unanswered ? null : undefined;
}

async function resolveFixture(slug: string): Promise<FixtureResolution> {
  if (!parseFixtureSlug(slug)) {
    return { fixture: null, invalidSlug: true, complete: true };
  }
  const result = await serverAllFixturesWithStatus();
  const answered = result.reachable && result.failedLeagues.length === 0;
  const feedDown = answered && await mayBeInUnknownFeed(slug, result.unknownLeagues);
  const complete = answered && !feedDown;
  const hits = result.fixtures.filter((f) => fixturePageSlug(f) === slug);
  if (!hits.length) {
    // Until 9 Nov 2026 pages were addressed by feed names
    // (/predictions/man-city-vs-fulham). Those URLs are in the sitemap
    // history and possibly in Google's index, so they move permanently.
    const legacy = result.fixtures.find((f) => legacyFixtureSlug(f) === slug);
    if (legacy && fixturePageSlug(legacy) !== slug) {
      return { fixture: legacy, invalidSlug: false, complete, movedTo: fixturePageSlug(legacy) };
    }
    // Played already? Until 16 Nov 2026 a fixture page 404'd the moment its
    // match left the upcoming schedule, which threw away whatever it had
    // earned in search: the two match pages with the most impressions were
    // both 404s by then. A played match now keeps its URL as a result page.
    const played = await serverPlayedFixture(slug);
    if (played?.found && played.match) {
      const m = played.match;
      const teams = new Set([m.home, m.away]);
      const nextForTeams = result.fixtures
        .filter((f) => teams.has(f.home) || teams.has(f.away))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .slice(0, 4);
      return { fixture: null, invalidSlug: false, complete, played: m, nextForTeams };
    }
    // Only a national-team feed is down, and it has been for weeks (ESPN has
    // refused the API since 2 Dec 2026). Throwing here made every Asian Cup
    // page a 5xx in Search Console (thailand-vs-japan, iraq-vs-australia...,
    // 20-21 Dec). Send the reader to a side's team page instead, temporarily
    // (307), so the match page returns by itself when the feed does.
    if (feedDown && played !== null) {
      const parsed = parseFixtureSlug(slug);
      const teamPage = parsed ? await knownTeamPage([parsed.home, parsed.away]) : undefined;
      if (teamPage) return { fixture: null, invalidSlug: false, complete: false, teamPage };
    }
    // A failed lookup is not "no such match": say unavailable, not 404.
    const definite = complete && played !== null;
    // Gone for good, yet one side is a team we list: a cup tie, say, whose
    // result is not in the results feed (Luton vs Cambridge, FA Cup, 15 Nov
    // 2026). The page was in the sitemap and Google kept it, then got a 404
    // (36 of those in Search Console on 26 Nov). Send the reader to that
    // team's page instead. Temporary (307), so if the result does arrive the
    // URL becomes a result page again.
    if (definite) {
      const parsed = parseFixtureSlug(slug);
      const listed = new Set(result.fixtures.flatMap((f) => [
        slugifyTeam(f.home_display || f.home), slugifyTeam(f.away_display || f.away),
      ]));
      const teamPage = parsed
        ? [parsed.home, parsed.away].find((t) => listed.has(t)) ?? await knownTeamPage([parsed.home, parsed.away])
        : undefined;
      if (teamPage) return { fixture: null, invalidSlug: false, complete, teamPage };
      if (teamPage === null) return { fixture: null, invalidSlug: false, complete: false };
    }
    return { fixture: null, invalidSlug: false, complete: definite };
  }
  // Soonest meeting wins when a pairing recurs — the page is about the next
  // scheduled meeting represented by this stable pairing URL.
  hits.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { fixture: hits[0], invalidSlug: false, complete };
}

/**
 * The other matches of this fixture's round in the same competition, with
 * their chances: every match within three days of this one, or, when the
 * round is thin, the competition's next fixtures.
 *
 * Search Console, 28 days to 16 Dec 2026: match pages drew 69k impressions
 * at position 11.8, 29k of them at 11-15, the top of page two. A match page
 * linked to its two teams and its competition and to no other match, so a
 * round's pages did nothing for each other. Now each links to its siblings.
 *
 * Supplementary: if it cannot be read the section is left out, and the page
 * says nothing about other fixtures rather than something wrong.
 */
async function roundSiblings(fx: ApiFixture, slug: string): Promise<ListedFixture[]> {
  if (!fx.league_name) return [];
  const list = await listFixtures(
    (f) => f.league_name === fx.league_name && fixturePageSlug(f) !== slug,
  );
  const t0 = fx.date ? new Date(fx.date).getTime() : NaN;
  const near = Number.isFinite(t0)
    ? list.fixtures.filter((f) => Math.abs(f.t - t0) <= 3 * 86_400_000)
    : [];
  return (near.length >= 3 ? near : list.fixtures).slice(0, 8);
}

/** The names people search for; the feed names stay on every API call. */
function names(fx: ApiFixture): { home: string; away: string } {
  return { home: fx.home_display || fx.home, away: fx.away_display || fx.away };
}

function pct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
}


function playedMetadata(m: PlayedFixture, slug: string): Metadata {
  const home = m.home_display || m.home;
  const away = m.away_display || m.away;
  const score = `${m.home_goals}–${m.away_goals}`;
  const day = shortDate(m.date);
  // Richest title that fits a results line (lib/searchTitle.ts).
  const title = fitTitle([
    `${home} vs ${away} Prediction & Result (${day}): ${score}`,
    `${home} vs ${away} Prediction & Result: ${score}`,
    `${home} vs ${away} Result (${day}): ${score}`,
    `${home} vs ${away} Result: ${score}`,
  ]);
  const picks = m.published_picks.filter((p) => p.result === "won" || p.result === "lost");
  const description = `Full time: ${home} ${score} ${away} (${m.league_name}). `
    + (picks.length
      ? `BankerAI published ${picks.length === 1 ? "a pick" : `${picks.length} picks`} on this match before kickoff, graded here. `
      : "")
    + "Next fixtures for both teams, and a public track record that keeps the losses.";
  // Search Console, 8 Dec 2026: 35 played-match pages with no published pick
  // sat in "Crawled - currently not indexed" (a score and ~75 words). They
  // stay up for readers and links, but only a page showing a BankerAI pick
  // asks to be indexed.
  const hasPick = m.published_picks.length > 0;
  return {
    title: { absolute: title },
    description,
    ...(hasPick ? {} : { robots: { index: false, follow: true } }),
    alternates: { canonical: `/predictions/${slug}` },
    openGraph: { title: `${title} · BankerAI`, description, type: "article", images: OG_IMAGES },
  };
}

function PlayedFixtureView({ m, slug, next }: { m: PlayedFixture; slug: string; next: ApiFixture[] }) {
  const home = m.home_display || m.home;
  const away = m.away_display || m.away;
  const day = new Date(`${m.date}T12:00:00Z`).toLocaleDateString("en-NG",
    { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const pageUrl = `${SITE_URL}/predictions/${slug}`;
  const hubSlug = competitionSlug(m.league_name);
  const jsonLd = [
    {
      "@context": "https://schema.org", "@type": "WebPage",
      name: `${home} vs ${away}: result`, url: pageUrl, inLanguage: "en-NG",
      description: `Full time: ${home} ${m.home_goals}–${m.away_goals} ${away}, ${m.league_name}.`,
      isPartOf: { "@type": "WebSite", name: "BankerAI", url: SITE_URL },
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { name: "Home", item: SITE_URL },
        { name: "Football predictions", item: `${SITE_URL}/predictions` },
        { name: m.league_name, item: `${SITE_URL}/predictions/league/${hubSlug}` },
        { name: `${home} vs ${away}`, item: pageUrl },
      ].map((c, i) => ({ "@type": "ListItem", position: i + 1, ...c })),
    },
  ];
  const badge: Record<string, string> = {
    won: "bg-ds-accent/15 text-ds-accent", lost: "bg-danger/15 text-danger",
    void: "bg-outline-strong text-ink-secondary", pending: "bg-outline-strong text-ink-secondary",
  };
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <header className="space-y-2">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          {m.league_name} · Full time
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          {home} {m.home_goals}–{m.away_goals} {away}
        </h1>
        <p className="text-ink-secondary">{day}. This match has been played.</p>
      </header>

      <section className="card p-5 space-y-3" aria-labelledby="published-picks">
        <h2 id="published-picks" className="font-semibold text-ink-primary">
          BankerAI&apos;s published {m.published_picks.length === 1 ? "pick" : "picks"} on this match
        </h2>
        {m.published_picks.length ? (
          <ul className="space-y-2">
            {m.published_picks.map((p, i) => (
              <li key={i} className="flex items-center justify-between gap-3 border-t border-outline-subtle pt-2 text-body-sm">
                <span className="min-w-0 text-ink-primary">
                  {p.selection}
                  {typeof p.pick_prob === "number" && (
                    <span className="text-ink-tertiary"> · {pct(p.pick_prob)} estimated before kickoff</span>
                  )}
                </span>
                <span className={`shrink-0 rounded-full px-3 py-1 text-caption font-bold uppercase ${badge[p.result]}`}>
                  {p.result}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-sm text-ink-secondary">
            BankerAI did not publish a pick on this match. Every pick it does publish is saved
            before kickoff and graded afterwards, win or lose.
          </p>
        )}
        <Link href="/track-record" className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent underline underline-offset-4">
          See the full track record →
        </Link>
      </section>

      {next.length > 0 && (
        <section className="card p-5 space-y-3" aria-labelledby="next-fixtures">
          <h2 id="next-fixtures" className="font-semibold text-ink-primary">Next for {home} and {away}</h2>
          <ul className="space-y-1">
            {next.map((f) => {
              const nn = names(f);
              return (
                <li key={`${f.league}-${f.date}-${f.home}`}>
                  <Link href={`/predictions/${fixturePageSlug(f)}`}
                    className="flex min-h-11 items-center justify-between gap-3 border-t border-outline-subtle pt-2 text-body-sm text-ink-primary hover:text-ds-accent">
                    <span className="min-w-0">{nn.home} vs {nn.away} prediction</span>
                    <span className="shrink-0 text-ink-tertiary">{shortDate(f.date)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <nav className="flex flex-wrap gap-x-6 text-body-sm">
        {[home, away].map((team) => (
          <Link key={team} href={`/predictions/team/${slugifyTeam(team)}`}
            className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
            {team} predictions
          </Link>
        ))}
        <Link href={`/predictions/league/${hubSlug}`}
          className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          More {m.league_name} predictions
        </Link>
        <Link href="/predictions/today"
          className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          Today&apos;s predictions
        </Link>
      </nav>
    </div>
  );
}


export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const resolution = await resolveFixture(slug);
  const fx = resolution.fixture;
  if (resolution.played) return playedMetadata(resolution.played, slug);
  if (!fx) {
    return {
      title: resolution.complete ? "Fixture not found" : "Fixture temporarily unavailable",
      robots: { index: false, follow: true },
    };
  }

  const n = names(fx);
  const canonical = resolution.movedTo ?? slug;
  const when = fx.date
    ? new Date(fx.date).toLocaleDateString("en-NG",
        { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" })
    : "";
  const chances = fx.league && fx.predictable !== false
    ? await serverFixtureChances(fx.league, fx.home, fx.away)
    : null;
  const lead = chances
    ? `BankerAI's model: ${n.home} ${pct(chances.p_home)}, draw ${pct(chances.p_draw)}, `
      + `${n.away} ${pct(chances.p_away)}. `
    : "";
  // The date and the model's lean in the title. Matches at positions 8-14
  // drew impressions and almost no clicks with the bare "X vs Y Prediction"
  // (Scotland v North Macedonia: 73 impressions, 0 clicks at 11.9). They must
  // also fit, or Google rewrites the title and drops both (lib/searchTitle.ts):
  // the richest version that fits wins.
  const base = `${n.home} vs ${n.away} Prediction`;
  const day = shortDate(fx.date);
  const dated = day ? `${base} (${day})` : base;
  const leans = chances
    ? leanPhrases({ home: chances.p_home, draw: chances.p_draw, away: chances.p_away }, n.home, n.away)
    : null;
  const title = fitTitle(leans
    ? [`${dated}: ${leans.long}`, `${dated}: ${leans.short}`, `${base}: ${leans.long}`, `${base}: ${leans.short}`, dated, base]
    : [dated, base]);
  // The answer first: Google showed this page's body text instead, and the
  // results above it all open on the favourite and its chance.
  const description =
    `${n.home} vs ${n.away} prediction${when ? ` for ${when}` : ""}${fx.league_name ? ` (${fx.league_name})` : ""}. `
    + `${lead}Recent form, head-to-head record and a public track record that keeps the losses.`;

  return {
    title: { absolute: title },
    description,
    alternates: { canonical: `/predictions/${canonical}` },
    openGraph: { title: `${title} · BankerAI`, description, type: "article", images: OG_IMAGES },
  };
}

function ChancesCard({ chances, home, away }: {
  chances: FixtureChances; home: string; away: string;
}) {
  const rows = [
    { label: `${home} win`, p: chances.p_home },
    { label: "Draw", p: chances.p_draw },
    { label: `${away} win`, p: chances.p_away },
  ];
  const top = Math.max(...rows.map((r) => r.p));
  return (
    <section className="card p-5 space-y-4" aria-labelledby="chances-heading">
      <div className="space-y-1">
        <h2 id="chances-heading" className="font-semibold text-ink-primary">
          BankerAI model chances
        </h2>
        <p className="text-caption text-ink-tertiary">
          Full-time result, from the same model as the Match Predictor. An
          estimate, not a published pick.
        </p>
      </div>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-body-sm">
              <span className={`min-w-0 break-words ${r.p === top ? "font-semibold text-ink-primary" : "text-ink-secondary"}`}>
                {r.label}
                {/* The bar's text runs together without it ("Athletic Bilbao
                    win43%"), and Google quoted it like that in the snippet. */}
                <span className="sr-only">: </span>
              </span>
              <span className="tabular-nums font-semibold text-ink-primary">{pct(r.p)}</span>
            </div>
            <div className="h-2 rounded-full bg-outline-subtle overflow-hidden" aria-hidden="true">
              <div
                className={`h-full rounded-full ${r.p === top ? "bg-ds-accent" : "bg-outline-strong"}`}
                style={{ width: `${Math.max(2, Math.round(r.p * 100))}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
      {chances.provisional_teams.length > 0 && (
        <p className="text-caption text-ds-warn">
          Provisional: {chances.provisional_teams.join(" and ")}{" "}
          {chances.provisional_teams.length === 1 ? "has" : "have"} no record in this
          competition yet and {chances.provisional_teams.length === 1 ? "is" : "are"} priced
          from the division below.
        </p>
      )}
    </section>
  );
}

function FormCard({ label, form }: { label: string; form: TeamForm | null }) {
  if (!form?.record) {
    return (
      <div className="card p-5">
        <h3 className="font-semibold text-ink-primary">{label}</h3>
        <p className="text-body-sm text-ink-tertiary mt-2">
          No recent matches on record in this competition yet.
        </p>
      </div>
    );
  }
  const { W, D, L } = form.record;
  const formBadges = (form.form_string ?? "")
    .split("")
    .filter((result) => result === "W" || result === "D" || result === "L")
    .slice(0, 5);
  return (
    <div className="card p-5 space-y-3">
      <h3 className="font-semibold text-ink-primary">{label}</h3>
      <div className="flex items-center gap-2">
        {formBadges.map((r, i) => (
          <span
            key={i}
            className={`inline-flex items-center justify-center w-7 h-7 rounded text-caption font-bold ${
              r === "W" ? "bg-ds-accent/20 text-ds-accent"
                : r === "D" ? "bg-outline-strong text-ink-secondary"
                : "bg-danger/15 text-danger"}`}
          >
            {r}
          </span>
        ))}
      </div>
      <dl className="text-body-sm text-ink-secondary space-y-1">
        <div className="flex justify-between"><dt>Last 5</dt><dd className="tabular-nums">{W}W {D}D {L}L</dd></div>
        <div className="flex justify-between"><dt>Goals</dt><dd className="tabular-nums">{form.goals_for} scored · {form.goals_against} conceded</dd></div>
        {form.streak && <div className="flex justify-between"><dt>Streak</dt><dd>{form.streak}</dd></div>}
      </dl>
    </div>
  );
}

export default async function FixturePage({ params }: Props) {
  const { slug } = await params;
  const resolution = await resolveFixture(slug);
  if (resolution.movedTo) permanentRedirect(`/predictions/${resolution.movedTo}`);
  if (resolution.teamPage) redirect(`/predictions/team/${resolution.teamPage}`);
  if (resolution.played) {
    return <PlayedFixtureView m={resolution.played} slug={slug} next={resolution.nextForTeams ?? []} />;
  }
  const fx = resolution.fixture;
  if (!fx && (resolution.invalidSlug || resolution.complete)) notFound();
  // A schedule feed did not answer, so whether this fixture exists is
  // unknown. Throw rather than render: a rendered "unavailable" page would be
  // kept for the whole revalidate window, while a throw keeps the last good
  // copy (or shows ../error.tsx, uncached, if there is none yet).
  if (!fx) throw new Error(`fixture feeds incomplete for ${slug}`);

  const league = fx.league || "";
  const n = names(fx);
  const [homeForm, awayForm, h2h, chances, siblings] = await Promise.all([
    serverTeamForm(league, fx.home),
    serverTeamForm(league, fx.away),
    serverH2H(league, fx.home, fx.away),
    league && fx.predictable !== false
      ? serverFixtureChances(league, fx.home, fx.away)
      : Promise.resolve(null),
    roundSiblings(fx, slug).catch(() => [] as ListedFixture[]),
  ]);
  const preview = buildMatchPreview({
    home: n.home, away: n.away, leagueName: fx.league_name, kickoff: fx.date,
    chances, homeForm, awayForm, h2h,
  });
  // Opens this exact fixture in the Predictor (the AI Picks hand-off), so a
  // reader arriving from search is one tap from the full market grid.
  const predictorHref = league
    ? decisionHref("/predict", {
        league, leagueName: fx.league_name, date: fx.date ?? undefined,
        home: fx.home, away: fx.away, source: "predictor",
      })
    : "/predict";

  // Structured data: what the page is, and where it sits. Not a SportsEvent.
  // It was one until 10 Nov 2026, when Search Console flagged 7 Events issues
  // across these pages: Google's event results want a venue (critical), an
  // image, ticket offers, performers, an end time and a description, i.e. an
  // event someone can attend. These pages are prediction analysis of a match
  // we neither host nor sell; filling those fields would mean inventing a
  // venue and tickets. A breadcrumb trail is true, and shows in results.
  const pageUrl = `${SITE_URL}/predictions/${slug}`;
  const crumbs = [
    { name: "Home", url: SITE_URL },
    { name: "Football predictions", url: `${SITE_URL}/predictions` },
    ...(fx.league_name
      ? [{ name: fx.league_name, url: `${SITE_URL}/predictions/league/${competitionSlug(fx.league_name)}` }]
      : []),
    { name: `${n.home} vs ${n.away}`, url: pageUrl },
  ];
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: `${n.home} vs ${n.away} prediction`,
      url: pageUrl,
      description: `${n.home} vs ${n.away}${fx.league_name ? ` (${fx.league_name})` : ""}: the model's home, `
        + "draw and away chances, both teams' recent form and the head-to-head record.",
      inLanguage: "en-NG",
      isPartOf: { "@type": "WebSite", name: "BankerAI", url: SITE_URL },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((c, i) => ({
        "@type": "ListItem", position: i + 1, name: c.name, item: c.url,
      })),
    },
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <header className="space-y-2">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          {fx.flag} {fx.league_name}
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          {n.home} vs {n.away} prediction
        </h1>
        <p className="text-ink-secondary">
          <KickoffTime value={fx.date} show="long" fallback="Date to be confirmed" />
        </p>
      </header>

      {chances && <ChancesCard chances={chances} home={n.home} away={n.away} />}

      {/* Written from this page's own numbers (lib/matchPreview.ts): the
          same template with the names swapped was "crawled, not indexed". */}
      <section aria-labelledby="match-preview" className="space-y-3">
        <h2 id="match-preview" className="font-display text-h2 font-bold text-ink-primary">
          {n.home} vs {n.away} preview
        </h2>
        {preview.paragraphs.map((text, idx) => (
          <p key={idx} className="text-body-sm leading-relaxed text-ink-secondary">{text}</p>
        ))}
      </section>

      <section className="grid gap-4 sm:grid-cols-2" aria-labelledby="recent-form-heading">
        <h2 id="recent-form-heading" className="sr-only">Recent form</h2>
        <FormCard label={`${n.home} — recent form`} form={homeForm} />
        <FormCard label={`${n.away} — recent form`} form={awayForm} />
      </section>

      {h2h && h2h.total > 0 && (
        <section className="card p-5 space-y-3">
          <h2 className="font-semibold text-ink-primary">Head-to-head</h2>
          <p className="text-body-sm text-ink-secondary">
            {h2h.total} recorded meetings: {n.home} {h2h.home_team_wins},
            {" "}{n.away} {h2h.away_team_wins}, {h2h.draws} drawn.
            {typeof h2h.avg_goals === "number" && ` Averaging ${h2h.avg_goals.toFixed(1)} goals.`}
            {typeof h2h.btts_pct === "number" && ` Both teams scored in ${h2h.btts_pct.toFixed(0)}%.`}
          </p>
          {!!h2h.meetings?.length && (
            <ul className="text-body-sm text-ink-secondary space-y-1">
              {h2h.meetings.slice(0, 5).map((m, i) => (
                <li key={i} className="flex flex-col gap-1 border-t border-outline-subtle pt-2 sm:flex-row sm:justify-between">
                  <span className="min-w-0 break-words">{m.date} · {m.home} v {m.away}</span>
                  <span className="tabular-nums font-semibold text-ink-primary">{m.score}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="quick-answers" className="space-y-3">
        <h2 id="quick-answers" className="font-display text-h2 font-bold text-ink-primary">Quick answers</h2>
        <dl className="space-y-4">
          {preview.faq.map((item) => (
            <div key={item.q}>
              <dt className="font-semibold text-ink-primary">{item.q}</dt>
              <dd className="mt-1 text-body-sm leading-relaxed text-ink-secondary">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="card p-6 text-center space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          {chances ? "Every market for this match" : "What does the model say?"}
        </h2>
        <p className="text-ink-secondary text-body-sm">
          {chances
            ? "Both teams to score, goals, double chance, correct score and more are in the Match Predictor."
            : "BankerAI estimates probabilities for the supported markets on a predictable fixture."}{" "}
          When a selection is published, it is recorded before kickoff and
          graded after the result.
        </p>
        {fx.predictable === false && (
          <p className="text-ds-sm text-ds-warn">
            This fixture is currently preview-only because the model cannot
            price both teams from the available data.
          </p>
        )}
        <div className="flex flex-wrap gap-3 justify-center pt-1">
          {fx.predictable !== false && (
            <Link href={predictorHref}
              className="inline-flex min-h-11 items-center bg-gradient-brand text-white font-semibold px-5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all">
              Open this match in the Predictor →
            </Link>
          )}
          <Link href="/track-record"
            className="inline-flex min-h-11 items-center border border-outline-strong text-ink-primary font-semibold px-5 rounded-lg hover:border-ng-green transition-all">
            See the track record
          </Link>
        </div>
      </section>

      {siblings.length > 0 && fx.league_name && (
        <section aria-labelledby="more-matches" className="space-y-3">
          <h2 id="more-matches" className="font-display text-h2 font-bold text-ink-primary">
            More {fx.league_name} predictions
          </h2>
          <FixtureChanceList fixtures={siblings} meta="dayTime" />
          <Link href={`/predictions/league/${competitionSlug(fx.league_name)}`}
            className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent underline underline-offset-4">
            Every {fx.league_name} fixture →
          </Link>
        </section>
      )}

      <nav className="flex flex-wrap gap-x-6 text-body-sm">
        {[n.home, n.away].map((team) => (
          <Link key={team} href={`/predictions/team/${slugifyTeam(team)}`}
            className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
            {team} predictions
          </Link>
        ))}
        <Link href="/predictions/today"
          className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          Today&apos;s predictions
        </Link>
        <Link href="/banker-of-the-day"
          className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          Banker of the Day
        </Link>
        {fx.league_name && (
          <Link href={`/predictions/league/${competitionSlug(fx.league_name)}`}
            className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
            More {fx.league_name} predictions
          </Link>
        )}
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          ← All upcoming fixtures
        </Link>
      </nav>
    </div>
  );
}
