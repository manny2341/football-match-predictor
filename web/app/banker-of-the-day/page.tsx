import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import { serverBankerOfTheDay, type BankerPick } from "@/lib/serverApi";
import { fixturePageSlug } from "@/lib/fixtureSlug";
import { decisionHref } from "@/lib/decision";
import { KickoffTime } from "@/components/KickoffTime";
import { PickReading } from "@/components/picks/PickReading";
import { OG_IMAGES } from "@/lib/ogImage";
import { fitTitle } from "@/lib/searchTitle";
import { bankerSelection } from "@/lib/banker";

/**
 * Banker of the Day.
 *
 * Search Console, 16 Nov 2026: "soccer banker of the day" drew a 75% click
 * rate from position 58 and "ai banker of the day" sat at position 2, with no
 * page built for either. This is that page, kept honest:
 * - the banker is chosen from the PUBLIC slate (what /picks already shows a
 *   visitor), by a fixed rule, so no paid pick leaks;
 * - it is recorded when chosen and graded from picks_history, so the
 *   history below cannot be picked after the results (nigeria/banker.py);
 * - every count on the page is computed from those graded rows.
 *
 * 18 Dec 2026: "banker of the day" was at position 26 (200 impressions in
 * 28 days) and the page at 21.6. Its title ran to ~77 characters, so Google
 * rewrote it; the page linked to one match; and the only link to it on the
 * site was in the footer. The title now fits 60 characters, every past
 * banker links to its match page, and the homepage, day pages and match
 * pages link here (components/BankerTeaser.tsx).
 */
export const revalidate = 300;

function dayLabel(iso: string, opts: Intl.DateTimeFormatOptions) {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
}

function pct(p: number | null) {
  return typeof p === "number" ? `${Math.round(p * 100)}%` : "";
}

function kickoff(b: BankerPick) {
  if (b.match_date.length <= 10) return "Kickoff time to be confirmed";
  return <>Kickoff <KickoffTime value={b.match_date} show="time" /></>;
}

export async function generateMetadata(): Promise<Metadata> {
  const data = await serverBankerOfTheDay();
  const day = data ? dayLabel(data.today, { day: "numeric", month: "short" }) : "";
  const b = data?.banker;
  const sel = b ? bankerSelection(b) : "";
  // Richest title that fits 60 characters (lib/searchTitle.ts), always
  // starting with the searched phrase.
  const title = b
    ? fitTitle([
      `Banker of the Day (${day}): ${b.home_display} vs ${b.away_display}, ${sel} ${pct(b.pick_prob)}`,
      `Banker of the Day (${day}): ${sel} ${pct(b.pick_prob)}`,
      `Banker of the Day (${day}): ${b.home_display} vs ${b.away_display}`,
      `Banker of the Day (${day}): Today's Top Football Pick`,
    ])
    : fitTitle([`Banker of the Day${day ? ` (${day})` : ""}: Today's Top Football Pick`, "Banker of the Day"]);
  const description = b
    ? `Today's banker: ${sel} in ${b.home_display} vs ${b.away_display} (${b.league_name}), `
      + `${pct(b.pick_prob)} estimated chance. Published before kickoff and graded after, win or lose.`
    : "BankerAI's Banker of the Day: the highest-confidence published pick for today's matches, "
      + "recorded before kickoff and graded after, with every past banker's result.";
  return {
    // Absolute: Google prints the site name beside every result already.
    title: { absolute: title },
    description,
    alternates: { canonical: "/banker-of-the-day" },
    openGraph: { title, description, type: "article", images: OG_IMAGES },
  };
}

const BADGE: Record<BankerPick["result"], string> = {
  won: "bg-ds-accent/15 text-ds-accent",
  lost: "bg-danger/15 text-danger",
  void: "bg-outline-strong text-ink-secondary",
  pending: "bg-outline-strong text-ink-secondary",
};
const RESULT_LABEL: Record<BankerPick["result"], string> = {
  won: "Won", lost: "Lost", void: "Void", pending: "Not played yet",
};

export default async function BankerOfTheDayPage() {
  const data = await serverBankerOfTheDay();
  const b = data?.banker ?? null;
  const history = data?.history ?? [];
  const settled = history.filter((h) => h.result === "won" || h.result === "lost");
  const won = settled.filter((h) => h.result === "won").length;
  const todayLong = data ? dayLabel(data.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";

  const pageUrl = `${SITE_URL}/banker-of-the-day`;
  const jsonLd = [
    {
      "@context": "https://schema.org", "@type": "WebPage", name: "Banker of the Day",
      url: pageUrl, inLanguage: "en-NG",
      description: "The highest-confidence published BankerAI pick for today's matches, graded after the result.",
      isPartOf: { "@type": "WebSite", name: "BankerAI", url: SITE_URL },
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Banker of the Day", item: pageUrl },
      ],
    },
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <header className="space-y-2">
        <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
          {todayLong || "Today"}
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">Banker of the Day</h1>
        <p className="text-ink-secondary">
          The pick BankerAI&apos;s model is most confident about in today&apos;s published picks.
          Saved before kickoff and graded after the match, win or lose.
        </p>
      </header>

      {!data ? (
        <section role="alert" className="card p-6">
          <h2 className="font-semibold text-ink-primary">The banker could not be loaded just now</h2>
          <p className="mt-2 text-body-sm text-ink-secondary">Try again in a minute, or see today&apos;s picks.</p>
          <Link href="/picks" className="mt-3 inline-flex min-h-11 items-center font-semibold text-ds-accent underline underline-offset-4">Today&apos;s picks →</Link>
        </section>
      ) : b ? (
        <section aria-labelledby="todays-banker" className="card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-caption uppercase tracking-widest font-bold text-ink-tertiary">
              {b.flag} {b.league_name}
            </div>
            <span className={`rounded-full px-3 py-1 text-caption font-bold uppercase ${BADGE[b.result]}`}>
              {RESULT_LABEL[b.result]}{b.score ? ` · ${b.score}` : ""}
            </span>
          </div>
          <h2 id="todays-banker" className="font-display text-h2 font-bold text-ink-primary">
            {b.home_display} vs {b.away_display}
          </h2>
          <div>
            <div className="text-caption uppercase tracking-widest text-ink-tertiary">{b.market || "Pick"}</div>
            <div className="mt-1 font-display text-h2 font-bold text-ds-accent">{bankerSelection(b)}</div>
          </div>
          <dl className="grid grid-cols-2 gap-4 border-t border-outline-subtle pt-4 sm:grid-cols-3">
            <div><dt className="text-caption text-ink-tertiary">Estimated chance</dt><dd className="text-h3 font-bold text-ink-primary tabular-nums">{pct(b.pick_prob)}</dd></div>
            <div><dt className="text-caption text-ink-tertiary">Fair odds</dt><dd className="text-h3 font-bold text-ink-primary tabular-nums">{b.fair_odds?.toFixed(2) ?? "—"}</dd></div>
            <div className="col-span-2 sm:col-span-1"><dt className="text-caption text-ink-tertiary">When</dt><dd className="text-body-sm font-semibold text-ink-primary">{kickoff(b)}</dd></div>
          </dl>
          {/* Same reading as every other pick card (components/picks/PickReading). */}
          {typeof b.pick_prob === "number" && (
            <PickReading probability={b.pick_prob} fairOdds={b.fair_odds} className="text-body-sm" />
          )}
          <div className="flex flex-wrap gap-3">
            <Link
              href={decisionHref("/predict", { league: b.league, leagueName: b.league_name, date: b.match_date, home: b.home, away: b.away, source: "predictor" })}
              className="inline-flex min-h-11 items-center rounded-lg bg-ds-accent px-5 font-semibold text-ds-accent-fg hover:brightness-110">
              Every market for this match →
            </Link>
            <Link href={`/predictions/${fixturePageSlug(b)}`}
              className="inline-flex min-h-11 items-center rounded-lg border border-outline-strong px-5 font-semibold text-ink-primary hover:border-ds-accent">
              Form and head-to-head
            </Link>
          </div>
        </section>
      ) : (
        <section className="card p-6 space-y-2">
          <h2 className="font-semibold text-ink-primary">No Banker of the Day today</h2>
          <p className="text-body-sm text-ink-secondary">
            None of today&apos;s free published picks kicks off today, so there is no banker to name.
            BankerAI will not pull one from tomorrow or invent one. It returns with the next day of matches.
          </p>
          <div className="flex flex-wrap gap-x-6">
            <Link href="/predictions/tomorrow" className="inline-flex min-h-11 items-center font-semibold text-ds-accent underline underline-offset-4">Tomorrow&apos;s predictions →</Link>
            <Link href="/picks" className="inline-flex min-h-11 items-center font-semibold text-ds-accent underline underline-offset-4">Upcoming picks →</Link>
          </div>
        </section>
      )}

      <section aria-labelledby="past-bankers" className="card p-6 space-y-3">
        <h2 id="past-bankers" className="font-semibold text-ink-primary">Recent bankers</h2>
        {history.length === 0 ? (
          <p className="text-body-sm text-ink-secondary">
            The record starts on 16 November 2026. Every banker from then on stays here, won or lost.
          </p>
        ) : (
          <>
            {settled.length > 0 && (
              <p className="text-body-sm text-ink-secondary">
                {won} won and {settled.length - won} lost of the last {settled.length} settled.
              </p>
            )}
            <ul className="space-y-1">
              {history.map((h) => (
                <li key={h.day} className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-subtle pt-2 text-body-sm">
                  <span className="min-w-0">
                    <span className="text-ink-tertiary">{dayLabel(h.day, { day: "numeric", month: "short" })} · </span>
                    {/* Each match keeps its page after kickoff as a result
                        page, so the banker's record links into it. A void
                        banker may never have been played: no link. */}
                    {h.result === "void" ? (
                      <span className="text-ink-primary">{h.home_display} vs {h.away_display}</span>
                    ) : (
                      <Link href={`/predictions/${fixturePageSlug(h)}`} className="text-ink-primary underline underline-offset-4 hover:text-ds-accent">
                        {h.home_display} vs {h.away_display}
                      </Link>
                    )}
                    <span className="text-ink-tertiary"> · {bankerSelection(h)} {pct(h.pick_prob)}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-caption font-bold uppercase ${BADGE[h.result]}`}>
                    {RESULT_LABEL[h.result]}{h.score ? ` · ${h.score}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <Link href="/track-record" className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent underline underline-offset-4">
          Every published pick on the Track Record →
        </Link>
      </section>

      <section className="space-y-3 text-body-sm text-ink-secondary">
        <h2 className="font-semibold text-ink-primary">How the banker is chosen</h2>
        <p>
          Each day BankerAI takes the free picks it has already published for that day&apos;s matches
          and names the one with the highest estimated chance. The choice is saved the first time it is
          made and does not change during the day, even if a stronger pick appears later. Paid plans
          see more picks a day; the banker always comes from the free ones.
        </p>
        <h2 className="pt-2 font-semibold text-ink-primary">Is the Banker of the Day free?</h2>
        <p>
          Yes. It always comes from the free picks, and this page shows it without an account. The
          past bankers above, with their results, are free to read too.
        </p>
        <h2 className="pt-2 font-semibold text-ink-primary">What &quot;banker&quot; means here</h2>
        <p>
          In Nigerian betting a banker is the selection you trust most. It is still a probability, not a
          guarantee: the model&apos;s strongest pick of the day loses sometimes, and when it does the loss
          stays on this page.
        </p>
      </section>

      <nav className="flex flex-wrap gap-x-6 text-body-sm">
        <Link href="/picks" className="inline-flex min-h-11 items-center text-ink-tertiary underline underline-offset-4 hover:text-ink-primary">Today&apos;s picks</Link>
        <Link href="/predictions/today" className="inline-flex min-h-11 items-center text-ink-tertiary underline underline-offset-4 hover:text-ink-primary">Predictions today</Link>
        <Link href="/pricing" className="inline-flex min-h-11 items-center text-ink-tertiary underline underline-offset-4 hover:text-ink-primary">Plans</Link>
      </nav>
      <p className="text-caption text-ink-tertiary">Not a bookmaker. Model estimates, not guarantees. 18+.</p>
    </div>
  );
}
