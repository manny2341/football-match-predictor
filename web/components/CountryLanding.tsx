import Link from "next/link";
import { Bot, Clock, Layers, ListChecks, Wallet } from "lucide-react";
import { RecordStrip } from "@/components/home/RecordStrip";
import type { PicksHistoryResponse } from "@/lib/api";
import type { UsdtPricing } from "@/lib/pricing";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";
import { lagosOffsetPhrase, type CountryPage } from "@/lib/countryPages";

/**
 * Landing page for bettors outside Nigeria (/gh, /ke, /ug, /za).
 *
 * Says only what is true for a reader in that country today: the product is
 * the same, kick-offs are shown in Lagos time, their own league is not
 * covered, and the way to pay from abroad is USDT at the live price from the
 * API. The only performance figures are the live record strip, computed from
 * settled picks (CLAUDE.md rule 1).
 */
export function CountryLanding({ country, history, usdt }: {
  country: CountryPage;
  history: PicksHistoryResponse | null;
  usdt: UsdtPricing | null;
}) {
  const offset = lagosOffsetPhrase(country.hoursFromLagos);
  const silverUsdt = usdt?.amounts.silver;
  const payAnswer = usdt
    ? `Plans are priced in Naira. From ${country.name}, subscribe in USDT on ${usdt.networks.join(" or ")}`
      + (silverUsdt != null ? `, from $${silverUsdt} for 32 days of Silver` : "")
      + ". No card or Nigerian bank account is needed. The free plan needs no payment at all."
    : `Plans are priced in Naira, and readers outside Nigeria can subscribe in USDT. The pricing page shows the current amounts. The free plan needs no payment at all.`;

  const faqs = [
    {
      q: "Is BankerAI a bookmaker?",
      a: "No. BankerAI takes no bets and holds no money. It publishes model predictions with their estimated chances; any bet you place is with your own bookmaker and is your decision.",
    },
    {
      q: `Does BankerAI cover the ${country.homeLeague}?`,
      a: `Not yet. BankerAI covers ${SUPPORTED_LEAGUES} leagues, including the Premier League, La Liga, Serie A, the Bundesliga and Ligue 1, plus the Champions League and Europa League where both clubs are in a covered league.`,
    },
    {
      q: `How do I pay from ${country.name}?`,
      a: payAnswer,
    },
    {
      q: "What time are kick-offs shown in?",
      a: `Lagos time (WAT). ${country.zoneLabel} is ${offset} Lagos, so adjust each kick-off by ${Math.abs(country.hoursFromLagos)} ${Math.abs(country.hoursFromLagos) === 1 ? "hour" : "hours"}.`,
    },
    {
      q: "Are the picks guaranteed?",
      a: "No. Each pick shows the model's estimated chance, so a 70% pick is expected to lose about 3 times in 10. Every pick, won or lost, stays on the public Track Record.",
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  const features = [
    {
      icon: ListChecks,
      title: "Today's picks",
      body: "The model's strongest selections across every covered league, each saved before kick-off and graded afterwards.",
      href: "/picks", label: "See today's picks",
    },
    {
      icon: Layers,
      title: "Accumulator builder",
      body: "Build a slip and see its real combined chance, discounted for legs that move together, not just the multiplied odds.",
      href: "/accumulator", label: "Build a slip",
    },
    {
      icon: Bot,
      title: "AI Coach",
      body: "On paid plans, ask for a slip at the odds you want, the real chance of a rollover, or a check on a match from your own ticket.",
      href: "/coach", label: "Ask the Coach",
    },
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 md:py-10 space-y-8">
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <header className="space-y-3">
        <div className="text-caption text-ds-accent font-bold tracking-widest uppercase">
          BankerAI in {country.name}
        </div>
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          AI football predictions for {country.name}
        </h1>
        <p className="text-ink-secondary leading-relaxed">
          BankerAI prices every market on upcoming matches in {SUPPORTED_LEAGUES} leagues, including
          the Premier League, La Liga and the Champions League that {country.people} bettors
          follow most. Every pick is published before kick-off and graded afterwards, and the
          losses stay on the record next to the wins.
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <Link
            href="/picks"
            className="inline-flex min-h-11 items-center rounded-lg bg-ds-accent px-4 py-2 text-body-sm font-semibold text-ds-accent-fg shadow-ds-glow hover:brightness-[1.08] transition-[filter] duration-ds"
          >
            See today&apos;s picks
          </Link>
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded-lg border border-outline-strong px-4 py-2 text-body-sm font-semibold text-ink-primary hover:bg-surface-hover"
          >
            Start free
          </Link>
        </div>
      </header>

      <RecordStrip history={history} />

      <section aria-labelledby="what-you-get" className="space-y-4">
        <h2 id="what-you-get" className="font-display text-h3 font-bold text-ink-primary">What you get</h2>
        <ul className="grid gap-4 sm:grid-cols-3">
          {features.map(({ icon: Icon, title, body, href, label }) => (
            <li key={title} className="card p-5 space-y-2">
              <Icon size={20} className="text-ds-accent" aria-hidden="true" />
              <h3 className="font-display text-body font-bold text-ink-primary">{title}</h3>
              <p className="text-body-sm text-ink-secondary leading-relaxed">{body}</p>
              <Link href={href} className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent underline underline-offset-4">
                {label} →
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="from-country" className="card p-5 space-y-4">
        <h2 id="from-country" className="font-display text-h3 font-bold text-ink-primary">
          Using BankerAI from {country.name}
        </h2>
        <p className="flex gap-3 text-body-sm text-ink-primary leading-relaxed">
          <Clock size={18} className="mt-0.5 shrink-0 text-ds-accent" aria-hidden="true" />
          <span>
            <b>Kick-off times are in Lagos time.</b> {country.zoneLabel} is {offset} Lagos.
          </span>
        </p>
        <p className="flex gap-3 text-body-sm text-ink-primary leading-relaxed">
          <Wallet size={18} className="mt-0.5 shrink-0 text-ds-accent" aria-hidden="true" />
          <span><b>Paying:</b> {payAnswer}</span>
        </p>
        <Link href="/pricing" className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent underline underline-offset-4">
          Compare plans →
        </Link>
      </section>

      <section aria-labelledby="faq" className="space-y-3">
        <h2 id="faq" className="font-display text-h3 font-bold text-ink-primary">Questions</h2>
        <dl className="space-y-3">
          {faqs.map((f) => (
            <div key={f.q} className="card p-5 space-y-1.5">
              <dt className="font-semibold text-ink-primary">{f.q}</dt>
              <dd className="text-body-sm text-ink-secondary leading-relaxed">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="text-caption text-ink-tertiary">
        18+ only. Predictions are estimates, not advice or a guarantee. Stake only what you can afford to lose.
      </p>

      <nav className="flex flex-wrap gap-x-6 text-body-sm">
        <Link href="/track-record" className="inline-flex min-h-11 items-center text-ds-accent underline underline-offset-4">
          Full track record
        </Link>
        <Link href="/how-to-choose-a-prediction-site" className="inline-flex min-h-11 items-center text-ds-accent underline underline-offset-4">
          How to tell if a prediction site is honest
        </Link>
        <Link href="/responsible-use" className="inline-flex min-h-11 items-center text-ink-tertiary underline underline-offset-4">
          Responsible use
        </Link>
      </nav>
    </div>
  );
}
