import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { SITE_URL } from "@/lib/site";
import {
  serverAllFixturesWithStatus, serverTeamForm, serverH2H, serverFixtureChances,
  type ApiFixture, type TeamForm, type H2H, type FixtureChances,
} from "@/lib/serverApi";
import {
  competitionSlug, fixturePageSlug, legacyFixtureSlug, parseFixtureSlug, slugifyTeam,
} from "@/lib/fixtureSlug";
import { decisionHref } from "@/lib/decision";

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
 * Public data only. Nothing tier-gated appears here — a page served to
 * crawlers must not contain what subscribers pay for.
 */
export const dynamic = "force-dynamic";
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
}

async function resolveFixture(slug: string): Promise<FixtureResolution> {
  if (!parseFixtureSlug(slug)) {
    return { fixture: null, invalidSlug: true, complete: true };
  }
  const result = await serverAllFixturesWithStatus();
  const complete = result.reachable && result.failedLeagues.length === 0;
  const hits = result.fixtures.filter((f) => fixturePageSlug(f) === slug);
  if (!hits.length) {
    // Until 9 Nov 2026 pages were addressed by feed names
    // (/predictions/man-city-vs-fulham). Those URLs are in the sitemap
    // history and possibly in Google's index, so they move permanently.
    const legacy = result.fixtures.find((f) => legacyFixtureSlug(f) === slug);
    if (legacy && fixturePageSlug(legacy) !== slug) {
      return { fixture: legacy, invalidSlug: false, complete, movedTo: fixturePageSlug(legacy) };
    }
    return { fixture: null, invalidSlug: false, complete };
  }
  // Soonest meeting wins when a pairing recurs — the page is about the next
  // scheduled meeting represented by this stable pairing URL.
  hits.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { fixture: hits[0], invalidSlug: false, complete };
}

/** The names people search for; the feed names stay on every API call. */
function names(fx: ApiFixture): { home: string; away: string } {
  return { home: fx.home_display || fx.home, away: fx.away_display || fx.away };
}

function pct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

function kickoff(date: string | null): string {
  if (!date) return "Date to be confirmed";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "Date to be confirmed";
  return d.toLocaleString("en-NG", {
    weekday: "long", day: "numeric", month: "long",
    hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos",
  }) + " WAT";
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const resolution = await resolveFixture(slug);
  const fx = resolution.fixture;
  if (!fx) {
    return {
      title: resolution.complete ? "Fixture not found" : "Fixture temporarily unavailable",
      robots: { index: false, follow: true },
    };
  }

  const n = names(fx);
  const canonical = resolution.movedTo ?? slug;
  const title = `${n.home} vs ${n.away} Prediction`;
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
  const description =
    `${n.home} vs ${n.away} ${when ? `(${when}${fx.league_name ? `, ${fx.league_name}` : ""}). ` : ""}`
    + `${lead}Recent form, head-to-head record and a public track record that keeps the losses.`;

  return {
    title,
    description,
    alternates: { canonical: `/predictions/${canonical}` },
    openGraph: { title: `${title} · BankerAI`, description, type: "article" },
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
  const fx = resolution.fixture;
  if (!fx && (resolution.invalidSlug || resolution.complete)) notFound();
  if (!fx) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          Fixture temporarily unavailable
        </h1>
        <div role="alert" className="card p-6">
          <p className="text-body-sm text-ink-secondary">
            One or more schedule feeds did not respond, so BankerAI cannot
            confirm whether this fixture is available. This is not a fixture-not-found result.
          </p>
        </div>
        <Link href="/predictions" className="inline-flex min-h-11 items-center text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          ← All upcoming fixtures
        </Link>
      </div>
    );
  }

  const league = fx.league || "";
  const n = names(fx);
  const [homeForm, awayForm, h2h, chances] = await Promise.all([
    serverTeamForm(league, fx.home),
    serverTeamForm(league, fx.away),
    serverH2H(league, fx.home, fx.away),
    league && fx.predictable !== false
      ? serverFixtureChances(league, fx.home, fx.away)
      : Promise.resolve(null),
  ]);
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
        <p className="text-ink-secondary">{kickoff(fx.date)}</p>
      </header>

      {chances && <ChancesCard chances={chances} home={n.home} away={n.away} />}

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
