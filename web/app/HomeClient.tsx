"use client";

import { BarChart3, ChevronRight, Lock, MoonStar, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import { PredictionBoard } from "@/components/home/PredictionBoard";
import { DayLinks } from "@/components/home/DayLinks";
import { BankerTeaser } from "@/components/BankerTeaser";
import type { BankerPick } from "@/lib/serverApi";
import type { DayCounts } from "@/lib/dayPages";
import { InternationalBreakNotice } from "@/components/home/InternationalBreakNotice";
import type { InternationalBreak } from "@/lib/internationalBreak";
import type { BoardRow } from "@/lib/predictionBoard";
import { RecordStrip } from "@/components/home/RecordStrip";
import { StickyCheckBar } from "@/components/home/StickyCheckBar";
import { Predictor } from "@/components/predict/Predictor";
import { TodaysPrediction } from "@/components/predict/TodaysPrediction";
import { ReturnHook } from "@/components/retention/ReturnHook";
import { GuideInlineCard } from "@/components/guide/GuideInlineCard";
import { api, domesticLeagueCount, type Pick, type PicksHistoryResponse } from "@/lib/api";
import { ANONYMOUS_PREDICTS_PER_DAY, FREE_PREDICTS_PER_DAY } from "@/lib/tiers";
import { SUPPORTED_LEAGUES, TRAINING_MATCHES, TRAINING_SPAN } from "@/lib/trackRecord";
import { useSession } from "@/lib/useSession";
import { useTier } from "@/lib/useTier";

export default function HomeClient({ seedPick, seedHistory = null, board = [], intlBreak = null, dayCounts = null, banker = null, halloween = false }: { seedPick?: Pick | null; seedHistory?: PicksHistoryResponse | null; board?: BoardRow[]; intlBreak?: InternationalBreak | null; dayCounts?: DayCounts | null; banker?: BankerPick | null; halloween?: boolean }) {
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
  const landingLogged = useRef(false);

  const isPaidMember =
    tierState.tier === "silver" || tierState.tier === "gold" || tierState.tier === "diamond";
  const tierKnown = !tierState.loading && !tierState.failed && tierState.tier !== null;
  const showPlans = !signedIn || (tierKnown && !isPaidMember);

  useEffect(() => {
    if (sessionLoading || landingLogged.current) return;
    landingLogged.current = true;
    track("landing_view", { anonymous: !signedIn });
  }, [sessionLoading, signedIn]);

  useEffect(() => {
    if (sessionLoading || seededSettled) return;
    api.picksHistory({ n: 30 })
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

  return (
    // Same full-page stadium scene as Picks, Predict and Pricing. The
    // homepage used to box its footballer photo in a dark hero on a plain
    // cream page (and on phones the player sat below the copy, so the box
    // read as solid black). The photo is now the page backdrop and every
    // section sits on it as a frosted card.
    <CinematicPageShell variant="home" maxWidthClassName="max-w-6xl" season={halloween ? "halloween" : undefined}>
      {/* Order (owner, 24 Dec 2026): one sentence and the button, then matches,
          one pick, the record and the Match Predictor. The page was 15 phone
          screens long; plans, payment methods and questions live on /pricing. */}
      {/* On an international break the board starts days ahead or is
          empty; say why first, at every width. */}
      {intlBreak && <InternationalBreakNotice info={intlBreak} className="mb-6" />}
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
        <div className="relative grid gap-7 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)] lg:items-center lg:gap-10">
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
            <h1 className="mt-3 font-display text-[32px] font-bold leading-[1.06] tracking-[-0.03em] text-ds-fg md:mt-4 md:text-[56px] lg:text-[52px]">
              Got a match in mind?
              <br />
              <span className="text-ds-muted">
                Let&apos;s check{" "}
                <span className="font-serif font-normal tracking-[-0.01em] text-ds-accent">the numbers.</span>
              </span>
            </h1>

            <p className="mt-3 max-w-xl text-ds-base leading-relaxed text-ds-muted md:mt-5 md:text-body-lg">
              AI football predictions for {leagueCount} leagues: the chance of each result, the fair
              odds and what could go wrong.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3 md:mt-7">
              <a
                id="home-hero-cta"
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
                promise rather than in the footer. Phones get the matches
                sooner instead: the line above already says no card and 18+. */}
            <ul className="mt-6 hidden flex-wrap gap-2 text-ds-xs text-ds-muted sm:flex" aria-label="Why you can trust BankerAI">
              <TrustChip icon={<ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />}>Not a bookmaker</TrustChip>
              <TrustChip icon={<Lock size={14} strokeWidth={2} aria-hidden="true" />}>Payments by Paystack</TrustChip>
              <TrustChip icon={<BarChart3 size={14} strokeWidth={2} aria-hidden="true" />}>Every pick graded in public</TrustChip>
              <TrustChip>18+</TrustChip>
            </ul>
          </div>

          {/* Phones only: at desktop width the pick sits beside the promise.
              Without a board (feed down) phones still get the day links. */}
          <div className="min-w-0 md:hidden">
            {board.length > 0
              ? <PredictionBoard rows={board} dayCounts={dayCounts} />
              : <DayLinks counts={dayCounts} />}
          </div>

          {/* A real published pick in the first screen, not a mock-up: it is
              server-rendered from today's committed slate and costs the
              visitor none of their free checks. */}
          <div className="hero-rise-late min-w-0 [&>section]:mb-0">
            <TodaysPrediction seed={seedPick} />
          </div>
        </div>
      </section>

      <BankerTeaser banker={banker} className="mt-6" />

      <div className="mt-6">
        {/* The latest results live inside the record block now; they were a
            separate section a phone screen further down, telling the same
            record twice. */}
        <RecordStrip history={history} recent={historyFailed ? undefined : picks ?? undefined} />
      </div>

      {/* The five-step setup list is for people with an account: a first-time
          visitor met "0 of 5 done" before trying anything. */}
      {signedIn && (
        <div className="my-8 md:my-10">
          <GuideInlineCard />
        </div>
      )}

      <section
        className="my-8 md:my-10"
        aria-label="Match Predictor"
      >
        <div className="home-feature-panel relative z-10 mx-auto min-w-0 max-w-5xl rounded-ds-xl border p-4 shadow-ds-card sm:p-5">
          <Predictor compact />
        </div>
      </section>

      <ReturnHook identity={sessionLoading ? undefined : user?.email ?? null} />

      {/* id="pricing": old links to /#pricing still land on the way to plans. */}
      <nav id="pricing" aria-label="Plans and help" className="mb-8 scroll-mt-24 overflow-hidden rounded-ds-lg border border-ds-border bg-ds-raised">
        <ul className="divide-y divide-ds-border">
          {showPlans && (
            <MoreLink href="/pricing" title="Plans and prices" detail="Use it free. Pay only when you need more." />
          )}
          <MoreLink href="/pricing#questions" title="Before you start" detail="Is it a bookmaker? How do I pay? Can I cancel?" />
          <MoreLink href="/about" title="How it works" detail="What the model does, and what it cannot do." />
        </ul>
      </nav>

      <p className="pb-3 text-center text-ds-xs text-ds-subtle">
        Informational analysis only. No guaranteed outcomes. 18+.
      </p>
      <p className="pb-10 text-center text-ds-xs text-ds-subtle">
        Trained on {TRAINING_MATCHES.toLocaleString()} matches, {TRAINING_SPAN} · {leagueCount} domestic leagues
        {competitionCount ? ` + ${competitionCount} European competitions` : ""}
      </p>
      <StickyCheckBar signedIn={signedIn} />
    </CinematicPageShell>
  );
}

function MoreLink({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-ds-hover">
        <span className="min-w-0 flex-1">
          <span className="block text-ds-sm font-semibold text-ds-fg">{title}</span>
          <span className="block text-ds-xs text-ds-muted">{detail}</span>
        </span>
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ds-subtle" />
      </Link>
    </li>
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
