"use client";

import { AlertTriangle, Calendar, ChevronDown, Gem, Lightbulb, Lock, MessageCircle, RefreshCw, Settings, Ticket } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api, type Pick } from "@/lib/api";
import { usePreferences } from "@/lib/usePreferences";
import { formatFixtureDate, matchesFixtureDateFilter } from "@/lib/format";
import { FixtureDateFilter, useFixtureDateFilter } from "@/components/FixtureDateFilter";
import {
  accumulatorPickKey, buildAccumulatorTiers, formatDiamondLabSlipForShare, formatSlipForShare,
  selectBankers, compareLegCounts, lockedPickFitsTier, targetMissRatio,
  BANKER_THRESHOLD, RISK_TIERS, TIER_CONFIG, TARGET_TOLERANCE,
  type AccumulatorSlip, type AccumulatorTiers,
} from "@/lib/accumulator";
import type { RiskTolerance } from "@/lib/preferences";
import { TeamLogo } from "@/components/TeamLogo";
import { SlipAuditButton } from "@/components/SlipAuditButton";
import { AccaExplainer } from "@/components/accumulator/AccaExplainer";
import { LiveCoverageCard } from "@/components/picks/LiveCoverageCard";
import { SectionHeader } from "@/components/more/primitives";
import { useSession } from "@/lib/useSession";
import { useTier } from "@/lib/useTier";
import { SaveSlipButton, SavedSlipsRecord } from "@/components/accumulator/SaveSlip";
import { ManualAccumulatorBuilder } from "@/components/accumulator/ManualAccumulatorBuilder";
import type { SlipsResponse } from "@/lib/api";
import { planFrom, formatMonthly } from "@/lib/pricing";
import { usePricing } from "@/lib/usePricing";
import { decisionFromPick, decisionFromSearch, decisionHref, fixtureKey, type DecisionContext } from "@/lib/decision";
import { AskCoachButton } from "@/components/AskCoachButton";
import { Button } from "@/components/ui/Button";
import { ScrollChips } from "@/components/ui";
import { displayPickTerms } from "@/lib/pickLabel";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import { PickReading } from "@/components/picks/PickReading";
import { builderPreferences, widenedFeedNote, type WidenedFeed } from "../../../shared/widenedFeed";
import { LeagueRecordLine, LeagueRecordNote } from "@/components/picks/LeagueRecordLine";
import { ChanceBadge } from "@/components/picks/ChanceBadge";
import { SlipChance } from "@/components/accumulator/SlipChance";

const LEG_OPTIONS = [2, 3, 5, 7, 10];

type TabKey = RiskTolerance | "manual" | "lab";

const DIAMOND_LEG_OPTIONS = [5, 8, 10, 15] as const;

const TIER_META: { key: RiskTolerance; label: string; emoji: string; desc: string }[] = [
  { key: "aggressive", label: "Go big",   emoji: "", desc: "20-100x payouts. High risk, high reward." },
  { key: "balanced",   label: "Balanced", emoji: "", desc: "5-20x payouts. Solid picks, decent odds." },
  { key: "safe",       label: "Safest",   emoji: "", desc: "1.5-4x payouts. Highest-probability legs in the narrowest odds band." },
];

export default function AccumulatorPage() {
  const [pool, setPool] = useState<Pick[]>([]);
  const pricing = usePricing();
  const [numLegs, setNumLegs] = useState(3);
  const [stake, setStake] = useState(1000);
  const [customOdds, setCustomOdds] = useState<number | null>(null);
  // What the reader has typed, kept apart from the parsed target. The field
  // was `value={customOdds}` fed by parseFloat on every keystroke, so "1."
  // snapped back to "1" and a decimal could not be typed, and anything under
  // 2 silently became a target the builder then could not meet.
  const [oddsDraft, setOddsDraft] = useState("");
  const clearTarget = () => { setCustomOdds(null); setOddsDraft(""); };
  const [loading, setLoading] = useState(true);
  const [poolError, setPoolError] = useState(false);
  const [widened, setWidened] = useState<WidenedFeed>(null);
  const [poolAttempt, setPoolAttempt] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("balanced");
  const [incomingDecision, setIncomingDecision] = useState<DecisionContext | null>(null);
  const [lockedPicks, setLockedPicks] = useState<Pick[]>([]);
  const [excludedPickKeys, setExcludedPickKeys] = useState<Set<string>>(new Set());
  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);
  // null = tier fetch still in-flight for a signed-in user. Anything else
  // (including "waitlist") = we've resolved and can safely gate on it.
  // Starting at "waitlist" caused a Diamond user to see the paywall for
  // ~200ms until /me resolved — a hard refresh 'fixed' it because by then
  // the fetch had a chance to run before the paywall JSX rendered.

  // Same trap as the picks page: a null user during session restore is not a
  // logged-out user. Fetching the pool early sends no email and returns the
  // free-tier slate, so a paid user's accumulator was built from 3 picks.
  const { user, loading: sessionLoading } = useSession();
  const preferenceState = usePreferences(
    sessionLoading ? undefined : (user?.email ?? null),
  );
  const [savedSlips, setSavedSlips] = useState<SlipsResponse | null>(null);
  const refreshSlips = useCallback(() => {
    if (!user?.email) return;
    const em = user.email;
    api.slips(user.email).then(setSavedSlips).catch(() => {});
  }, [user?.email]);

  useEffect(() => {
    // Use the diverse-pool endpoint instead of /picks. /picks sorts by
    // confidence, so its top-N is banker-only — the "Go big" tier can never
    // fill because there are no high-odds picks. /picks/pool mixes bankers
    // (for Safe/Balanced) with high-odds picks (for Go big).
    if (sessionLoading || !preferenceState.ready) return;
    refreshSlips();
    api.picksPool({ mode: "upcoming", email: user?.email })
      .then((r) => { setPool(r.picks); setWidened(r.preferences_widened ?? null); setPoolError(false); })
      // A failed request is not an empty day. It set an empty pool, and the
      // page said "Model may not be running" either way, so a quiet morning
      // and a dead API looked the same (CLAUDE.md: never swallow upstream).
      .catch(() => { setPool([]); setPoolError(true); })
      .finally(() => setLoading(false));
  }, [user?.email, sessionLoading, preferenceState.ready, poolAttempt]);

  // Tier comes from the shared hook, which distinguishes "still loading" and
  // "lookup failed" from "not entitled". This page ran its own /me fetch into
  // a `useState<string|null>(null)`, so userTier was null until the request
  // came back — and `isDiamond = userTier === "diamond"` was therefore FALSE
  // on first paint. A Diamond subscriber opening the Lab tab was told to
  // "Upgrade to Diamond · ₦10,000/mo" for the price they had already paid.
  //
  // Worse on failure: if /me errored the state stayed null for ever, so the
  // upsell was permanent rather than momentary.
  const tierState = useTier(user?.email);
  const userTier = tierState.tier;
  const tierPending = sessionLoading || tierState.loading;
  const tierUnknown = tierState.failed;

  const isDiamond = userTier === "diamond";
  const isPaidTier = userTier === "silver" || userTier === "gold" || userTier === "diamond";
  const isAnonymous = !user?.email;
  // For signed-in users, wait for /me to resolve before deciding to gate.
  // Anonymous users lock immediately (no fetch pending).
  const tierResolved = isAnonymous || userTier !== null;
  const isLocked = tierResolved && (isAnonymous || !isPaidTier);

  const [dateFilter, setDateFilter] = useFixtureDateFilter("all");

  useEffect(() => {
    setIncomingDecision(decisionFromSearch(new URLSearchParams(window.location.search)));
  }, []);

  useEffect(() => {
    if (!incomingDecision || pool.length === 0) return;
    const match = pool.find((pick) =>
      fixtureKey(pick) === fixtureKey(incomingDecision)
      && (!incomingDecision.pickLabel || pick.pick_label === incomingDecision.pickLabel),
    );
    if (match) {
      setLockedPicks([match]);
      setDateFilter("all");
      setHandoffMessage(null);
    } else {
      setLockedPicks([]);
      setHandoffMessage(
        "That selection is not in the current audited accumulator pool, so it was not inserted into a slip.",
      );
    }
  }, [incomingDecision, pool, setDateFilter]);

  // Apply the user's date-window filter to the pool BEFORE slip building /
  // bankers ranking so every downstream card respects the choice.
  const filteredPool = useMemo(
    () => pool.filter((p) =>
      matchesFixtureDateFilter(p.date, dateFilter)
      && !excludedPickKeys.has(accumulatorPickKey(p)),
    ),
    [pool, dateFilter, excludedPickKeys],
  );

  // A slip needs one leg per MATCH: pickLegs refuses two legs from the same
  // fixture because they're correlated. So the number that decides whether a
  // slip is buildable is distinct fixtures, not picks — five picks spread over
  // one match cannot make a two-leg slip, which is exactly what "5 today but
  // can't build 2 legs" looked like from outside.
  const distinctFixtures = useMemo(
    () => new Set(filteredPool.map((p) => `${p.league}|${p.home}|${p.away}`)).size,
    [filteredPool],
  );

  const dateFilterCounts = useMemo(() => ({
    today:    pool.filter((p) => matchesFixtureDateFilter(p.date, "today")).length,
    tomorrow: pool.filter((p) => matchesFixtureDateFilter(p.date, "tomorrow")).length,
    weekend:  pool.filter((p) => matchesFixtureDateFilter(p.date, "weekend")).length,
    all:      pool.length,
  }), [pool]);

  const prefs = useMemo(
    () => builderPreferences(preferenceState.preferences, widened),
    [preferenceState.preferences, widened],
  );
  useEffect(() => {
    if (preferenceState.ready) setActiveTab(prefs.risk_tolerance);
  }, [preferenceState.ready, prefs.risk_tolerance]);
  const tiers: AccumulatorTiers = useMemo(() => {
    if (filteredPool.length === 0) return { aggressive: [], balanced: [], safe: [] };
    return buildAccumulatorTiers(
      filteredPool,
      { num_legs: numLegs, target_odds: customOdds || undefined, risk: prefs.risk_tolerance },
      prefs,
      lockedPicks,
    );
  }, [filteredPool, numLegs, customOdds, prefs, lockedPicks]);

  const activeSlips = activeTab === "lab" || activeTab === "manual" ? [] : tiers[activeTab];

  // A target the slips do not meet has to be said out loud. The page used to
  // show "Aiming for 10.0x" above 3.3x slips with no word that the target had
  // been dropped, so the reader took them for 10x slips.
  const targetNotice = useMemo(() => {
    if (!customOdds || activeTab === "lab" || activeTab === "manual" || activeSlips.length === 0) return null;
    const closest = activeSlips.reduce(
      (best, s) => (targetMissRatio(s.total_odds, customOdds) < targetMissRatio(best, customOdds) ? s.total_odds : best),
      activeSlips[0].total_odds,
    );
    if (targetMissRatio(closest, customOdds) <= TARGET_TOLERANCE) return null;
    const cfg = TIER_CONFIG[activeTab];
    const eligible = filteredPool.filter(
      (p) => p.pick_prob >= cfg.floor && p.fair_odds >= cfg.minOdds && p.fair_odds <= cfg.maxOdds,
    );
    const longestLeg = eligible.length ? Math.max(...eligible.map((p) => p.fair_odds)) : null;

    // Suggest only a combination the builder actually reaches. An estimate
    // from prices alone ignores the one-per-match, market and league limits:
    // on 21 Nov it said "Try 5 legs" for 10x and five real legs made 8.47x.
    // So build each offered size, this tier first, then the other tiers.
    const tierOrder: RiskTolerance[] = [activeTab, ...RISK_TIERS.map((t) => t.key).filter((k) => k !== activeTab)];
    const sizes = [...LEG_OPTIONS].sort((a, b) => Math.abs(a - numLegs) - Math.abs(b - numLegs));
    const built = new Map<number, AccumulatorTiers>();
    let suggestion: { legs: number; tier: RiskTolerance } | null = null;
    outer: for (const tier of tierOrder) {
      for (const n of sizes) {
        if (tier === activeTab && n === numLegs) continue;
        let result = built.get(n);
        if (!result) {
          result = buildAccumulatorTiers(
            filteredPool,
            { num_legs: n, target_odds: customOdds, risk: prefs.risk_tolerance },
            prefs,
            lockedPicks,
          );
          built.set(n, result);
        }
        if (result[tier].some((slip) => targetMissRatio(slip.total_odds, customOdds) <= TARGET_TOLERANCE)) {
          suggestion = { legs: n, tier };
          break outer;
        }
      }
    }
    return { closest, longestLeg, suggestion };
  }, [customOdds, activeTab, activeSlips, filteredPool, numLegs, prefs, lockedPicks]);
  const totalSlips = tiers.aggressive.length + tiers.balanced.length + tiers.safe.length;

  useEffect(() => {
    if (lockedPicks.length === 0 || activeTab === "lab" || activeTab === "manual" || tiers[activeTab].length > 0) return;
    const next = RISK_TIERS.find((row) => tiers[row.key].length > 0);
    if (next) setActiveTab(next.key);
  }, [activeTab, lockedPicks, tiers]);

  const bankers = useMemo(() => selectBankers(filteredPool, 6), [filteredPool]);

  // Smart hint uses the top slip of the currently-viewed tier (not applicable for the lab).
  const smartHint = useMemo(
    () => activeTab === "lab" || activeTab === "manual" ? null : compareLegCounts(activeSlips[0] || null, numLegs),
    [activeSlips, numLegs, activeTab],
  );

  async function copyToClipboard(slip: AccumulatorSlip, id: string) {
    try {
      await navigator.clipboard.writeText(formatSlipForShare(slip));
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch { /* ignore */ }
  }

  return (
    <CinematicPageShell variant="accumulator" contentClassName="space-y-8">
      {/* Members came here to build: a one-line header, then the controls.
          The full hero, the coverage card and the top-selections preview are
          for readers deciding whether to pay; above the builder they pushed
          its controls ~3,300px down a phone (audit, 3 Nov 2026). */}
      {!isLocked && tierResolved ? (
        <header>
          <h1 className="font-display text-h2 font-extrabold leading-tight text-ink-primary">Accumulator Builder</h1>
          <p className="mt-1 text-body-sm leading-relaxed text-ink-secondary">
            Pick the legs and stake, review the figures, then confirm live prices on your betting platform.
          </p>
        </header>
      ) : (
      <header className="relative overflow-hidden rounded-3xl border border-gold/25 bg-gradient-to-br from-gold/10 via-surface-raised to-surface-hover p-5 shadow-xl">
        <div className="absolute -top-16 -right-12 w-52 h-52 rounded-full bg-gold opacity-15 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -bottom-20 -left-10 w-52 h-52 rounded-full bg-ng-green opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="relative flex items-start gap-4">
          <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-gold to-amber-500 grid place-items-center text-white text-2xl shadow-glow-gold"><Ticket size={16} strokeWidth={2} aria-hidden="true" /></div>
          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-gold/40 bg-gold/15 text-ds-warn text-[10px] font-bold uppercase tracking-widest mb-2">
              Naija-first · up to 5 slips per tier
            </div>
            <h1 className="font-display text-h1 font-extrabold text-ink-primary leading-tight">
              Accumulator Builder
            </h1>
            <p className="text-body-sm text-ink-secondary mt-2 leading-relaxed max-w-2xl">
              Three risk tiers — <b className="text-ink-primary">Go big</b>, <b className="text-ink-primary">Balanced</b>,
              <b className="text-ink-primary"> Safest</b> — or choose every match yourself. Review the figures, copy the selections,
              and confirm the live prices on your betting platform.
            </p>
          </div>
        </div>
        {/* Highlight strip */}
        {/* One row per stat on phones: three ~95px columns truncated every
            value ("Safe · Bala…", "Choose ev…", "Accumulat…"). */}
        {/* Hidden on phones: the paragraph above already names all three
            modes, and the strip pushed the first pick below the fold. */}
        <div className="relative mt-4 pt-4 border-t border-outline-subtle/60 hidden sm:grid sm:grid-cols-3 sm:gap-3">
          <MiniStat label="Quick Build" value="Safe · Balanced · Go big" />
          <MiniStat label="Manual mode" value="Choose every leg" />
          <MiniStat label="Diamond only" value="Accumulator Lab" />
        </div>
      </header>
      )}

      {(lockedPicks.length > 0 || handoffMessage) && (
        <section className="card p-4" aria-live="polite">
          {lockedPicks.length > 0 ? (
            <div className="space-y-3">
              <div>
                <div className="text-caption uppercase tracking-widest text-ds-accent font-semibold">Locked selections</div>
                <div className="text-caption text-ink-tertiary mt-1">
                  Every available slip includes these audited pool selections and still respects its risk tier.
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {lockedPicks.map((pick) => (
                  <button
                    key={accumulatorPickKey(pick)}
                    type="button"
                    onClick={() => setLockedPicks((rows) => rows.filter((row) => row !== pick))}
                    className="min-h-11 rounded-ds-md border border-ds-border-strong px-3 text-left text-ds-sm text-ds-fg hover:border-danger"
                    aria-label={`Unlock ${displayPickTerms(pick).selection}`}
                  >
                    {pick.home} v {pick.away} · {displayPickTerms(pick).selection} <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p role="alert" className="text-body-sm text-ds-warn">{handoffMessage}</p>
          )}
        </section>
      )}

      {excludedPickKeys.size > 0 && (
        <section className="card p-4 flex flex-wrap items-center justify-between gap-3" aria-live="polite">
          <p className="text-body-sm text-ink-secondary">
            Rebuilding without {excludedPickKeys.size} replaced {excludedPickKeys.size === 1 ? "leg" : "legs"}.
          </p>
          <Button type="button" size="sm" variant="secondary" onClick={() => setExcludedPickKeys(new Set())}>
            Restore replaced legs
          </Button>
        </section>
      )}

      {pool.length > 0 && widenedFeedNote(widened) && (
        <p data-widened-feed className="rounded-ds-md border border-ds-border bg-ds-raised px-3 py-2 text-caption text-ink-secondary">
          {widenedFeedNote(widened)}{" "}
          <Link href="/settings" className="text-ds-accent underline underline-offset-2">Change your favourites</Link>
        </p>
      )}

      {pool.length > 0 && (
        <section className="card p-4">
          <div className="text-caption text-ink-tertiary mb-2 font-semibold uppercase tracking-widest">
            <Calendar size={16} strokeWidth={2} aria-hidden="true" /> When are you betting?
          </div>
          <FixtureDateFilter
            value={dateFilter}
            onChange={setDateFilter}
            counts={dateFilterCounts}
          />
        </section>
      )}

      {/* Bankers of the week — feature #4. A preview for readers without the
          builder; members get the same selections inside their slips. */}
      {isLocked && bankers.length > 0 && (
        <section className="card p-6 border-ng-green/40">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <div className="text-caption text-ds-accent font-bold tracking-widest uppercase">
                HIGHEST ESTIMATED CHANCE
              </div>
              <div className="font-display text-h2 font-semibold text-ink-primary mt-1">
                {bankers.length === 1
                  ? "The model's highest-probability selection"
                  : `The model's ${bankers.length} highest-probability selections`}
              </div>
            </div>
            <div className="text-caption text-ink-tertiary">
              All at or above {Math.round(BANKER_THRESHOLD * 100)}% model probability. A pick at that level still loses roughly one time in four.
            </div>
          </div>
          {/* grid-cols-1 + min-w-0, not a bare `grid`: an implicit column is
              sized to its widest content, so "FC Rapid Bucuresti" pushed both
              cards 56px past a 375px screen and clipped the price (24 Nov 2026). */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {bankers.map((b) => (
              <div key={`${b.league}-${b.home}-${b.away}`} className="min-w-0 bg-surface-base border border-outline-subtle rounded-lg p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-ink-tertiary">
                  <span aria-hidden="true">{b.flag}</span>
                  <span className="min-w-0">{b.league_name}</span>
                  {b.date && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-ds-accent font-semibold">
                        {formatFixtureDate(b.date)}
                      </span>
                    </>
                  )}
                  {displayPickTerms(b).market && (
                    <span className="ml-auto text-[10px] uppercase tracking-widest bg-surface-hover border border-outline-subtle text-ink-secondary px-2 py-0.5 rounded-full">
                      {displayPickTerms(b).market}
                    </span>
                  )}
                </div>
                <LeagueRecordLine league={b.league} name={b.league_name} className="mt-1" />
                <div className="mt-2 space-y-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <TeamLogo team={b.home} size={24} />
                    <span className="min-w-0 truncate font-semibold text-body-sm text-ink-primary">{b.home}</span>
                  </div>
                  <div className="flex min-w-0 items-center gap-2">
                    <TeamLogo team={b.away} size={24} />
                    <span className="min-w-0 truncate font-semibold text-body-sm text-ink-primary">{b.away}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-outline-subtle">
                  <div className="min-w-0 text-body-sm text-ink-primary font-semibold [overflow-wrap:anywhere]">
                    {displayPickTerms(b).selection}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-caption bg-ng-green/15 text-ds-accent border border-ng-green/30 px-2 py-0.5 rounded-full font-bold">
                      {Math.round(b.pick_prob * 100)}%
                    </span>
                    {/* "Fair", not "@": this is 1 / the model's chance, not a
                        bookmaker quote, and "@ 1.18" read as one. */}
                    <span className="text-caption bg-gold/15 text-ds-warn border border-gold/30 px-2 py-0.5 rounded-full font-bold tabular-nums">
                      Fair {b.fair_odds.toFixed(2)}
                    </span>
                  </div>
                </div>
                <PickReading probability={b.pick_prob} fairOdds={b.fair_odds} compact className="mt-2" />
              </div>
            ))}
          </div>
          <LeagueRecordNote className="mt-3" />
          {/* The way in sat ~2,750px down a phone, under the explainer. A
              short one here, where the reader has just seen what the builder
              works from; the full gate below stays. */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-outline-subtle pt-4">
            <p className="text-body-sm text-ink-secondary">
              Build a slip from these and the rest of today&apos;s pool.
            </p>
            <Link
              href={isAnonymous ? "/signup?next=/subscribe/silver" : "/subscribe/silver"}
              className="inline-flex min-h-11 items-center rounded-lg bg-gradient-brand px-4 text-body-sm font-semibold text-white shadow-glow-brand hover:brightness-110"
            >
              Build with Silver
              {pricing.available === false ? "" : ` · ${formatMonthly(planFrom(pricing, "silver").price)}`}
            </Link>
          </div>
        </section>
      )}

      {isLocked && <LiveCoverageCard />}

      {/* Risk framing renders for everyone, above the paywall.
          It was briefly inside the {!isLocked} branch, which hid the
          compounding warning from exactly the people deciding whether to pay
          for the builder — the worst possible audience to hide it from. */}
      {/* Members see the risk in the summary line and can open the full
          explainer; everyone else gets it open, above the paywall. */}
      {isLocked || !tierResolved ? (
        <AccaExplainer />
      ) : (
        <details className="card group/explain p-4">
          <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-3 text-body-sm text-ink-secondary">
            <span>
              <b className="text-ink-primary">Every leg has to win.</b> Five 85% legs all land only 44% of the time.
            </span>
            <ChevronDown size={16} className="shrink-0 transition-transform duration-ds group-open/explain:rotate-180" aria-hidden="true" />
          </summary>
          <div className="pt-3"><AccaExplainer /></div>
        </details>
      )}

      {/* Paywall gate — Silver+ only. Bankers preview above stays visible so
          users can see what the tool would give them, but the slip builder
          + Diamond Lab + copy-to-clipboard actions are locked. */}
      {isLocked && (
        <section className="card p-8 border-2 border-dashed border-ng-green/50 bg-gradient-glow text-center space-y-4">
          <div className="text-6xl"><Lock size={16} strokeWidth={2} aria-hidden="true" /></div>
          <h2 className="font-display text-h1 font-bold text-ink-primary">
            {isAnonymous ? "Sign in to build accumulators" : "Upgrade to unlock the builder"}
          </h2>
          <p className="text-ink-secondary text-body-sm max-w-lg mx-auto leading-relaxed">
            {isAnonymous ? (
              <>The accumulator builder is a paid feature. Sign in to your account, then upgrade to <b className="text-ink-primary">Silver</b> ({pricing.available === false ? "see current price" : formatMonthly(planFrom(pricing, "silver").price)}) or higher to build up to 10-leg slips automatically or choose every match yourself.</>
            ) : (
              <>You're on the <b className="text-ink-primary">Free</b> tier. Upgrade to <b className="text-ink-primary">Silver</b> for Quick Build, target-odds mode, Build Your Own and copy-to-WhatsApp.</>
            )}
          </p>
          <div className="pt-2 flex flex-wrap gap-2 justify-center">
            {isAnonymous ? (
              <Link href="/login" className="bg-gradient-brand text-white font-semibold px-5 py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all">
                Sign in
              </Link>
            ) : (
              <Link href="/subscribe/silver" className="bg-gradient-brand text-white font-semibold px-5 py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all">
                Upgrade to Silver · {pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "silver").price)}
              </Link>
            )}
            <Link href="/pricing" className="border border-outline-strong text-ink-primary font-semibold px-5 py-3 rounded-lg hover:bg-surface-hover transition-colors">
              Compare all tiers
            </Link>
          </div>
        </section>
      )}

      {/* Controls */}
      {!isLocked && (
      <>
      {/* Mode first, then its settings. The five mode buttons sat BELOW the
          legs/stake/target panel whose contents they change, and with an
          "N options" note each they wrapped to three rows on a phone. One
          rail from @/components/ui now leads (24 Nov 2026). Shown even when
          a tier has nothing, so the reader can see the count and move to one
          that does. */}
      {!loading && pool.length > 0 && (
        <div className="space-y-2">
          <ScrollChips<TabKey>
            label="Build mode"
            ariaLabel="Accumulator build mode"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              ...TIER_META.map((t) => {
                const count = tiers[t.key].length;
                return {
                  value: t.key as TabKey,
                  label: t.label,
                  // Not `deprioritised`: that re-sorts, and the order of the
                  // three risk levels must not change from day to day.
                  note: count === 0 ? "none today" : `${count} option${count === 1 ? "" : "s"}`,
                };
              }),
              { value: "manual" as TabKey, label: "Build your own" },
              { value: "lab" as TabKey, label: "Accumulator Lab", note: "Diamond" },
            ]}
          />
          {totalSlips > 0 && activeTab !== "lab" && activeTab !== "manual" && (
            <p className="text-caption text-ink-tertiary">
              {TIER_META.find((t) => t.key === activeTab)?.desc}
            </p>
          )}
          {activeTab === "lab" && (
            <p className="text-caption text-ds-warn">
              Diamond-only comparisons · choose a strategy and leg count, then review every selection before acting.
            </p>
          )}
          {activeTab === "manual" && (
            <p className="text-caption text-ds-accent">
              Choose one prediction per match and assemble the full slip yourself.
            </p>
          )}
        </div>
      )}

      {activeTab !== "lab" && (
      <section className="rounded-3xl border border-outline-subtle bg-surface-raised p-5 sm:p-6 shadow-xl space-y-6">
        <div className="space-y-3">
          <SectionHeader
            title={activeTab === "manual" ? "Your slip size" : "Number of legs"}
            hint={`${numLegs}-fold slip`}
          />
          <div className="flex flex-wrap gap-2">
            {LEG_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setNumLegs(n)}
                aria-pressed={numLegs === n}
                className={`motion-press min-w-[64px] px-4 py-2 rounded-xl border text-body-sm font-semibold transition-all duration-200 min-h-[44px] ${
                  numLegs === n
                    ? "bg-gradient-brand text-white border-ng-green shadow-glow-brand"
                    : "bg-surface-base/60 border-outline-subtle text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
                }`}
              >
                {n}-fold
              </button>
            ))}
          </div>
          {smartHint && (
            <div className="flex items-start gap-3 rounded-xl bg-info/8 border border-info/25 p-3 mt-2">
              <span
                className="shrink-0 w-6 h-6 rounded-lg bg-info/15 border border-info/30 grid place-items-center text-info text-caption font-bold"
                aria-hidden="true"
              ><Lightbulb size={16} strokeWidth={2} aria-hidden="true" /></span>
              <div className="text-caption text-ink-secondary leading-relaxed">
                <b className="text-info">Smart tradeoff:</b>{" "}
                {smartHint.current}. Try{" "}
                <button
                  type="button"
                  onClick={() => setNumLegs(3)}
                  className="min-h-11 px-1 text-info underline underline-offset-2 font-semibold"
                >
                  3 legs instead
                </button>
                {" "}→ {smartHint.alternative.split("→ ")[1]}.
              </div>
            </div>
          )}
        </div>

        {activeTab !== "manual" && (
        <div className="space-y-3">
          <SectionHeader
            title="Your stake"
            hint={`₦${stake.toLocaleString()} · ${((stake / 100) | 0)}x pot units`}
          />
          <div className="flex flex-wrap gap-2">
            {[500, 1000, 2000, 5000, 10000].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStake(s)}
                aria-pressed={stake === s}
                className={`motion-press min-w-[76px] px-3 py-2 rounded-xl border text-body-sm font-semibold transition-all duration-200 min-h-[44px] tabular-nums ${
                  stake === s
                    ? "bg-gradient-brand text-white border-ng-green shadow-glow-brand"
                    : "bg-surface-base/60 border-outline-subtle text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
                }`}
              >
                ₦{s.toLocaleString()}
              </button>
            ))}
          </div>
        </div>
        )}

        {activeTab !== "manual" && (
        <div className="space-y-3">
          <SectionHeader
            title="Target total odds"
            hint={customOdds ? `Aiming for ${customOdds.toFixed(1)}x` : "Optional"}
          />
          <p id="target-odds-hint" className="text-caption text-ink-tertiary">
            Leave blank for our 3 default risk tiers. Enter a target between 2 and 100 and each tier aims its slips at that total.
            {oddsDraft && customOdds === null && (
              <span className="mt-1 block font-semibold text-ds-warn" role="status">
                Enter a number from 2 to 100 to set a target.
              </span>
            )}
          </p>
          <div className="flex gap-2 items-center flex-wrap">
            <div className="relative flex-1 min-w-[160px] max-w-[220px]">
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label="Target total odds, between 2 and 100"
                aria-describedby="target-odds-hint"
                placeholder="e.g. 10.0"
                value={oddsDraft}
                onChange={(e) => {
                  const text = e.target.value.replace(",", ".").replace(/[^0-9.]/g, "");
                  setOddsDraft(text);
                  const n = parseFloat(text);
                  setCustomOdds(Number.isFinite(n) && n >= 2 && n <= 100 ? n : null);
                }}
                className="w-full bg-surface-base/60 border border-outline-subtle rounded-xl pl-4 pr-14 py-3 text-body-sm text-ink-primary tabular-nums focus:border-ng-green focus:outline-none transition-colors"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-ink-tertiary pointer-events-none">
                × odds
              </span>
            </div>
            {oddsDraft && (
              <button
                type="button"
                onClick={clearTarget}
                className="min-h-11 px-2 text-caption text-ink-tertiary hover:text-ink-primary underline underline-offset-2"
              >
                Clear
              </button>
            )}
          </div>
        </div>
        )}
      </section>
      )}

      {loading && <AccumulatorSkeleton />}

      {!loading && pool.length === 0 && (
        poolError ? (
          <div className="card p-6 border-danger/40 text-center space-y-3" role="alert">
            <p className="text-body-sm text-ink-primary font-semibold">Couldn&apos;t load today&apos;s picks.</p>
            <p className="text-body-sm text-ink-secondary">Check your connection and try again.</p>
            <Button type="button" size="sm" variant="secondary" onClick={() => { setLoading(true); setPoolAttempt((n) => n + 1); }}>
              <RefreshCw size={16} strokeWidth={2} aria-hidden="true" /> Try again
            </Button>
          </div>
        ) : (
          <div className="card p-6 text-center space-y-1">
            <p className="text-body-sm text-ink-primary font-semibold">No published picks for upcoming fixtures yet.</p>
            <p className="text-body-sm text-ink-secondary">New fixtures are priced every morning. Check back after today&apos;s update.</p>
          </div>
        )
      )}

      {!loading && activeTab !== "manual" && activeTab !== "lab" && totalSlips === 0 && pool.length > 0 && (
        <div className="card p-6 border-gold/40 space-y-3">
          <div className="text-ds-warn font-bold text-body">
            <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" /> Couldn't build a {numLegs}-leg slip
          </div>
          <div className="text-ink-secondary text-body-sm leading-relaxed">
            {/* A locked selection is part of every slip, so when it fits no
                tier the honest reason is the lock, not the reader's leagues
                or the odds bands (21 Nov 2026: a locked 1.09 banker emptied
                all three tiers under a message blaming favourite leagues). */}
            {lockedPicks.length > 0 ? (
              <>
                Every slip has to include your locked selection
                {lockedPicks.length === 1 ? "" : "s"}{" "}
                <b className="text-ink-primary">
                  {lockedPicks.map((p) => `${p.home} v ${p.away} · ${displayPickTerms(p).selection}`).join(", ")}
                </b>
                , and no risk tier can build a {numLegs}-leg slip around {lockedPicks.length === 1 ? "it" : "them"} from
                today&apos;s pool. Unlock {lockedPicks.length === 1 ? "it" : "them"} to see the standard slips.
              </>
            ) : distinctFixtures < numLegs && filteredPool.length >= numLegs ? (
              <>
                Your pool has <b className="text-ink-primary">{filteredPool.length} picks</b>, but they
                cover only <b className="text-ink-primary">{distinctFixtures} match{distinctFixtures === 1 ? "" : "es"}</b>
                {dateFilter !== "all" ? <> {dateFilter}</> : null}. Every leg of an accumulator has to be a
                different match — two picks on the same game move together, so
                combining them would overstate the odds.
                {pool.length > filteredPool.length
                  ? <> Switch to <b>All (1 month)</b> for more matches.</>
                  : <> Wait for more fixtures, or pick a wider date range.</>}
              </>
            ) : filteredPool.length < numLegs ? (
              <>
                Your pool only has <b className="text-ink-primary">{filteredPool.length} pick{filteredPool.length === 1 ? "" : "s"}</b> {dateFilter !== "all" ? <>matching <b className="text-ink-primary">{dateFilter}</b></> : "right now"} — not enough for a {numLegs}-leg slip.
                {dateFilter !== "all" && pool.length > filteredPool.length ? (
                  <> Switch to <b>All (1 month)</b> to see all {pool.length} available picks.</>
                ) : (
                  <> Try a smaller leg count, or wait for more fixtures.</>
                )}
              </>
            ) : customOdds ? (
              <>
                {filteredPool.length} picks in the pool but none combine to <b>{customOdds}x</b> total odds across {numLegs} legs.
                Try <b>fewer legs</b>, <b>a lower target</b>, or <b>clear the target</b> to see the standard 3-tier options.
              </>
            ) : (
              <>
                {filteredPool.length} picks across {distinctFixtures} match{distinctFixtures === 1 ? "" : "es"}, but none of the 3 risk
                tiers can fill {numLegs} legs from what's available. Most likely the picks skew
                toward one odds band.{numLegs > 2 ? <> Try <b>fewer legs</b>, or</> : <> Try</>} <b>broaden your favourite leagues</b> in Settings.
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {lockedPicks.length > 0 && (
              <button
                type="button"
                onClick={() => setLockedPicks([])}
                className="min-h-11 text-caption bg-gradient-brand text-white font-semibold px-3 rounded-md shadow-glow-brand hover:brightness-110"
              >
                Unlock {lockedPicks.length === 1 ? "the locked pick" : "all locked picks"}
              </button>
            )}
            {/* The date window is the most common reason the builder comes up
                empty, and it persists between visits — a "Today" picked last
                week still applies on a day with no fixtures. The copy above
                already says to widen it; this makes it one tap instead of
                asking the reader to go and find the chip. */}
            {dateFilter !== "all" && pool.length > filteredPool.length && (
              <button
                type="button"
                onClick={() => setDateFilter("all")}
                className="min-h-11 text-caption bg-gradient-brand text-white font-semibold px-3 rounded-md shadow-glow-brand hover:brightness-110"
              >
                Show all {pool.length} picks
              </button>
            )}
            {numLegs > 2 && (
              <button
                type="button"
                onClick={() => setNumLegs(Math.max(2, numLegs - 2))}
                className="min-h-11 text-caption bg-gradient-brand text-white font-semibold px-3 rounded-md shadow-glow-brand hover:brightness-110"
              >
                Try {Math.max(2, numLegs - 2)} legs
              </button>
            )}
            {customOdds && (
              <button
                type="button"
                onClick={clearTarget}
                className="min-h-11 text-caption bg-surface-base border border-outline-strong text-ink-primary font-semibold px-3 rounded-md hover:border-ng-green"
              >
                Clear target odds
              </button>
            )}
          </div>
        </div>
      )}


      {activeTab === "manual" && (
        <ManualAccumulatorBuilder
          pool={filteredPool}
          targetLegs={numLegs}
          email={user?.email}
          onSaved={refreshSlips}
        />
      )}

      {/* Diamond Accumulator Lab */}
      {activeTab === "lab" && (
        <DiamondLabSection
          isDiamond={isDiamond}
          tierPending={tierPending}
          tierUnknown={tierUnknown}
          isLoggedIn={!!user}
          userEmail={user?.email ?? null}
          eligiblePool={filteredPool}
        />
      )}

      {/* Saved slips — the record the accumulator never had. Sits under the
          builder rather than on the Track Record, because a slip hit rate and
          a per-pick hit rate are different measures and must not be read as
          one number. */}
      {savedSlips && savedSlips.slips.length > 0 && (
        <div className="mb-8">
          <SavedSlipsRecord data={savedSlips} />
        </div>
      )}

      {/* Slips (tiered — hidden on the Diamond Lab tab) */}
      <div className={`space-y-6 ${activeTab === "lab" || activeTab === "manual" ? "hidden" : ""}`}>
        {/* An unfillable tier says so.
            It used to fall back to ignoring its own odds band, which meant
            Safe, Balanced and Go Big rebuilt themselves from the same
            strongest picks and offered identical games under three labels.
            Saying "nothing qualifies today" respects the reader's choice;
            quietly serving them the Safe slip again does not. */}
        {activeTab !== "lab" && activeTab !== "manual" && activeSlips.length === 0 && pool.length > 0 && (
          <div className="card p-6 text-center space-y-2">
            <p className="font-display font-bold text-ink-primary">
              No {activeTab === "aggressive" ? "Go Big" : activeTab === "balanced" ? "Balanced" : "Safe"} slip today
            </p>
            <p className="text-body-sm text-ink-secondary leading-relaxed max-w-md mx-auto">
              {lockedPicks.some((p) => !lockedPickFitsTier(p, activeTab)) ? (
                <>
                  Your locked pick is below this tier&apos;s minimum chance of{" "}
                  {Math.round(TIER_CONFIG[activeTab].floor * 100)}%. Try a riskier tier, or unlock it.
                </>
              ) : lockedPicks.length > 0 ? (
                <>
                  No {numLegs}-leg slip in this tier&apos;s odds range can be built around your locked
                  pick today. Try another risk level, fewer legs, or unlock it.
                </>
              ) : (
                <>
                  None of today&apos;s published picks fall inside this tier&apos;s odds range.
                  Try another risk level, or fewer legs.
                </>
              )}
            </p>
          </div>
        )}
        {targetNotice && (
          <div className="card p-5 border border-amber-500/30 space-y-1" role="status">
            <p className="font-display font-bold text-ink-primary">
              No {numLegs}-leg slip in this tier reaches {customOdds}× today
            </p>
            <p className="text-body-sm text-ink-secondary leading-relaxed">
              The closest is <b className="text-ink-primary">{targetNotice.closest.toFixed(2)}×</b>.
              {targetNotice.longestLeg ? (
                <> The longest price this tier allows from today&apos;s picks is {targetNotice.longestLeg.toFixed(2)}.</>
              ) : null}
              {targetNotice.suggestion ? (
                <>
                  {" "}<b>{targetNotice.suggestion.legs} legs</b>
                  {targetNotice.suggestion.tier !== activeTab ? (
                    <> in <b>{RISK_TIERS.find((t) => t.key === targetNotice.suggestion!.tier)?.label ?? targetNotice.suggestion.tier}</b></>
                  ) : null}{" "}
                  can reach it from today&apos;s picks.
                </>
              ) : (
                <> No leg count or risk level reaches {customOdds}× from today&apos;s picks. Try a {targetNotice.closest < (customOdds ?? 0) ? "lower" : "higher"} target.</>
              )}
            </p>
          </div>
        )}
        {activeSlips.map((slip, i) => (
          <div key={i} className="card p-6">
            {/* Hierarchy inverted deliberately.
                This card used to lead with total odds and payout at 32px in
                bright green, with hit chance as a small chip in default ink —
                so the LEAST likely outcome was the loudest thing on screen.
                The chance of the slip landing now leads at the same weight as
                the payout, and the payout is explicitly conditional. */}
            <div className="mb-4">
              <div className="text-ink-tertiary text-caption uppercase tracking-widest">
                Option {i + 1} · {slip.label}
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <SlipChance
                  legs={slip.legs}
                  prob={slip.combined_prob}
                  naive={slip.combined_prob_naive}
                  penalty={slip.correlation_penalty}
                />
                <div className="rounded-xl border border-outline-subtle p-3">
                  {/* total_odds multiplies each leg's FAIR odds (1 / the
                      model's chance), not a bookmaker's prices. A bookmaker
                      builds in a margin and pays less, so this is labelled as
                      the fair-odds figure, never as "Returns" (24 Nov 2026). */}
                  <div className="text-ink-tertiary text-caption uppercase tracking-widest">
                    At fair odds {slip.total_odds.toFixed(2)}× — only if it lands
                  </div>
                  <div className="text-ds-accent font-display text-h1 font-bold mt-1 tabular-nums">
                    ₦{Math.round(slip.total_odds * stake).toLocaleString()}
                  </div>
                  <div className="text-caption text-ink-tertiary mt-1">
                    from a ₦{stake.toLocaleString()} stake. Your bookmaker&apos;s odds will be
                    lower, so it pays less.
                  </div>
                </div>
              </div>
            </div>

            {/* No "Expected value" chip. It was adjusted chance × the product
                of the model's own fair odds, so it could only ever be zero or
                the correlation discount: never a value against a real price.
                "Profit if all hit" repeated the fair-odds payout above. */}
            {slip.banker_legs > 0 && (
              <div className="flex flex-wrap gap-3 mb-4">
                <Chip
                  label="75%+ estimated chance"
                  value={`${slip.banker_legs} of ${slip.legs.length}`}
                  highlight
                />
              </div>
            )}

            <div className="space-y-2">
              {slip.legs.map((leg, li) => {
                const isBanker = leg.pick_prob >= BANKER_THRESHOLD;
                const legKey = accumulatorPickKey(leg);
                const isLockedLeg = lockedPicks.some((pick) => accumulatorPickKey(pick) === legKey);
                const riskColor = isBanker
                  ? "border-l-ng-green-light"
                  : leg.pick_prob >= 0.55
                    ? "border-l-gold/60"
                    : "border-l-outline-strong";
                return (
                  <div key={li} className={`flex flex-col gap-2 p-3 bg-surface-base rounded-md border-l-4 ${riskColor}`}>
                    <div className="flex items-start gap-3">
                      <div className="text-ink-tertiary text-caption w-6 pt-0.5">{li + 1}.</div>
                      <div className="flex-1 min-w-0">
                        {/* Plain text, not three pills, and names that wrap:
                            "Stuttgart vs Werder …" hid which match it was. The
                            risk colour on the left edge already marks a
                            high-chance leg. */}
                        <div className="text-body-sm leading-snug text-ink-secondary [overflow-wrap:anywhere]">
                          <span aria-hidden="true">{leg.flag} </span>{leg.home} vs {leg.away}
                        </div>
                        <div className="text-caption text-ink-tertiary">
                          {[leg.date ? formatFixtureDate(leg.date) : null, displayPickTerms(leg).market].filter(Boolean).join(" · ")}
                        </div>
                        <div className="font-semibold mt-1">
                          {displayPickTerms(leg).selection}
                        </div>
                      </div>
                      {/* The chance leads, as a band badge like the pick
                          cards; it was small grey text under the fair odds. */}
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <ChanceBadge probability={leg.pick_prob} size="small" />
                        <div className="text-ink-tertiary text-caption tabular-nums">Fair {leg.fair_odds.toFixed(2)}</div>
                      </div>
                    </div>
                    {/* Full width: beside the badge it wrapped to four lines on a phone. */}
                    <LeagueRecordLine league={leg.league} name={leg.league_name} className="pl-9" />
                    {/* Lock and Replace shape the slip, so they stay. The
                        reasons, the Coach and tracking sit behind one tap:
                        four buttons and three bullets on every leg made five
                        slips run to 19 phone screens. */}
                    <div className="flex flex-wrap items-center gap-2 pl-9">
                      <Button
                        type="button"
                        size="sm"
                        variant={isLockedLeg ? "primary" : "secondary"}
                        disabled={!isLockedLeg && lockedPicks.length >= numLegs}
                        aria-pressed={isLockedLeg}
                        onClick={() => setLockedPicks((rows) =>
                          isLockedLeg
                            ? rows.filter((pick) => accumulatorPickKey(pick) !== legKey)
                            : [...rows, leg],
                        )}
                      >
                        {isLockedLeg ? "Locked" : "Lock leg"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setLockedPicks((rows) => rows.filter((pick) => accumulatorPickKey(pick) !== legKey));
                          setExcludedPickKeys((keys) => new Set([...keys, legKey]));
                        }}
                      >
                        Replace leg
                      </Button>
                    </div>
                    <details className="group/leg pl-9">
                      <summary className="inline-flex min-h-11 cursor-pointer select-none items-center gap-1 text-caption font-semibold text-ink-secondary hover:text-ink-primary">
                        Why this leg
                        <ChevronDown size={14} className="transition-transform duration-ds group-open/leg:rotate-180" aria-hidden="true" />
                      </summary>
                      <div className="space-y-2 pt-1">
                        {leg.reasons && leg.reasons.length > 0 && (
                          <ul className="space-y-0.5">
                            {leg.reasons.slice(0, 3).map((r, ri) => (
                              <li key={ri} className="text-caption text-ink-tertiary leading-relaxed flex gap-2">
                                <span className="text-ds-accent shrink-0">·</span>
                                <span>{r}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <AskCoachButton
                            variant="compact"
                            matchContext={{
                              league: leg.league,
                              home: leg.home,
                              away: leg.away,
                              kickoff: leg.date || undefined,
                              market: leg.market,
                              pickLabel: leg.selection,
                              pickProb: leg.pick_prob,
                            }}
                          />
                          <Link
                            href={decisionHref("/tracker", decisionFromPick(leg, "accumulator"))}
                            className="inline-flex min-h-11 items-center rounded-ds-md border border-ds-border-strong px-3 text-caption font-semibold text-ink-secondary hover:border-ds-accent hover:text-ink-primary"
                          >
                            Track this leg
                          </Link>
                        </div>
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyToClipboard(slip, `slip-${i}`)}
                className="min-h-11 bg-gradient-brand hover:brightness-110 px-4 rounded-md text-body-sm font-semibold text-white transition-all"
              >
                {copied === `slip-${i}` ? "Copied" : "Copy for WhatsApp"}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(formatSlipForShare(slip))}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center bg-surface-base border border-outline-subtle hover:border-ng-green px-4 rounded-md text-body-sm font-semibold text-ink-primary transition-colors"
              >
                <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share on WhatsApp
              </a>
              <SlipAuditButton legs={slip.legs} totalOdds={slip.total_odds} stake={stake} />
            </div>
            <div className="mt-5 border-t border-outline-subtle pt-4">
              <SaveSlipButton
                email={user?.email}
                legs={slip.legs.map((l) => ({
                  league: l.league,
                  home: l.home,
                  away: l.away,
                  pick_label: l.pick_label,
                  match_date: String(l.date ?? "").slice(0, 10),
                  fair_odds: l.fair_odds ?? null,
                  pick_prob: l.pick_prob ?? null,
                }))}
                combinedOdds={slip.total_odds}
                combinedProb={slip.combined_prob}
                stake={stake}
                tierLabel={slip.label}
                onSaved={refreshSlips}
              />
            </div>
          </div>
        ))}
      </div>

      {pool.length > 0 && <LeagueRecordNote />}

      {totalSlips > 0 && (
        <div className="text-center text-ink-tertiary text-caption pt-8">
          Not financial advice · 18+ · Play responsibly.
          <div className="mt-4">
            <Link href="/settings" className="text-ds-accent hover:underline">
              <Settings size={16} strokeWidth={2} aria-hidden="true" /> Change your risk profile / favourite leagues
            </Link>
          </div>
        </div>
      )}
      </>
      )}
    </CinematicPageShell>
  );
}

/** Skeleton loader shown while the picks pool is fetching. Cold Railway
 *  calls can take 60-90s the first time in a 30-min window (before the
 *  server-side TTL cache warms up) — a proper skeleton makes the wait feel
 *  intentional instead of broken. */
function AccumulatorSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Bankers section skeleton */}
      <section className="card p-6 space-y-3">
        <div className="h-4 w-40 bg-surface-hover rounded" />
        <div className="h-6 w-72 bg-surface-hover rounded" />
        <div className="grid sm:grid-cols-2 gap-3 pt-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-surface-base border border-outline-subtle rounded-lg p-3 space-y-2">
              <div className="h-3 w-24 bg-surface-hover rounded" />
              <div className="h-4 w-full bg-surface-hover rounded" />
              <div className="h-4 w-3/4 bg-surface-hover rounded" />
            </div>
          ))}
        </div>
      </section>

      {/* Slip card skeletons */}
      {[0, 1, 2].map((i) => (
        <div key={i} className="card p-6 space-y-4">
          <div className="flex justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="h-3 w-28 bg-surface-hover rounded" />
              <div className="h-8 w-32 bg-surface-hover rounded" />
            </div>
            <div className="text-right space-y-2">
              <div className="h-3 w-24 bg-surface-hover rounded ml-auto" />
              <div className="h-8 w-36 bg-surface-hover rounded ml-auto" />
            </div>
          </div>
          <div className="flex gap-2">
            {[0, 1, 2].map((c) => (
              <div key={c} className="h-10 w-24 bg-surface-hover rounded" />
            ))}
          </div>
          <div className="space-y-2">
            {[0, 1, 2].map((r) => (
              <div key={r} className="h-14 bg-surface-hover rounded" />
            ))}
          </div>
        </div>
      ))}

      <div className="text-center text-ink-tertiary text-caption">
        Warming up the model… first load can take a minute, then it&apos;s instant.
      </div>
    </div>
  );
}

function Chip({
  label, value, highlight, negative,
}: { label: string; value: string; highlight?: boolean; negative?: boolean }) {
  const color = highlight ? "text-ds-accent"
    : negative ? "text-danger"
    : "text-ink-primary";
  return (
    <div className="bg-surface-base border border-outline-subtle rounded-md px-3 py-2">
      <div className="text-ink-tertiary text-caption uppercase tracking-widest">{label}</div>
      <div className={`text-body-sm font-bold ${color}`}>{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Diamond Accumulator Lab — server-entitled, comparison-first, no payout claim
// ---------------------------------------------------------------------------
interface DiamondLabResponse {
  slips?: AccumulatorSlip[];
  source_count?: number;
  eligible_count?: number;
  message?: string;
}

function DiamondLabSection({
  isDiamond, tierPending, tierUnknown, isLoggedIn, userEmail, eligiblePool,
}: {
  isDiamond: boolean;
  tierPending: boolean;
  tierUnknown: boolean;
  isLoggedIn: boolean;
  userEmail: string | null;
  eligiblePool: Pick[];
}) {
  const [approach, setApproach] = useState<RiskTolerance>("balanced");
  const [legCount, setLegCount] = useState<number>(8);
  const [slips, setSlips] = useState<AccumulatorSlip[]>([]);
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const pricing = usePricing();

  async function generate(nextExcluded = excludedKeys) {
    if (!userEmail || !isDiamond || loading) return;
    setLoading(true);
    setError(null);
    const allowedPickKeys = eligiblePool
      .map(accumulatorPickKey)
      .filter((key) => !nextExcluded.has(key));
    try {
      const response = await fetch("/api/accumulator/diamond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail, approach, legs: legCount, allowedPickKeys }),
      });
      const data = await response.json() as DiamondLabResponse;
      if (!response.ok) throw new Error(data.message || "Could not build Diamond comparisons.");
      setSlips(Array.isArray(data.slips) ? data.slips : []);
      setGenerated(true);
    } catch (cause) {
      setSlips([]);
      setGenerated(true);
      setError(cause instanceof Error ? cause.message : "Could not build Diamond comparisons.");
    } finally {
      setLoading(false);
    }
  }

  async function replaceLeg(leg: Pick) {
    const next = new Set(excludedKeys);
    next.add(accumulatorPickKey(leg));
    setExcludedKeys(next);
    await generate(next);
  }

  async function copyLabSlip(slip: AccumulatorSlip, index: number) {
    try {
      await navigator.clipboard.writeText(formatDiamondLabSlipForShare(slip));
      setCopiedIdx(index);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch {
      setError("Your browser blocked clipboard access. Use Share on WhatsApp instead.");
    }
  }

  function chooseApproach(value: RiskTolerance) {
    setApproach(value);
    setSlips([]);
    setGenerated(false);
    setExcludedKeys(new Set());
    setError(null);
  }

  function chooseLegCount(value: number) {
    setLegCount(value);
    setSlips([]);
    setGenerated(false);
    setExcludedKeys(new Set());
    setError(null);
  }

  if (!isLoggedIn) {
    return (
      <div className="card p-8 border-2 border-dashed border-gold/50 bg-gradient-glow text-center space-y-3 animate-slide-up">
        <Gem className="mx-auto text-ds-warn" size={32} strokeWidth={1.8} aria-hidden="true" />
        <h2 className="font-display text-h1 font-bold text-ink-primary">Sign in to open the Accumulator Lab</h2>
        <p className="text-ink-secondary text-body-sm max-w-lg mx-auto">
          Diamond members can compare 5, 8, 10 or 15-leg combinations and replace individual selections before copying a slip.
        </p>
        <Link href="/login?next=/accumulator" className="inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-5 text-ds-sm font-medium text-ds-accent-fg">
          Sign in
        </Link>
      </div>
    );
  }

  if (tierPending) {
    return (
      <div className="card p-8 text-center space-y-3" aria-live="polite">
        <h2 className="font-display text-h2 font-bold text-ink-primary">Diamond Accumulator Lab</h2>
        <p className="text-ink-secondary text-body-sm">Checking your plan…</p>
        <div className="mx-auto h-11 w-48 rounded-lg bg-surface-hover animate-pulse" aria-hidden="true" />
      </div>
    );
  }

  if (tierUnknown) {
    return (
      <div className="card p-8 text-center space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">Diamond Accumulator Lab</h2>
        <p className="text-ink-secondary text-body-sm max-w-md mx-auto">
          We couldn&apos;t confirm your plan just now. If you&apos;re on Diamond, reload and try again.
        </p>
        <Button type="button" onClick={() => window.location.reload()} icon={RefreshCw}>Reload</Button>
      </div>
    );
  }

  if (!isDiamond) {
    return (
      <div className="card p-8 border-2 border-dashed border-gold/50 bg-gradient-glow text-center space-y-3 animate-slide-up">
        <Gem className="mx-auto text-ds-warn" size={32} strokeWidth={1.8} aria-hidden="true" />
        <h2 className="font-display text-h1 font-bold text-ink-primary">Accumulator Lab · Diamond only</h2>
        <p className="text-ink-secondary text-body-sm max-w-lg mx-auto">
          Compare four leg counts across stronger, balanced and higher-upside approaches. Each build is checked against your plan on the server and every leg remains editable.
        </p>
        <div className="pt-2 flex flex-wrap gap-2 justify-center">
          <Link href="/subscribe/diamond" className="inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-5 text-ds-sm font-medium text-ds-accent-fg">
            Upgrade to Diamond · {pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "diamond").price)}
          </Link>
          <Link href="/pricing" className="inline-flex min-h-11 items-center rounded-ds-md border border-ds-border-strong px-5 text-ds-sm font-medium text-ds-fg hover:bg-ds-hover">
            Compare plans
          </Link>
        </div>
        <div className="text-caption text-ink-tertiary">Also included: unlimited Match Predictor analyses, full correct-score breakdown and up to 40 daily picks.</div>
      </div>
    );
  }

  const approachOptions: { value: RiskTolerance; label: string; detail: string }[] = [
    { value: "safe", label: "Stronger selections", detail: "Highest eligible estimated chances" },
    { value: "balanced", label: "Balanced", detail: "Middle ground between chance and fair odds" },
    { value: "aggressive", label: "Higher upside", detail: "Lower estimated chance; wider fair-odds range" },
  ];

  return (
    <div className="space-y-6">
      <section className="card p-5 sm:p-6 border-gold/40 space-y-5">
        <div>
          <div className="inline-flex items-center gap-2 text-caption text-ds-warn font-bold tracking-widest uppercase mb-1">
            <Gem size={16} strokeWidth={2} aria-hidden="true" /> Diamond Accumulator Lab
          </div>
          <h2 className="font-display text-h2 font-bold text-ink-primary">Build, compare and adjust</h2>
          <p className="text-ink-secondary text-body-sm mt-1 max-w-2xl">
            Choose how you want the selections balanced. BankerAI checks your Diamond access again before building from your allowed audited pool.
          </p>
        </div>

        <fieldset>
          <legend className="text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-2">Approach</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {approachOptions.map((option) => (
              <Button
                key={option.value}
                type="button"
                variant={approach === option.value ? "primary" : "secondary"}
                aria-pressed={approach === option.value}
                onClick={() => chooseApproach(option.value)}
                className="h-auto min-h-[64px] flex-col items-start text-left"
              >
                <span className="font-semibold">{option.label}</span>
                <span className={`text-caption font-normal ${approach === option.value ? "text-ds-accent-fg/90" : "text-ds-muted"}`}>{option.detail}</span>
              </Button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-2">Number of legs</legend>
          <div className="flex flex-wrap gap-2">
            {DIAMOND_LEG_OPTIONS.map((option) => (
              <Button
                key={option}
                type="button"
                variant={legCount === option ? "primary" : "secondary"}
                aria-pressed={legCount === option}
                onClick={() => chooseLegCount(option)}
              >
                {option} legs
              </Button>
            ))}
          </div>
        </fieldset>

        <div className="rounded-ds-md border border-ds-border bg-ds-inset p-3 text-ds-sm text-ds-muted">
          Model fair odds help compare selections. They are not bookmaker prices, so this lab does not show a cash return.
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="primary" onClick={() => generate()} disabled={loading || eligiblePool.length === 0} icon={RefreshCw}>
            {loading ? "Building comparisons…" : generated ? "Refresh comparisons" : "Build comparisons"}
          </Button>
          {excludedKeys.size > 0 && (
            <Button
              type="button"
              onClick={() => {
                const restored = new Set<string>();
                setExcludedKeys(restored);
                void generate(restored);
              }}
              disabled={loading}
            >
              Restore replaced legs
            </Button>
          )}
          <span className="text-caption text-ink-tertiary">{eligiblePool.length} allowed selection{eligiblePool.length === 1 ? "" : "s"} in this view</span>
        </div>
      </section>

      {error && (
        <div role="alert" className="card p-4 border-danger/50 text-danger">
          {error}
        </div>
      )}

      {!loading && generated && !error && slips.length === 0 && (
        <div className="card p-6 border-gold/40 text-center space-y-2">
          <h3 className="font-display text-body-lg font-bold text-ink-primary">Not enough eligible matches for this build</h3>
          <p className="text-body-sm text-ink-secondary">Try fewer legs, another approach, a wider date view or restore a replaced selection.</p>
        </div>
      )}

      {slips.length > 0 && (
        <div className="flex flex-wrap items-baseline justify-between gap-2" aria-live="polite">
          <div className="text-caption text-ds-warn font-bold tracking-widest uppercase">
            {slips.length} comparison{slips.length === 1 ? "" : "s"} · {legCount} legs
          </div>
          <div className="text-caption text-ink-tertiary">Ranked by adjusted estimated chance</div>
        </div>
      )}

      {slips.map((slip, index) => (
        <article key={`${slip.tier}-${index}-${slip.legs.map(accumulatorPickKey).join("-")}`} className="card p-4 sm:p-6 border-2 border-gold/50 bg-gradient-glow space-y-5">
          <div className="flex flex-wrap justify-between items-start gap-3">
            <div>
              <div className="inline-flex items-center gap-2 text-caption text-ds-warn uppercase tracking-widest font-bold">
                <Gem size={16} strokeWidth={2} aria-hidden="true" /> Option {index + 1} · {slip.legs.length} legs
              </div>
              <div className="text-body-sm text-ink-secondary mt-1">{slip.label}</div>
            </div>
          </div>

          <SlipChance
            legs={slip.legs}
            prob={slip.combined_prob}
            naive={slip.combined_prob_naive}
            penalty={slip.correlation_penalty}
          />

          <div className="flex flex-wrap gap-3">
            <Chip label="Combined model fair odds" value={slip.total_odds.toFixed(2)} />
            <Chip label="75%+ selection chances" value={`${slip.banker_legs} of ${slip.legs.length}`} highlight={slip.banker_legs > 0} />
            <Chip label="Correlation adjustment" value={`-${Math.round(slip.correlation_penalty * 100)}%`} />
          </div>

          <div className="space-y-2">
            {slip.legs.map((leg, legIndex) => (
              <div key={accumulatorPickKey(leg)} className="grid gap-3 rounded-ds-md border border-ds-border bg-ds-raised p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
                <div className="text-ink-tertiary text-caption tabular-nums">{legIndex + 1}.</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-caption text-ink-tertiary">
                    <span>{leg.flag}</span>
                    <span>{leg.home} vs {leg.away}</span>
                    {leg.date && <span>{formatFixtureDate(leg.date)}</span>}
                    {displayPickTerms(leg).market && <span>· {displayPickTerms(leg).market}</span>}
                  </div>
                  <div className="text-body-sm font-semibold text-ink-primary break-words">{displayPickTerms(leg).selection}</div>
                  <div className="text-caption text-ink-tertiary mt-0.5 tabular-nums">
                    Model fair odds {leg.fair_odds.toFixed(2)}
                  </div>
                  <LeagueRecordLine league={leg.league} name={leg.league_name} />
                </div>
                <div className="flex items-center gap-2">
                  <ChanceBadge probability={leg.pick_prob} size="small" />
                  <Button type="button" variant="ghost" size="sm" icon={RefreshCw} onClick={() => void replaceLeg(leg)} disabled={loading}>
                  Replace
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" onClick={() => void copyLabSlip(slip, index)}>
              {copiedIdx === index ? "Copied" : "Copy selections"}
            </Button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(formatDiamondLabSlipForShare(slip))}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-medium text-ds-fg hover:bg-ds-hover"
            >
              <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share on WhatsApp
            </a>
          </div>
        </article>
      ))}

      {slips.length > 0 && (
        <div className="flex items-start gap-2 text-caption text-ink-tertiary">
          <AlertTriangle className="mt-0.5 shrink-0" size={16} strokeWidth={2} aria-hidden="true" />
          <span>Confirm every selection and the actual bookmaker price before acting. Estimated chances are not promises. Not financial advice · 18+.</span>
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 sm:block">
      <div className="shrink-0 text-[10px] text-ink-tertiary uppercase tracking-widest font-semibold">{label}</div>
      <div className="text-body-sm text-ink-primary font-semibold text-right sm:mt-0.5 sm:truncate sm:text-left">{value}</div>
    </div>
  );
}
