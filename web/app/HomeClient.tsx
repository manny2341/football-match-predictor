"use client";

import { Banknote, BarChart3, Check, MoonStar, Search, ShieldCheck, Target, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { AnimatedCount } from "@/components/AnimatedCount";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import { EmptyState } from "@/components/EmptyState";
import { MatchCard } from "@/components/MatchCard";
import { NotificationFeed } from "@/components/NotificationFeed";
import { PickListSkeleton } from "@/components/Skeleton";
import { PaymentMethodChooser } from "@/components/pricing/PaymentMethodChooser";
import { Predictor } from "@/components/predict/Predictor";
import { TodaysPrediction } from "@/components/predict/TodaysPrediction";
import { ReturnHook } from "@/components/retention/ReturnHook";
import { api, domesticLeagueCount, type Pick } from "@/lib/api";
import { formatNaira, planFrom, weekPassFrom, type PlanId } from "@/lib/pricing";
import {
  ANONYMOUS_PREDICTS_PER_DAY,
  formatPredictorAllowance,
  FREE_PREDICTS_PER_DAY,
  TIERS as TIER_CATALOG,
} from "@/lib/tiers";
import { SUPPORTED_LEAGUES, TRAINING_MATCHES, TRAINING_SPAN } from "@/lib/trackRecord";
import { usePricing } from "@/lib/usePricing";
import { useSession } from "@/lib/useSession";
import { useTier } from "@/lib/useTier";
import { displayPickTerms } from "@/lib/pickLabel";

// Match-check allowances are not listed here: the badge above each list
// already states them, and every card said it twice.
const PLAN_UI: Record<string, { tagline: string; cta: string; highlights: string[] }> = {
  free: {
    tagline: "Start here",
    cta: "Start Free",
    highlights: [
      "3 published AI picks a day",
      "Clear reasons and fair odds",
      "See the full public record",
    ],
  },
  silver: {
    tagline: "For a few more checks",
    cta: "Upgrade to Silver",
    highlights: [
      "10 published picks a day",
      "Every available prediction market",
      "Quick Build or choose every accumulator leg yourself",
    ],
  },
  gold: {
    tagline: "For regular match research",
    cta: "Choose Gold",
    highlights: [
      "25 published picks a day",
      "AI Coach — 30 questions daily",
      "Correlation-adjusted hit chance",
    ],
  },
  diamond: {
    tagline: "For heavy daily use",
    cta: "Go Diamond",
    highlights: [
      "40 published picks a day",
      "Top 5 daily performance report",
      "Everything in Gold",
    ],
  },
};

export default function HomeClient({ seedPick, halloween = false }: { seedPick?: Pick | null; halloween?: boolean }) {
  const { user, loading: sessionLoading } = useSession();
  const signedIn = !sessionLoading && !!user;
  const [picks, setPicks] = useState<Pick[] | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [leagueCount, setLeagueCount] = useState(SUPPORTED_LEAGUES);
  const [competitionCount, setCompetitionCount] = useState(0);
  const tierState = useTier(signedIn ? user?.email : undefined);
  const pricing = usePricing();
  const landingLogged = useRef(false);

  const isPaidMember =
    tierState.tier === "silver" || tierState.tier === "gold" || tierState.tier === "diamond";
  const tierKnown = !tierState.loading && !tierState.failed && tierState.tier !== null;
  const showPricing = !signedIn || (tierKnown && !isPaidMember);

  useEffect(() => {
    if (sessionLoading || landingLogged.current) return;
    landingLogged.current = true;
    track("landing_view", { anonymous: !signedIn });
  }, [sessionLoading, signedIn]);

  useEffect(() => {
    if (sessionLoading) return;
    api.picksHistory({ n: 10 })
      .then((result) => {
        setHistoryFailed(!!result.unavailable);
        setPicks(result.picks.filter((pick) => pick.correct !== null));
      })
      .catch(() => {
        setHistoryFailed(true);
        setPicks([]);
      });
  }, [sessionLoading]);

  useEffect(() => {
    api.leagues()
      .then((leagues) => {
        const domestic = domesticLeagueCount(leagues);
        if (domestic) setLeagueCount(domestic);
        setCompetitionCount(Math.max(0, leagues.length - domestic));
      })
      .catch(() => {});
  }, []);

  const correctCount = (picks ?? []).filter((pick) => pick.correct).length;
  const visibleSettledPicks = (picks ?? []).slice(0, 3);

  return (
    // Same full-page stadium scene as Picks, Predict and Pricing. The
    // homepage used to box its footballer photo in a dark hero on a plain
    // cream page (and on phones the player sat below the copy, so the box
    // read as solid black). The photo is now the page backdrop and every
    // section sits on it as a frosted card.
    <CinematicPageShell variant="home" maxWidthClassName="max-w-6xl" season={halloween ? "halloween" : undefined}>
      <section
        aria-label="BankerAI introduction"
        className="cinematic-glass-card relative isolate overflow-hidden rounded-xl border px-5 py-8 sm:px-7 sm:py-10 md:px-9 md:py-12"
      >
        {halloween && <HalloweenDressing />}
        <div className="relative">
          <div className="hero-glow min-w-0 max-w-2xl">
            {halloween && (
              <div className="mb-3 inline-flex items-center gap-1.5 rounded-ds-full border border-current px-2.5 py-1 text-ds-xs font-semibold uppercase tracking-wide text-ds-accent">
                <MoonStar size={13} strokeWidth={2} aria-hidden="true" />
                Halloween matchday
              </div>
            )}
            <div className="flex items-center gap-2 text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
              <span className="h-1.5 w-1.5 rounded-ds-full bg-ds-accent" aria-hidden="true" />
              Before you make your pick
            </div>

            <h1 className="mt-4 font-serif text-[46px] font-normal leading-[1.02] tracking-[-0.02em] text-ds-fg md:text-[64px]">
              Got a match in mind?
              <br />
              <span className="text-ds-muted">Let&apos;s check the numbers.</span>
            </h1>

            <p className="mt-5 max-w-xl text-body-lg leading-relaxed text-ds-muted">
              Choose the fixture and we&apos;ll show you how the model rates each result, what the fair
              odds look like and where the prediction could go wrong. The final call is yours.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#match-predictor-tool"
                onClick={() => track("landing_primary_cta", { signed_in: signedIn })}
                className="inline-flex min-h-[48px] items-center rounded-ds-md bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg shadow-ds-glow transition-[filter] hover:brightness-[1.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
              >
                {signedIn ? "Check a match" : "Check a match free"}
                <span className="ml-2" aria-hidden="true">↓</span>
              </a>
              <Link
                href="/track-record"
                onClick={() => track("landing_proof_cta", {})}
                className="inline-flex min-h-[48px] items-center rounded-ds-md border border-ds-border-strong px-5 text-ds-sm font-semibold text-ds-fg transition-colors hover:border-ds-accent hover:bg-ds-hover"
              >
                See our results
              </Link>
            </div>

            <p className="mt-3 text-ds-xs leading-relaxed text-ds-subtle">
              {signedIn
                ? "Your plan's daily limit applies. Checking the same match again will not use another slot."
                : `Try ${ANONYMOUS_PREDICTS_PER_DAY} matches now without signing up. A free account gives you ${FREE_PREDICTS_PER_DAY} checks a day. No card. 18+.`}
            </p>
          </div>
        </div>
      </section>

      <section aria-label="Why people trust BankerAI" className="grid gap-6 border-b border-ds-border py-6 md:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] md:items-center md:py-8">
        <ul className="grid gap-2 text-body-sm text-ds-fg">
          <TrustCheck>Every published pick is saved before kickoff</TrustCheck>
          <TrustCheck>Every win and loss stays on the public record</TrustCheck>
          <TrustCheck>We explain the numbers. We never take bets.</TrustCheck>
        </ul>

        <dl className="grid grid-cols-3 divide-x divide-ds-border border-y border-ds-border">
          <Metric value={String(leagueCount)} label="leagues" />
          <Metric value={`${Math.round(TRAINING_MATCHES / 1000)}k`} label="matches used for training" />
          <Metric
            value={signedIn ? (tierState.limit != null ? String(tierState.limit) : "—") : String(FREE_PREDICTS_PER_DAY)}
            label={signedIn ? "your checks a day" : "free checks a day"}
          />
        </dl>
      </section>

      <section
        className="my-8 md:my-10"
        aria-label="Match Predictor"
      >
        <div className="home-feature-panel relative z-10 mx-auto min-w-0 max-w-5xl rounded-ds-xl border p-4 shadow-ds-card sm:p-5">
          <Predictor compact />
        </div>
      </section>

      <ReturnHook identity={sessionLoading ? undefined : user?.email ?? null} />

      <section className="grid gap-5 border-t border-ds-border py-12 md:grid-cols-[minmax(0,1.08fr)_minmax(0,.92fr)] md:py-16">
        <div className="min-w-0">
          <TodaysPrediction seed={seedPick} />
        </div>
        <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-5 sm:p-6">
          <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
            What you get
          </div>
          <h2 className="mt-2 font-display text-ds-xl font-bold text-ds-fg">
            A quick check before you commit
          </h2>
          <p className="mt-2 text-ds-sm leading-relaxed text-ds-muted">
            You already have an opinion. BankerAI lets you test it against the numbers before kickoff.
          </p>
          <div className="mt-6 grid gap-3">
            <Benefit title="Get a second opinion" body="Compare your choice with BankerAI's home, draw and away chances." />
            <Benefit title="Check whether the odds make sense" body="Compare the model's fair odds with the price you have been offered." />
            <Benefit title="Know the weak spots" body="Read the evidence and risks behind the prediction, not just one percentage." />
          </div>
        </div>
      </section>

      <section
        className="my-8 md:my-12"
        aria-label="Recent track record"
      >
        <div className="home-feature-panel relative z-10 rounded-ds-xl border p-5 sm:p-6 md:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">Nothing hidden</div>
            <h2 className="mt-2 flex items-center gap-2 font-display text-ds-xl font-bold text-ds-fg">
              <BarChart3 size={20} strokeWidth={2} aria-hidden="true" /> How our recent picks finished
            </h2>
            <p className="mt-2 max-w-xl text-ds-sm leading-relaxed text-ds-muted">
              These picks come straight from our public record. Once a match is settled, the result stays here whether it won or lost.
            </p>
          </div>
          <Link href="/track-record" className="inline-flex min-h-11 items-center gap-2 text-ds-sm font-semibold text-ds-accent hover:underline">
            <Search size={16} strokeWidth={2} aria-hidden="true" /> See every result
          </Link>
          </div>

          {picks === null ? (
          <div className="mt-7"><PickListSkeleton count={3} /></div>
        ) : historyFailed ? (
          <div className="mt-7">
            <EmptyState kind="general" title="We could not load the record just now" subtitle="We will not show a performance figure without the data. Open the Track Record to try again." />
          </div>
        ) : picks.length === 0 ? (
          <div className="mt-7">
            <EmptyState kind="picks" title="No results to show yet" subtitle="Results will appear here after published picks have finished and been graded." />
          </div>
        ) : (
          <NotificationFeed className="mt-7 space-y-3">
            {/* One text run: as separate flex items the count wrapped away
                from "/10 correct" on a phone. */}
            <p className="flex items-start gap-2 text-ds-sm font-semibold text-ds-accent">
              <Target size={16} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <span className="whitespace-nowrap"><AnimatedCount value={correctCount} />/{picks.length} correct</span>{" "}
                in this recent settled sample
              </span>
            </p>
            {visibleSettledPicks.map((pick, index) => (
              <MatchCard
                key={`${pick.date}-${pick.home}-${pick.away}-${index}`}
                home={pick.home}
                away={pick.away}
                league={pick.league_name}
                flag={pick.flag}
                pickLabel={displayPickTerms(pick).selection}
                pickProb={pick.pick_prob}
                bookOdds={pick.book_odds}
                score={pick.actual_score}
                correct={pick.correct}
              />
            ))}
          </NotificationFeed>
          )}
        </div>
      </section>

      {showPricing && (
        <section className="border-t border-ds-border py-12 md:py-16">
          <div className="mx-auto max-w-2xl text-center">
            <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">Plans</div>
            <h2 className="mt-2 font-display text-ds-xl font-bold text-ds-fg">Use it free. Pay only when you need more.</h2>
            <p className="mt-2 text-ds-sm leading-relaxed text-ds-muted">
              Every plan uses the same model. A paid plan simply gives you more daily match checks, more published picks and extra tools.
            </p>
            {pricing.founding_open && (
              <p className="mt-4 inline-flex flex-wrap items-center justify-center gap-x-2 rounded-ds-lg border border-ds-accent/40 bg-ds-accent/10 px-4 py-2">
                <span className="rounded-ds-sm bg-ds-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent-fg">Early member price</span>
                <span className="text-ds-sm font-semibold text-ds-fg">for the first {pricing.cap.toLocaleString("en-NG")} members</span>
              </p>
            )}
          </div>

          <div className="mb-4 mt-6 flex flex-col items-center gap-3 sm:mb-9">
            <p className="max-w-xl text-center text-ds-sm leading-relaxed text-ds-muted">
              BankerAI provides AI-generated football insights, <b className="text-ds-fg">not betting services</b>.{" "}
              <Link href="/about" className="whitespace-nowrap text-ds-accent underline underline-offset-2">How it works →</Link>
            </p>
            <ul className="flex flex-wrap items-center justify-center gap-2 text-ds-xs text-ds-subtle">
              <li className="inline-flex items-center gap-1.5 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-1.5"><Undo2 size={15} strokeWidth={2} aria-hidden="true" /> Cancel anytime</li>
              <li className="inline-flex items-center gap-1.5 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-1.5"><Banknote size={15} strokeWidth={2} aria-hidden="true" /> Prices in Nigerian Naira</li>
            </ul>
          </div>

          {/* On a phone the four cards stacked to ~2,200px, a third of the whole
              page. They swipe sideways there instead, with the next card
              peeking so the row reads as scrollable. */}
          <div id="pricing" className="flex snap-x snap-mandatory items-stretch gap-4 overflow-x-auto overscroll-x-contain pb-2 pt-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:grid sm:snap-none sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:pb-0 lg:grid-cols-4">
            {TIER_CATALOG.map((tier) => {
              const ui = PLAN_UI[tier.key];
              const plan = planFrom(pricing, tier.key as PlanId);
              const week = weekPassFrom(pricing, tier.key as PlanId);
              return (
                <div key={tier.key} className={`relative flex w-[85%] shrink-0 snap-center flex-col rounded-ds-lg border bg-ds-raised p-5 transition-all sm:h-full sm:w-auto sm:p-6 ${tier.featured ? "border-ds-accent shadow-ds-glow ring-1 ring-ds-accent/30 lg:-translate-y-2" : "border-ds-border hover:border-ds-border-strong"}`}>
                  {tier.featured && <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-ds-full bg-ds-accent px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-ds-accent-fg">Most popular</div>}
                  <div className={tier.featured ? "mt-1.5" : ""}>
                    <h3 className="font-display text-ds-lg font-bold text-ds-fg">{tier.label}</h3>
                    <p className="mt-0.5 text-ds-xs text-ds-subtle">{ui.tagline}</p>
                  </div>

                  <div className="mt-5 flex items-baseline gap-1.5">
                    {pricing.available !== false && plan.discounted && <span className="text-ds-sm text-ds-subtle line-through decoration-ds-subtle/60">{formatNaira(plan.list_price)}</span>}
                    <span className={`font-display text-[34px] font-extrabold leading-none tracking-tight ${tier.featured ? "text-brand-gradient" : "text-ds-fg"}`}>
                      {pricing.available === false && plan.price > 0 ? "Price unavailable" : formatNaira(plan.price)}
                    </span>
                    <span className="text-ds-xs text-ds-subtle">{plan.price === 0 ? "forever" : pricing.available === false ? "" : "/month"}</span>
                  </div>

                  {pricing.available !== false && plan.discounted && (
                    <div className="mt-2 flex flex-col gap-1">
                      <span className="w-fit rounded-ds-sm border border-ds-accent/40 bg-ds-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent">Early member saving −{plan.discount_pct}%</span>
                      <span className="text-[11px] leading-snug text-ds-subtle">Locked at this rate while subscribed</span>
                    </div>
                  )}

                  {/* The same weekly line /pricing shows. These cards are what a
                      signed-in free member sees, and they had no Week Pass. */}
                  {week && (
                    <Link
                      href={`/subscribe/${tier.key}?plan=week`}
                      onClick={() => track("landing_plan_cta", { tier: tier.key, plan: "week" })}
                      className="mt-2 inline-flex min-h-[44px] w-fit items-center text-ds-xs text-ds-muted underline-offset-2 hover:text-ds-fg hover:underline"
                    >
                      or&nbsp;<b className="text-ds-fg">{formatNaira(week.price)} for {week.days} days</b>, paid once
                    </Link>
                  )}

                  <div className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-ds-sm border border-ds-border bg-ds-inset px-2.5 py-1.5 text-ds-xs font-semibold text-ds-fg">
                    <span className="h-1.5 w-1.5 rounded-full bg-ds-accent" aria-hidden="true" />
                    {formatPredictorAllowance(tier)}
                  </div>

                  <ul className="mt-5 flex-1 space-y-2.5 text-[13px] leading-snug text-ds-muted">
                    {ui.highlights.map((feature) => (
                      <li key={feature} className="relative pl-5">
                        <Check size={16} strokeWidth={2} aria-hidden="true" className="absolute left-0 top-[1px] text-ds-accent" />
                        {feature}
                      </li>
                    ))}
                  </ul>

                  <Link
                    href={tier.key === "free" ? "/login" : pricing.available === false ? "/pricing" : `/subscribe/${tier.key}`}
                    onClick={() => track("landing_plan_cta", { tier: tier.key })}
                    className={`mt-6 block w-full rounded-ds-md py-3 text-center text-ds-sm font-semibold transition-all ${tier.featured ? "bg-ds-accent text-ds-accent-fg hover:brightness-[1.08]" : "border border-ds-border-strong text-ds-fg hover:border-ds-accent hover:bg-ds-hover"}`}
                  >
                    {pricing.available === false && tier.key !== "free" ? "See current price" : ui.cta}
                  </Link>
                </div>
              );
            })}
          </div>

          {pricing.available === false ? (
            <p className="mt-10 rounded-ds-lg border border-ds-warn/40 bg-ds-warn/10 p-4 text-center text-ds-sm text-ds-muted" role="status">Current paid-plan prices are temporarily unavailable. We will not guess a price that could differ from checkout.</p>
          ) : (
            <PaymentMethodChooser
              plans={TIER_CATALOG.filter((tier) => tier.key !== "free").map((tier) => ({ key: tier.key, label: tier.label }))}
              defaultPlan={(TIER_CATALOG.find((tier) => tier.featured) ?? TIER_CATALOG[1]).key}
            />
          )}
        </section>
      )}

      <section className="border-t border-ds-border py-12 md:py-16">
        <div className="rounded-ds-xl border border-ds-accent/35 bg-gradient-glow p-6 text-center sm:p-8">
          <ShieldCheck size={28} strokeWidth={2} aria-hidden="true" className="mx-auto text-ds-accent" />
          <h2 className="mt-3 font-display text-ds-xl font-bold text-ds-fg">Still have a match to check?</h2>
          <p className="mx-auto mt-2 max-w-xl text-ds-sm leading-relaxed text-ds-muted">Choose it, see what the numbers say and decide for yourself.</p>
          <a href="#match-predictor-tool" className="mt-5 inline-flex min-h-[48px] items-center rounded-ds-md bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg shadow-ds-glow transition-[filter] hover:brightness-[1.08]">
            {signedIn ? "Check another match" : "Check a match free"}
          </a>
          <p className="mt-3 text-ds-xs text-ds-subtle">Informational analysis only. No guaranteed outcomes. 18+.</p>
        </div>
      </section>

      <p className="pb-10 text-center text-ds-xs text-ds-subtle">
        Trained on {TRAINING_MATCHES.toLocaleString()} matches, {TRAINING_SPAN} · {leagueCount} domestic leagues
        {competitionCount ? ` + ${competitionCount} European competitions` : ""}
      </p>
    </CinematicPageShell>
  );
}

function TrustCheck({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 leading-relaxed">
      <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-ds-accent/40 bg-ds-accent/10 text-ds-accent" aria-hidden="true"><Check size={11} strokeWidth={2.5} /></span>
      <span>{children}</span>
    </li>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <div className="px-3 py-4 first:pl-0 sm:px-4">
      <dd className="font-display text-ds-xl font-bold tabular-nums text-ds-fg">{value}</dd>
      <dt className="mt-0.5 text-ds-xs text-ds-subtle">{label}</dt>
    </div>
  );
}

/** Three things you get, not three steps: numbering them 01-03 and boxing each
 *  one implied a sequence and added a card inside the card. */
function Benefit({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex gap-3">
      <Check size={18} strokeWidth={2.5} className="mt-0.5 shrink-0 text-ds-accent" aria-hidden="true" />
      <div>
        <h3 className="text-ds-sm font-semibold text-ds-fg">{title}</h3>
        <p className="mt-0.5 text-ds-xs leading-relaxed text-ds-muted">{body}</p>
      </div>
    </div>
  );
}

/** Fog along the bottom of the hero and a few bats, Halloween week only.
 *  Purely decorative: hidden from assistive tech, behind the copy, and still
 *  when the visitor prefers reduced motion. */
function HalloweenDressing() {
  return (
    <div className="halloween-dressing pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
      <div className="halloween-fog" />
      <svg className="halloween-bat halloween-bat--1" viewBox="0 0 64 28"><path d={BAT_PATH} /></svg>
      <svg className="halloween-bat halloween-bat--2" viewBox="0 0 64 28"><path d={BAT_PATH} /></svg>
      <svg className="halloween-bat halloween-bat--3" viewBox="0 0 64 28"><path d={BAT_PATH} /></svg>
    </div>
  );
}

const BAT_PATH =
  "M32 9c1.6-3 3.4-4 3.4-4l.6 3.2c4.8-4.6 13-6.4 20-3.8-3.4 1.6-5.2 4.4-5.4 7.6 3.2-.8 6.4-.2 9.4 1.6-5.4.4-9.6 3-11.8 7.4-2.4-2.6-6.6-3.6-10.2-2.2-1.8.8-3.2 2.4-4 4.2-.8-1.8-2.2-3.4-4-4.2-3.6-1.4-7.8-.4-10.2 2.2C16.6 17.6 12.4 15 7 14.6c3-1.8 6.2-2.4 9.4-1.6-.2-3.2-2-6-5.4-7.6 7-2.6 15.2-.8 20 3.8l.6-3.2S30.4 6 32 9Z";
