"use client";

import { Banknote, BarChart3, Check, Search, ShieldCheck, Target, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { AnimatedCount } from "@/components/AnimatedCount";
import { EmptyState } from "@/components/EmptyState";
import { MatchCard } from "@/components/MatchCard";
import { NotificationFeed } from "@/components/NotificationFeed";
import { PickListSkeleton } from "@/components/Skeleton";
import { PaymentMethodChooser } from "@/components/pricing/PaymentMethodChooser";
import { Predictor } from "@/components/predict/Predictor";
import { TodaysPrediction } from "@/components/predict/TodaysPrediction";
import { ReturnHook } from "@/components/retention/ReturnHook";
import { api, domesticLeagueCount, type Pick } from "@/lib/api";
import { formatNaira, planFrom, type PlanId } from "@/lib/pricing";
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

const PLAN_UI: Record<string, { tagline: string; cta: string; highlights: string[] }> = {
  free: {
    tagline: "Try the decision tools",
    cta: "Start Free",
    highlights: [
      `${FREE_PREDICTS_PER_DAY} Match Predictor analyses daily`,
      "3 published AI picks daily",
      "Plain-English reasons and fair odds",
      "Full public track record",
    ],
  },
  silver: {
    tagline: "For regular analysis",
    cta: "Upgrade to Silver",
    highlights: [
      "20 Match Predictor analyses daily",
      "10 published picks daily",
      "All prediction markets",
      "Accumulator builder up to 10 legs",
    ],
  },
  gold: {
    tagline: "Best value",
    cta: "Choose Gold",
    highlights: [
      "60 Match Predictor analyses daily",
      "25 published picks daily",
      "AI Coach — 30 questions daily",
      "Correlation-adjusted hit chance",
    ],
  },
  diamond: {
    tagline: "Maximum access",
    cta: "Go Diamond",
    highlights: [
      "Unlimited Match Predictor analyses",
      "40 published picks daily",
      "Top 5 daily performance report",
      "Everything in Gold",
    ],
  },
};

export default function HomeClient({ seedPick }: { seedPick?: Pick | null }) {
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
    <div className="mx-auto max-w-6xl px-4">
      <section
        aria-label="BankerAI introduction"
        className="relative isolate overflow-hidden rounded-ds-xl border border-white/10 bg-[#06111a] px-5 pt-8 shadow-ds-card sm:px-7 sm:pt-10 md:px-9 md:py-12"
      >
        <div className="landing-hero-picture absolute inset-0 -z-20" aria-hidden="true" />
        <div
          className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(3,8,13,0.99)_0%,rgba(3,8,13,0.96)_52%,rgba(3,8,13,0.56)_72%,rgba(3,8,13,0.16)_100%)] md:bg-[linear-gradient(90deg,rgba(3,8,13,0.98)_0%,rgba(3,8,13,0.90)_40%,rgba(3,8,13,0.36)_61%,rgba(3,8,13,0.08)_100%)]"
          aria-hidden="true"
        />
        <div className="relative grid md:min-h-[520px] md:grid-cols-[minmax(0,.92fr)_minmax(0,1.08fr)] md:items-center">
          <div className="hero-glow min-w-0 max-w-xl md:py-4">
            <div className="flex items-center gap-2 text-ds-xs font-medium uppercase tracking-wide text-white/70">
              <span className="h-1.5 w-1.5 rounded-ds-full bg-ds-accent" aria-hidden="true" />
              Your second opinion before kickoff
            </div>

            <h1 className="mt-4 font-serif text-[46px] font-normal leading-[1.02] tracking-[-0.02em] text-white md:text-[64px]">
              Pick any match.
              <br />
              <span className="text-white/72">See what the model sees.</span>
            </h1>

            <p className="mt-5 max-w-xl text-body-lg leading-relaxed text-white/80">
              Choose the teams. BankerAI shows probabilities, fair odds, supporting evidence and the
              biggest risks—so you can make your own decision instead of blindly following a tip.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#match-predictor-tool"
                onClick={() => track("landing_primary_cta", { signed_in: signedIn })}
                className="inline-flex min-h-[48px] items-center rounded-ds-md bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg shadow-ds-glow transition-[filter] hover:brightness-[1.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
              >
                {signedIn ? "Predict a match" : "Predict a match free"}
                <span className="ml-2" aria-hidden="true">↓</span>
              </a>
              <Link
                href="/track-record"
                onClick={() => track("landing_proof_cta", {})}
                className="inline-flex min-h-[48px] items-center rounded-ds-md border border-white/30 px-5 text-ds-sm font-semibold text-white transition-colors hover:border-ds-accent hover:bg-white/10"
              >
                See verified results
              </Link>
            </div>

            <p className="mt-3 text-ds-xs leading-relaxed text-white/65">
              {signedIn
                ? "Your plan allowance applies. Reopening the same fixture does not use another analysis."
                : `${ANONYMOUS_PREDICTS_PER_DAY} analyses without an account · ${FREE_PREDICTS_PER_DAY} daily with a free account · no card required · 18+`}
            </p>
          </div>

          <div className="min-h-[430px] md:min-h-[520px]" aria-hidden="true" />
        </div>
      </section>

      <section aria-label="Why people trust BankerAI" className="grid gap-6 border-b border-ds-border py-6 md:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] md:items-center md:py-8">
        <ul className="grid gap-2 text-body-sm text-ds-fg">
          <TrustCheck>Every published pick is stored before kickoff</TrustCheck>
          <TrustCheck>Wins and losses remain on the public record</TrustCheck>
          <TrustCheck>BankerAI informs your decision—it never places a bet</TrustCheck>
        </ul>

        <dl className="grid grid-cols-3 divide-x divide-ds-border border-y border-ds-border">
          <Metric value={String(leagueCount)} label="leagues covered" />
          <Metric value={`${Math.round(TRAINING_MATCHES / 1000)}k`} label="matches analysed" />
          <Metric
            value={signedIn ? (tierState.limit != null ? String(tierState.limit) : "—") : String(FREE_PREDICTS_PER_DAY)}
            label={signedIn ? "your analyses daily" : "free analyses daily"}
          />
        </dl>
      </section>

      <section className="py-8 md:py-10" aria-label="Match Predictor">
        <div className="mx-auto min-w-0 max-w-5xl rounded-ds-xl border border-ds-border bg-ds-raised p-4 shadow-ds-card sm:p-5">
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
            Why use Match Predictor?
          </div>
          <h2 className="mt-2 font-display text-ds-xl font-bold text-ds-fg">
            A second opinion—not a command
          </h2>
          <p className="mt-2 text-ds-sm leading-relaxed text-ds-muted">
            Start with the match you already care about. BankerAI helps you question your first
            instinct before you make a decision.
          </p>
          <div className="mt-6 grid gap-3">
            <Benefit number="01" title="Check your selection" body="Compare your view with the model's win, draw and loss probabilities." />
            <Benefit number="02" title="Understand the price" body="Use fair odds to judge whether the market price matches the model's probability." />
            <Benefit number="03" title="See what could go wrong" body="Read the evidence and risks instead of treating one confidence score as certainty." />
          </div>
        </div>
      </section>

      <section className="border-t border-ds-border py-12 md:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">Verifiable proof</div>
            <h2 className="mt-2 flex items-center gap-2 font-display text-ds-xl font-bold text-ds-fg">
              <BarChart3 size={20} strokeWidth={2} aria-hidden="true" /> Recent settled picks
            </h2>
            <p className="mt-2 max-w-xl text-ds-sm leading-relaxed text-ds-muted">
              Results come from the published ledger. Losses stay visible, and only settled picks count toward this sample.
            </p>
          </div>
          <Link href="/track-record" className="inline-flex min-h-11 items-center gap-2 text-ds-sm font-semibold text-ds-accent hover:underline">
            <Search size={16} strokeWidth={2} aria-hidden="true" /> See full track record
          </Link>
        </div>

        {picks === null ? (
          <div className="mt-7"><PickListSkeleton count={3} /></div>
        ) : historyFailed ? (
          <div className="mt-7">
            <EmptyState kind="general" title="The settled record is temporarily unavailable" subtitle="We could not load it, so no performance claim is shown. Open the Track Record to try again." />
          </div>
        ) : picks.length === 0 ? (
          <div className="mt-7">
            <EmptyState kind="picks" title="No settled picks yet" subtitle="Results appear here after published picks have kicked off and been graded." />
          </div>
        ) : (
          <NotificationFeed className="mt-7 space-y-3">
            <span className="inline-flex items-center gap-2 rounded-ds-full border border-ds-accent/35 bg-ds-accent/10 px-3 py-1.5 text-ds-xs font-bold text-ds-accent">
              <Target size={16} strokeWidth={2} aria-hidden="true" />
              <AnimatedCount value={correctCount} />/{picks.length} correct in this recent settled sample
            </span>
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
      </section>

      {showPricing && (
        <section className="border-t border-ds-border py-12 md:py-16">
          <div className="mx-auto max-w-2xl text-center">
            <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">Plans</div>
            <h2 className="mt-2 font-display text-ds-xl font-bold text-ds-fg">Start free. Upgrade when you need more analysis.</h2>
            <p className="mt-2 text-ds-sm leading-relaxed text-ds-muted">
              Every plan uses the same model. Paid plans increase Match Predictor access and unlock more published picks and decision tools.
            </p>
            {pricing.founding_open && (
              <p className="mt-4 inline-flex flex-wrap items-center justify-center gap-x-2 rounded-ds-lg border border-ds-accent/40 bg-ds-accent/10 px-4 py-2">
                <span className="rounded-ds-sm bg-ds-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent-fg">Founding members</span>
                <span className="text-ds-sm font-semibold text-ds-fg">Introductory rate for the first {pricing.cap.toLocaleString("en-NG")} members</span>
              </p>
            )}
          </div>

          <div className="mb-9 mt-6 flex flex-col items-center gap-3">
            <p className="max-w-xl text-center text-ds-sm leading-relaxed text-ds-muted">
              BankerAI provides AI-generated football insights, <b className="text-ds-fg">not betting services</b>.{" "}
              <Link href="/about" className="whitespace-nowrap text-ds-accent underline underline-offset-2">How it works →</Link>
            </p>
            <ul className="flex flex-wrap items-center justify-center gap-2 text-ds-xs text-ds-subtle">
              <li className="inline-flex items-center gap-1.5 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-1.5"><Undo2 size={15} strokeWidth={2} aria-hidden="true" /> Cancel anytime</li>
              <li className="inline-flex items-center gap-1.5 rounded-ds-full border border-ds-border bg-ds-raised px-3 py-1.5"><Banknote size={15} strokeWidth={2} aria-hidden="true" /> Prices in Nigerian Naira</li>
            </ul>
          </div>

          <div id="pricing" className="grid grid-cols-1 items-stretch gap-5 pt-5 sm:grid-cols-2 lg:grid-cols-4">
            {TIER_CATALOG.map((tier) => {
              const ui = PLAN_UI[tier.key];
              const plan = planFrom(pricing, tier.key as PlanId);
              return (
                <div key={tier.key} className={`relative flex h-full flex-col rounded-ds-lg border bg-ds-raised p-6 transition-all ${tier.featured ? "border-ds-accent shadow-ds-glow ring-1 ring-ds-accent/30 lg:-translate-y-2" : "border-ds-border hover:border-ds-border-strong"}`}>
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
                      <span className="w-fit rounded-ds-sm border border-ds-accent/40 bg-ds-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent">Founding −{plan.discount_pct}%</span>
                      <span className="text-[11px] leading-snug text-ds-subtle">Locked at this rate while subscribed</span>
                    </div>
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
          <h2 className="mt-3 font-display text-ds-xl font-bold text-ds-fg">Try the match you already have in mind</h2>
          <p className="mx-auto mt-2 max-w-xl text-ds-sm leading-relaxed text-ds-muted">Start with the evidence, compare it with your own view, and make your own decision.</p>
          <a href="#match-predictor-tool" className="mt-5 inline-flex min-h-[48px] items-center rounded-ds-md bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg shadow-ds-glow transition-[filter] hover:brightness-[1.08]">
            {signedIn ? "Choose another match" : "Predict a match free"}
          </a>
          <p className="mt-3 text-ds-xs text-ds-subtle">Informational analysis only. No guaranteed outcomes. 18+.</p>
        </div>
      </section>

      <p className="pb-10 text-center text-ds-xs text-ds-subtle">
        Trained on {TRAINING_MATCHES.toLocaleString()} matches, {TRAINING_SPAN} · {leagueCount} domestic leagues
        {competitionCount ? ` + ${competitionCount} European competitions` : ""}
      </p>
    </div>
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

function Benefit({ number, title, body }: { number: string; title: string; body: string }) {
  return (
    <div className="flex gap-3 rounded-ds-md border border-ds-border bg-ds-inset p-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-ds-sm bg-ds-accent text-ds-xs font-bold text-ds-accent-fg">{number}</span>
      <div>
        <h3 className="text-ds-sm font-semibold text-ds-fg">{title}</h3>
        <p className="mt-0.5 text-ds-xs leading-relaxed text-ds-muted">{body}</p>
      </div>
    </div>
  );
}
