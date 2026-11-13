"use client";

import { Banknote, BarChart3, Check, Gem, Lock, MoonStar, Search, ShieldCheck, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import { EmptyState } from "@/components/EmptyState";
import { HomeFaq } from "@/components/home/HomeFaq";
import { HowItWorks } from "@/components/home/HowItWorks";
import { PredictionBoard } from "@/components/home/PredictionBoard";
import { DayLinks } from "@/components/home/DayLinks";
import type { DayCounts } from "@/lib/dayPages";
import { InternationalBreakNotice } from "@/components/home/InternationalBreakNotice";
import type { InternationalBreak } from "@/lib/internationalBreak";
import type { BoardRow } from "@/lib/predictionBoard";
import { RecordStrip } from "@/components/home/RecordStrip";
import { MatchCard } from "@/components/MatchCard";
import { NotificationFeed } from "@/components/NotificationFeed";
import { PickListSkeleton } from "@/components/Skeleton";
import { PaymentMethodChooser } from "@/components/pricing/PaymentMethodChooser";
import { PREMIUM_CARD, PREMIUM_CTA, PREMIUM_PLAN_KEY } from "@/components/pricing/planTone";
import { Predictor } from "@/components/predict/Predictor";
import { TodaysPrediction } from "@/components/predict/TodaysPrediction";
import { ReturnHook } from "@/components/retention/ReturnHook";
import { GuideInlineCard } from "@/components/guide/GuideInlineCard";
import { api, domesticLeagueCount, type Pick, type PicksHistoryResponse } from "@/lib/api";
import { formatNaira, planFrom, weekPassFrom, type PlanId, type PricingSnapshot } from "@/lib/pricing";
import {
  ANONYMOUS_PREDICTS_PER_DAY,
  FREE_PREDICTS_PER_DAY,
  TIER_INCLUDES,
  TIERS as TIER_CATALOG,
} from "@/lib/tiers";
import { SUPPORTED_LEAGUES, TRAINING_MATCHES, TRAINING_SPAN } from "@/lib/trackRecord";
import { usePricing } from "@/lib/usePricing";
import { useSession } from "@/lib/useSession";
import { useTier } from "@/lib/useTier";
import { displayPickTerms } from "@/lib/pickLabel";

// Tagline and button only. What each plan includes comes from TIERS in
// lib/tiers.ts, the list /pricing renders: this file kept its own copy, and
// when the cards gained combos, audits and the early pick alert the
// homepage, which most visitors see first, still listed the old three lines.
const PLAN_UI: Record<string, { tagline: string; cta: string }> = {
  free: { tagline: "Start here", cta: "Start Free" },
  silver: { tagline: "For a few more checks", cta: "Upgrade to Silver" },
  gold: { tagline: "For regular match research", cta: "Choose Gold" },
  diamond: { tagline: "For heavy daily use", cta: "Go Diamond" },
};

export default function HomeClient({ seedPick, seedPricing = null, seedHistory = null, board = [], intlBreak = null, dayCounts = null, halloween = false }: { seedPick?: Pick | null; seedPricing?: PricingSnapshot | null; seedHistory?: PicksHistoryResponse | null; board?: BoardRow[]; intlBreak?: InternationalBreak | null; dayCounts?: DayCounts | null; halloween?: boolean }) {
  const { user, loading: sessionLoading } = useSession();
  const signedIn = !sessionLoading && !!user;
  // Seeded from the server render, so the record strip and the latest
  // results are in the first paint. The client fetch is the fallback for a
  // server call that timed out.
  const seededSettled = seedHistory && !seedHistory.unavailable
    ? seedHistory.picks.filter((pick) => pick.correct !== null)
    : null;
  const [picks, setPicks] = useState<Pick[] | null>(seededSettled);
  const [history, setHistory] = useState<PicksHistoryResponse | null>(seedHistory);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [leagueCount, setLeagueCount] = useState(SUPPORTED_LEAGUES);
  const [competitionCount, setCompetitionCount] = useState(0);
  const tierState = useTier(signedIn ? user?.email : undefined);
  const pricing = usePricing(seedPricing);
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
    if (sessionLoading || seededSettled) return;
    api.picksHistory({ n: 10 })
      .then((result) => {
        setHistoryFailed(!!result.unavailable);
        if (!result.unavailable) setHistory(result);
        setPicks(result.picks.filter((pick) => pick.correct !== null));
      })
      .catch(() => {
        setHistoryFailed(true);
        setPicks([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed is fixed for the page's life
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

  const visibleSettledPicks = (picks ?? []).slice(0, 3);

  return (
    // Same full-page stadium scene as Picks, Predict and Pricing. The
    // homepage used to box its footballer photo in a dark hero on a plain
    // cream page (and on phones the player sat below the copy, so the box
    // read as solid black). The photo is now the page backdrop and every
    // section sits on it as a frosted card.
    <CinematicPageShell variant="home" maxWidthClassName="max-w-6xl" season={halloween ? "halloween" : undefined}>
      {/* Phones open on matches and numbers, the way a prediction site is
          expected to. The pitch below follows for anyone who wants it.
          Desktop keeps the hero first: its two-column first screen already
          shows a real pick beside the promise. */}
      {/* On an international break the board starts days ahead or is
          empty; say why first, at every width. */}
      {intlBreak && <InternationalBreakNotice info={intlBreak} className="mb-6" />}
      {board.length > 0 && (
        <div className="mb-6 md:hidden">
          <p className="mb-3 px-1 text-ds-xs leading-relaxed text-ds-muted">
            <b className="text-ds-fg">AI football predictions</b> for {leagueCount} leagues. Every pick
            we publish is graded in public, wins and losses.
          </p>
          <PredictionBoard rows={board} dayCounts={dayCounts} />
        </div>
      )}
      {/* Phones without a board (feed down) still get the day links. */}
      {board.length === 0 && <DayLinks counts={dayCounts} className="mb-6 md:hidden" />}
      {/* Desktop keeps the hero first, but opens with the day pages one
          click away: "football predictions today" was footer-only. */}
      <div className="mb-6 hidden md:flex md:items-center md:gap-4">
        <h2 className="shrink-0 font-display text-ds-lg font-bold text-ds-fg">Football predictions</h2>
        <DayLinks counts={dayCounts} className="flex-1" />
      </div>
      <section
        aria-label="BankerAI introduction"
        // No card of its own: the hero sat in a frosted card inside the
        // frosted page panel, over a cream scrim, and the stadium photo
        // behind all three was barely visible (rubric audit, 6 Nov 2026).
        className="home-hero relative isolate overflow-hidden rounded-xl px-1 py-4 sm:px-3 sm:py-6 md:px-5 md:py-8"
      >
        {halloween && <HalloweenDressing />}
        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)] lg:items-center lg:gap-10">
          <div className="hero-glow hero-rise min-w-0 max-w-2xl">
            {halloween && (
              <div className="mb-3 inline-flex items-center gap-1 rounded-ds-full border border-current px-2 py-1 text-ds-xs font-semibold uppercase tracking-wide text-ds-accent">
                <MoonStar size={13} strokeWidth={2} aria-hidden="true" />
                Halloween matchday
              </div>
            )}
            <div className="flex items-center gap-2 text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
              <span className="h-1.5 w-1.5 rounded-ds-full bg-ds-accent" aria-hidden="true" />
              Before you make your pick
            </div>

            {/* One title face across the site (Space Grotesk, as Picks and
                Pricing use), with the serif kept for two accent words. The
                whole H1 in serif made three families on one screen and left
                Home looking like a different site (rubric audit, 6 Nov 2026). */}
            <h1 className="mt-4 font-display text-[40px] font-bold leading-[1.04] tracking-[-0.03em] text-ds-fg md:text-[56px] lg:text-[52px]">
              Got a match in mind?
              <br />
              <span className="text-ds-muted">
                Let&apos;s check{" "}
                <span className="font-serif font-normal tracking-[-0.01em] text-ds-accent">the numbers.</span>
              </span>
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

            {/* The trust facts a Nigerian buyer looks for first, beside the
                promise rather than in the footer. */}
            <ul className="mt-6 flex flex-wrap gap-2 text-ds-xs text-ds-muted" aria-label="Why you can trust BankerAI">
              <TrustChip icon={<ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />}>Not a bookmaker</TrustChip>
              <TrustChip icon={<Lock size={14} strokeWidth={2} aria-hidden="true" />}>Payments by Paystack</TrustChip>
              <TrustChip icon={<BarChart3 size={14} strokeWidth={2} aria-hidden="true" />}>Every pick graded in public</TrustChip>
              <TrustChip>18+</TrustChip>
            </ul>
          </div>

          {/* A real published pick in the first screen, not a mock-up: it is
              server-rendered from today's committed slate and costs the
              visitor none of their free checks. */}
          <div className="hero-rise-late min-w-0 [&>section]:mb-0">
            <TodaysPrediction seed={seedPick} />
          </div>
        </div>
      </section>

      <div className="mt-6">
        <RecordStrip history={history} />
      </div>

      <HowItWorks leagueCount={leagueCount} />

      <div className="my-8 md:my-10">
        <GuideInlineCard />
      </div>

      <section
        className="my-8 md:my-10"
        aria-label="Match Predictor"
      >
        <div className="home-feature-panel relative z-10 mx-auto min-w-0 max-w-5xl rounded-ds-xl border p-4 shadow-ds-card sm:p-5">
          <Predictor compact />
        </div>
      </section>

      <ReturnHook identity={sessionLoading ? undefined : user?.email ?? null} />

      <section
        className="my-8 md:my-12"
        aria-label="Recent track record"
      >
        <div className="home-feature-panel relative z-10 rounded-ds-xl border p-5 sm:p-6 md:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">Nothing hidden</div>
            <h2 className="mt-2 flex items-center gap-2 font-display text-ds-xl font-bold text-ds-fg">
              <BarChart3 size={20} strokeWidth={2} aria-hidden="true" /> The latest settled picks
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
              <li className="inline-flex items-center gap-1 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-2"><Undo2 size={15} strokeWidth={2} aria-hidden="true" /> Cancel anytime</li>
              <li className="inline-flex items-center gap-1 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-2"><Banknote size={15} strokeWidth={2} aria-hidden="true" /> Prices in Nigerian Naira</li>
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
                <div key={tier.key} className={`relative flex w-[85%] shrink-0 snap-center flex-col rounded-ds-lg border bg-ds-raised p-5 transition-all sm:h-full sm:w-auto sm:p-6 ${tier.featured ? "border-ds-accent shadow-ds-glow ring-1 ring-ds-accent/30 lg:-translate-y-2" : tier.key === PREMIUM_PLAN_KEY ? `${PREMIUM_CARD} hover:border-ds-accent/70` : "border-ds-border hover:border-ds-border-strong"}`}>
                  {tier.featured && <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-ds-full bg-ds-accent px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-ds-accent-fg">Most popular</div>}
                  <div className={tier.featured ? "mt-2" : ""}>
                    <h3 className="flex items-center gap-2 font-display text-ds-lg font-bold text-ds-fg">
                      {tier.key === PREMIUM_PLAN_KEY && <Gem size={16} strokeWidth={2} aria-hidden="true" className="text-ds-accent" />}
                      {tier.label}
                    </h3>
                    <p className="mt-0.5 text-ds-xs text-ds-subtle">{ui.tagline}</p>
                  </div>

                  {/* Struck list price on its own reserved line, as on /pricing:
                      inline, Diamond's "/month" ran off the card. */}
                  <div className="mt-4 h-5 text-ds-sm leading-5 text-ds-subtle">
                    {pricing.available !== false && plan.discounted && <span className="line-through decoration-ds-subtle/60">{formatNaira(plan.list_price)}</span>}
                  </div>
                  <div className="flex items-baseline gap-2">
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

                  <div className="mt-4 inline-flex w-fit items-center gap-1 rounded-ds-sm border border-ds-border bg-ds-inset px-2 py-2 text-ds-xs font-semibold text-ds-fg">
                    <span className="h-1.5 w-1.5 rounded-full bg-ds-accent" aria-hidden="true" />
                    {tier.picks_per_day}
                  </div>

                  {TIER_INCLUDES[tier.key] && (
                    <p className="mt-4 text-ds-xs font-semibold text-ds-muted">{TIER_INCLUDES[tier.key]}</p>
                  )}
                  <ul className={`${TIER_INCLUDES[tier.key] ? "mt-2" : "mt-5"} flex-1 space-y-3 text-[13px] leading-snug text-ds-muted`}>
                    {tier.features.map((feature) => (
                      <li key={feature} className="relative pl-5">
                        <Check size={16} strokeWidth={2} aria-hidden="true" className="absolute left-0 top-[1px] text-ds-accent" />
                        {feature}
                      </li>
                    ))}
                  </ul>

                  <Link
                    href={tier.key === "free" ? "/login" : pricing.available === false ? "/pricing" : `/subscribe/${tier.key}`}
                    onClick={() => track("landing_plan_cta", { tier: tier.key })}
                    className={`mt-6 block w-full rounded-ds-md py-3 text-center text-ds-sm font-semibold transition-all ${tier.featured ? "border border-ds-accent bg-ds-accent text-ds-accent-fg hover:brightness-[1.08]" : tier.key === PREMIUM_PLAN_KEY ? PREMIUM_CTA : "border border-ds-border-strong text-ds-fg hover:border-ds-accent hover:bg-ds-hover"}`}
                  >
                    {pricing.available === false && tier.key !== "free" ? "See current price" : ui.cta}
                  </Link>
                </div>
              );
            })}
          </div>

          {pricing.available === false ? (
            <p className="mt-10 rounded-ds-lg border border-ds-warn/40 bg-ds-warn/10 p-4 text-ds-sm text-ds-muted" role="status">Current paid-plan prices are temporarily unavailable. We will not guess a price that could differ from checkout.</p>
          ) : (
            <PaymentMethodChooser
              plans={TIER_CATALOG.filter((tier) => tier.key !== "free").map((tier) => ({ key: tier.key, label: tier.label }))}
              defaultPlan={(TIER_CATALOG.find((tier) => tier.featured) ?? TIER_CATALOG[1]).key}
            />
          )}
        </section>
      )}

      <HomeFaq />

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

function TrustChip({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="inline-flex items-center gap-1 rounded-ds-full border border-ds-border bg-ds-raised/70 px-3 py-1.5">
      {icon}
      <span>{children}</span>
    </li>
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
