import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SITE_URL } from "@/lib/site";
import {
  serverAllFixtures, serverTeamForm, serverH2H,
  type ApiFixture, type TeamForm, type H2H,
} from "@/lib/serverApi";
import { fixtureSlug, parseFixtureSlug } from "@/lib/fixtureSlug";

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
 * Railway container; instead the first request for a slug renders it and the
 * result is cached for an hour. The sitemap is what gets them discovered.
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

async function resolveFixture(slug: string): Promise<ApiFixture | null> {
  if (!parseFixtureSlug(slug)) return null;
  const all = await serverAllFixtures();
  const hits = all.filter((f) => fixtureSlug(f.home, f.away) === slug);
  if (!hits.length) return null;
  // Soonest meeting wins when a pairing recurs — the page is about the next
  // one, and after kickoff it becomes the record of what we said.
  hits.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return hits[0];
}

function kickoff(date: string | null): string {
  if (!date) return "Date to be confirmed";
  const d = new Date(date);
  return d.toLocaleString("en-NG", {
    weekday: "long", day: "numeric", month: "long",
    hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos",
  }) + " WAT";
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const fx = await resolveFixture(slug);
  if (!fx) return { title: "Fixture not found", robots: { index: false, follow: true } };

  const title = `${fx.home} vs ${fx.away} Prediction`;
  const when = fx.date
    ? new Date(fx.date).toLocaleDateString("en-NG",
        { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" })
    : "";
  const description =
    `${fx.home} vs ${fx.away} ${when ? `(${when}) ` : ""}— form, head-to-head record and `
    + `data-driven analysis from BankerAI's model. ${fx.league_name ?? ""}`.trim();

  return {
    title,
    description,
    alternates: { canonical: `/predictions/${slug}` },
    openGraph: { title: `${title} · BankerAI`, description, type: "article" },
  };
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
  return (
    <div className="card p-5 space-y-3">
      <h3 className="font-semibold text-ink-primary">{label}</h3>
      <div className="flex items-center gap-2">
        {(form.form_string ?? "").split("").map((r, i) => (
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
  const fx = await resolveFixture(slug);
  if (!fx) notFound();

  const league = fx.league!;
  const [homeForm, awayForm, h2h] = await Promise.all([
    serverTeamForm(league, fx.home),
    serverTeamForm(league, fx.away),
    serverH2H(league, fx.home, fx.away),
  ]);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: `${fx.home} vs ${fx.away}`,
    sport: "Football",
    ...(fx.date ? { startDate: fx.date } : {}),
    eventStatus: "https://schema.org/EventScheduled",
    homeTeam: { "@type": "SportsTeam", name: fx.home },
    awayTeam: { "@type": "SportsTeam", name: fx.away },
    url: `${SITE_URL}/predictions/${slug}`,
    ...(fx.league_name ? { superEvent: { "@type": "SportsOrganization", name: fx.league_name } } : {}),
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <header className="space-y-2">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          {fx.flag} {fx.league_name}
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          {fx.home} vs {fx.away} prediction
        </h1>
        <p className="text-ink-secondary">{kickoff(fx.date)}</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <FormCard label={`${fx.home} — recent form`} form={homeForm} />
        <FormCard label={`${fx.away} — recent form`} form={awayForm} />
      </section>

      {h2h && h2h.total > 0 && (
        <section className="card p-5 space-y-3">
          <h2 className="font-semibold text-ink-primary">Head-to-head</h2>
          <p className="text-body-sm text-ink-secondary">
            {h2h.total} recorded meetings: {fx.home} {h2h.home_team_wins},
            {" "}{fx.away} {h2h.away_team_wins}, {h2h.draws} drawn.
            {typeof h2h.avg_goals === "number" && ` Averaging ${h2h.avg_goals.toFixed(1)} goals.`}
            {typeof h2h.btts_pct === "number" && ` Both teams scored in ${h2h.btts_pct.toFixed(0)}%.`}
          </p>
          {!!h2h.meetings?.length && (
            <ul className="text-body-sm text-ink-secondary space-y-1">
              {h2h.meetings.slice(0, 5).map((m, i) => (
                <li key={i} className="flex justify-between border-t border-outline-subtle pt-1">
                  <span>{m.date} · {m.home} v {m.away}</span>
                  <span className="tabular-nums font-semibold text-ink-primary">{m.score}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="card p-6 text-center space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          What does the model say?
        </h2>
        <p className="text-ink-secondary text-body-sm">
          BankerAI prices every market on this fixture — 1X2, both teams to score,
          totals, Asian handicap — and publishes each pick before kickoff so it can
          be graded afterwards.
        </p>
        <div className="flex flex-wrap gap-3 justify-center pt-1">
          <Link href="/predict"
            className="bg-gradient-brand text-white font-semibold px-5 py-2.5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all">
            Run this prediction →
          </Link>
          <Link href="/track-record"
            className="border border-outline-strong text-ink-primary font-semibold px-5 py-2.5 rounded-lg hover:border-ng-green transition-all">
            See the track record
          </Link>
        </div>
      </section>

      <nav className="text-body-sm">
        <Link href="/predictions" className="text-ink-tertiary hover:text-ink-primary underline underline-offset-4">
          ← All upcoming fixtures
        </Link>
      </nav>
    </div>
  );
}
