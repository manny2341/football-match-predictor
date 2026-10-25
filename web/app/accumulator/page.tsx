"use client";

import { AlertTriangle, Calendar, Gem, Lightbulb, Lock, MessageCircle, Moon, Settings, Ticket } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api, type Pick } from "@/lib/api";
import { usePreferences } from "@/lib/usePreferences";
import { formatFixtureDate, matchesFixtureDateFilter } from "@/lib/format";
import { FixtureDateFilter, useFixtureDateFilter } from "@/components/FixtureDateFilter";
import {
  buildAccumulatorTiers, buildDreamPayoutSlips, formatSlipForShare, formatMegaSlipForShare,
  selectBankers, compareLegCounts,
  BANKER_THRESHOLD, RISK_TIERS,
  DREAM_PAYOUT_PRESETS, DREAM_DEFAULT_PAYOUT,
  type AccumulatorSlip, type AccumulatorTiers, type MegaSlip,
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
import type { SlipsResponse } from "@/lib/api";
import { planFrom, formatMonthly } from "@/lib/pricing";
import { usePricing } from "@/lib/usePricing";
import { decisionFromPick, decisionFromSearch, decisionHref, fixtureKey, type DecisionContext } from "@/lib/decision";
import { AskCoachButton } from "@/components/AskCoachButton";
import { Button } from "@/components/ui/Button";
import { displayPickTerms } from "@/lib/pickLabel";
import { CinematicPageShell } from "@/components/CinematicPageShell";

const LEG_OPTIONS = [2, 3, 5, 7, 10];

type TabKey = RiskTolerance | "mega";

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
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("balanced");
  const [incomingDecision, setIncomingDecision] = useState<DecisionContext | null>(null);
  const [lockedPicks, setLockedPicks] = useState<Pick[]>([]);
  const [excludedPickKeys, setExcludedPickKeys] = useState<Set<string>>(new Set());
  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);
  const [dreamPayout, setDreamPayout] = useState<number>(DREAM_DEFAULT_PAYOUT);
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
      .then((r) => setPool(r.picks))
      .catch(() => setPool([]))
      .finally(() => setLoading(false));
  }, [user?.email, sessionLoading, preferenceState.ready]);

  // Tier comes from the shared hook, which distinguishes "still loading" and
  // "lookup failed" from "not entitled". This page ran its own /me fetch into
  // a `useState<string|null>(null)`, so userTier was null until the request
  // came back — and `isDiamond = userTier === "diamond"` was therefore FALSE
  // on first paint. A Diamond subscriber opening the Mega tab was told to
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
      && !excludedPickKeys.has(`${fixtureKey(p)}|${p.pick_label}`),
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

  const prefs = preferenceState.preferences;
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

  const activeSlips = activeTab === "mega" ? [] : tiers[activeTab];
  const totalSlips = tiers.aggressive.length + tiers.balanced.length + tiers.safe.length;

  useEffect(() => {
    if (lockedPicks.length === 0 || activeTab === "mega" || tiers[activeTab].length > 0) return;
    const next = RISK_TIERS.find((row) => tiers[row.key].length > 0);
    if (next) setActiveTab(next.key);
  }, [activeTab, lockedPicks, tiers]);

  // Dream Payout Builder (Diamond only) — user picks a Naira payout target,
  // engine back-solves leg count + selections. Returns a diverse mix ranked
  // by (meets target, hit chance).
  const megaSlips: MegaSlip[] = useMemo(() => {
    if (!isDiamond || filteredPool.length === 0) return [];
    return buildDreamPayoutSlips(filteredPool, stake, dreamPayout);
  }, [isDiamond, filteredPool, stake, dreamPayout]);

  const bankers = useMemo(() => selectBankers(filteredPool, 6), [filteredPool]);

  // Smart hint uses the top slip of the currently-viewed tier (not applicable for mega).
  const smartHint = useMemo(
    () => activeTab === "mega" ? null : compareLegCounts(activeSlips[0] || null, numLegs),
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
      {/* Premium hero — glass surface, matches account/settings/coach language */}
      <header className="relative overflow-hidden rounded-3xl border border-gold/25 bg-gradient-to-br from-gold/10 via-surface-raised to-surface-hover p-5 shadow-xl">
        <div className="absolute -top-16 -right-12 w-52 h-52 rounded-full bg-gold opacity-15 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -bottom-20 -left-10 w-52 h-52 rounded-full bg-ng-green opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="relative flex items-start gap-4">
          <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-gold to-amber-500 grid place-items-center text-white text-2xl shadow-glow-gold"><Ticket size={16} strokeWidth={2} aria-hidden="true" /></div>
          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-gold/40 bg-gold/15 text-ds-warn text-[10px] font-bold uppercase tracking-widest mb-1.5">
              Naija-first · up to 5 slips per tier
            </div>
            <h1 className="font-display text-h1 font-extrabold text-ink-primary leading-tight">
              Accumulator Builder
            </h1>
            <p className="text-body-sm text-ink-secondary mt-1.5 leading-relaxed max-w-2xl">
              Three risk tiers — <b className="text-ink-primary">Go big</b>, <b className="text-ink-primary">Balanced</b>,
              <b className="text-ink-primary"> Safest</b> — with up to 5 slip options each. Copy the slip, share on WhatsApp,
              play with what you can afford to lose.
            </p>
          </div>
        </div>
        {/* Highlight strip */}
        <div className="relative mt-4 pt-4 border-t border-outline-subtle/60 grid grid-cols-3 gap-3">
          <MiniStat label="Slip tiers" value="Safe · Balanced · Go big" />
          <MiniStat label="Per tier" value="Up to 5 options" />
          <MiniStat label="Diamond only" value="Dream Payout" />
        </div>
      </header>

      <LiveCoverageCard />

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
                    key={`${fixtureKey(pick)}|${pick.pick_label}`}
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

      {/* Bankers of the week — feature #4 */}
      {bankers.length > 0 && (
        <section className="card p-6 border-ng-green/40">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <div className="text-caption text-ds-accent font-bold tracking-widest uppercase">
                HIGHEST ESTIMATED CHANCE
              </div>
              <div className="font-display text-h2 font-semibold text-ink-primary mt-1">
                The model's {bankers.length} highest-probability selections
              </div>
            </div>
            <div className="text-caption text-ink-tertiary">
              All at or above {Math.round(BANKER_THRESHOLD * 100)}% model probability. A pick at that level still loses roughly one time in four.
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {bankers.map((b) => (
              <div key={`${b.league}-${b.home}-${b.away}`} className="bg-surface-base border border-outline-subtle rounded-lg p-3">
                <div className="flex items-center gap-2 text-caption text-ink-tertiary">
                  <span>{b.flag}</span>
                  <span>{b.league_name}</span>
                  {b.date && (
                    <>
                      <span>·</span>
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
                <div className="flex items-center gap-2 mt-2">
                  <TeamLogo team={b.home} size={24} />
                  <span className="font-semibold text-body-sm text-ink-primary truncate">{b.home}</span>
                  <span className="text-ink-tertiary text-caption">vs</span>
                  <TeamLogo team={b.away} size={24} />
                  <span className="font-semibold text-body-sm text-ink-primary truncate">{b.away}</span>
                </div>
                <div className="flex items-center justify-between mt-2 pt-2 border-t border-outline-subtle">
                  <div className="text-body-sm text-ink-primary font-semibold truncate">
                    {displayPickTerms(b).selection}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-caption bg-ng-green/15 text-ds-accent border border-ng-green/30 px-2 py-0.5 rounded-full font-bold">
                      {Math.round(b.pick_prob * 100)}%
                    </span>
                    <span className="text-caption bg-gold/15 text-ds-warn border border-gold/30 px-2 py-0.5 rounded-full font-bold tabular-nums">
                      @ {b.fair_odds.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Risk framing renders for everyone, above the paywall.
          It was briefly inside the {!isLocked} branch, which hid the
          compounding warning from exactly the people deciding whether to pay
          for the builder — the worst possible audience to hide it from. */}
      <AccaExplainer />

      {/* Paywall gate — Silver+ only. Bankers preview above stays visible so
          users can see what the tool would give them, but the slip builder
          + Dream Payout + copy-to-clipboard actions are locked. */}
      {isLocked && (
        <section className="card p-8 border-2 border-dashed border-ng-green/50 bg-gradient-glow text-center space-y-4">
          <div className="text-6xl"><Lock size={16} strokeWidth={2} aria-hidden="true" /></div>
          <h2 className="font-display text-h1 font-bold text-ink-primary">
            {isAnonymous ? "Sign in to build accumulators" : "Upgrade to unlock the builder"}
          </h2>
          <p className="text-ink-secondary text-body-sm max-w-lg mx-auto leading-relaxed">
            {isAnonymous ? (
              <>The accumulator builder is a paid feature. Sign in to your account, then upgrade to <b className="text-ink-primary">Silver</b> ({pricing.available === false ? "see current price" : formatMonthly(planFrom(pricing, "silver").price)}) or higher to build up to 10-leg slips with correlation-adjusted odds, target-odds mode, and WhatsApp-ready copy.</>
            ) : (
              <>You're on the <b className="text-ink-primary">Free</b> tier. Upgrade to <b className="text-ink-primary">Silver</b> for the full slip builder, target-odds mode, anchor rotation, and copy-to-WhatsApp.</>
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
      <section className="rounded-3xl border border-outline-subtle bg-surface-raised/70 backdrop-blur-sm p-5 sm:p-6 shadow-xl space-y-6">
        <div className="space-y-2.5">
          <SectionHeader title="Number of legs" hint={`${numLegs}-fold slip`} />
          <div className="flex flex-wrap gap-1.5">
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
            <div className="flex items-start gap-2.5 rounded-xl bg-info/8 border border-info/25 p-3 mt-2">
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

        <div className="space-y-2.5">
          <SectionHeader
            title="Your stake"
            hint={`₦${stake.toLocaleString()} · ${((stake / 100) | 0)}x pot units`}
          />
          <div className="flex flex-wrap gap-1.5">
            {[500, 1000, 2000, 5000, 10000].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStake(s)}
                aria-pressed={stake === s}
                className={`motion-press min-w-[76px] px-3.5 py-2 rounded-xl border text-body-sm font-semibold transition-all duration-200 min-h-[44px] tabular-nums ${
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

        <div className="space-y-2.5">
          <SectionHeader
            title="Target total odds"
            hint={customOdds ? `Aiming for ${customOdds.toFixed(1)}x` : "Optional"}
          />
          <p className="text-caption text-ink-tertiary">
            Leave blank for our 3 default risk tiers. Enter a target to back-solve one slip.
          </p>
          <div className="flex gap-2 items-center flex-wrap">
            <div className="relative flex-1 min-w-[160px] max-w-[220px]">
              <input
                type="number"
                aria-label="Target total odds"
                placeholder="e.g. 10.0"
                value={customOdds || ""}
                onChange={(e) => setCustomOdds(parseFloat(e.target.value) || null)}
                className="w-full bg-surface-base/60 border border-outline-subtle rounded-xl pl-4 pr-14 py-2.5 text-body-sm text-ink-primary tabular-nums focus:border-ng-green focus:outline-none transition-colors"
                min={2}
                max={100}
                step={0.5}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-ink-tertiary pointer-events-none">
                × odds
              </span>
            </div>
            {customOdds && (
              <button
                type="button"
                onClick={() => setCustomOdds(null)}
                className="min-h-11 px-2 text-caption text-ink-tertiary hover:text-ink-primary underline underline-offset-2"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </section>

      {loading && <AccumulatorSkeleton />}

      {!loading && pool.length === 0 && (
        <div className="card p-6 border-danger/40 text-center">
          No picks available. Model may not be running.
        </div>
      )}

      {!loading && totalSlips === 0 && pool.length > 0 && (
        <div className="card p-6 border-gold/40 space-y-3">
          <div className="text-ds-warn font-bold text-body">
            <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" /> Couldn't build a {numLegs}-leg slip
          </div>
          <div className="text-ink-secondary text-body-sm leading-relaxed">
            {distinctFixtures < numLegs && filteredPool.length >= numLegs ? (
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
                onClick={() => setCustomOdds(null)}
                className="min-h-11 text-caption bg-surface-base border border-outline-strong text-ink-primary font-semibold px-3 rounded-md hover:border-ng-green"
              >
                Clear target odds
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tier tabs + Mega (Diamond) tab. Shown even when totalSlips === 0
          so users can see per-tier counts and switch to a tier that actually
          has options (e.g. Safest often fills when Go big can't). */}
      {!loading && pool.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-outline-subtle pb-3">
          {TIER_META.map((t) => {
            const count = tiers[t.key].length;
            const active = t.key === activeTab;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                disabled={count === 0}
                aria-pressed={active}
                className={`min-h-11 px-4 rounded-lg text-body-sm font-semibold transition-all ${
                  active
                    ? "bg-gradient-brand text-white shadow-glow-brand"
                    : count === 0
                      ? "bg-surface-base border border-outline-subtle text-ink-tertiary cursor-not-allowed opacity-50"
                      : "bg-surface-base border border-outline-subtle text-ink-secondary hover:border-outline-strong hover:text-ink-primary"
                }`}
              >
                {t.emoji} {t.label}
                <span className={`ml-2 text-caption ${active ? "text-white/80" : "text-ink-tertiary"}`}>
                  {count} option{count === 1 ? "" : "s"}
                </span>
              </button>
            );
          })}

          {/* Mega tab — Diamond-only */}
          <button
            type="button"
            onClick={() => setActiveTab("mega")}
            aria-pressed={activeTab === "mega"}
            className={`min-h-11 px-4 rounded-lg text-body-sm font-semibold transition-all border ${
              activeTab === "mega"
                ? "bg-gradient-premium text-surface-base border-gold shadow-glow-gold"
                : "bg-surface-base border-gold/40 text-ds-warn hover:border-gold"
            }`}
          >
            <Gem size={16} strokeWidth={2} aria-hidden="true" /> Mega
            <span className={`ml-2 text-caption ${activeTab === "mega" ? "text-surface-base/70" : "text-ds-warn/70"}`}>
              Diamond only
            </span>
          </button>
        </div>
      )}

      {totalSlips > 0 && activeTab !== "mega" && (
        <div className="text-caption text-ink-tertiary -mt-4">
          {TIER_META.find((t) => t.key === activeTab)?.desc}
        </div>
      )}
      {activeTab === "mega" && (
        <div className="text-caption text-ds-warn -mt-4">
          <Moon size={16} strokeWidth={2} aria-hidden="true" /> Diamond-only Dream Payout Builder · pick how much you want to win, we back-solve the slip.
        </div>
      )}

      {/* Mega tab body */}
      {activeTab === "mega" && (
        <MegaSection
          isDiamond={isDiamond}
          tierPending={tierPending}
          tierUnknown={tierUnknown}
          isLoggedIn={!!user}
          pool={pool}
          slips={megaSlips}
          payout={dreamPayout}
          setPayout={setDreamPayout}
          stake={stake}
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

      {/* Slips (tiered — hidden on Mega tab) */}
      <div className={`space-y-6 ${activeTab === "mega" ? "hidden" : ""}`}>
        {/* An unfillable tier says so.
            It used to fall back to ignoring its own odds band, which meant
            Safe, Balanced and Go Big rebuilt themselves from the same
            strongest picks and offered identical games under three labels.
            Saying "nothing qualifies today" respects the reader's choice;
            quietly serving them the Safe slip again does not. */}
        {activeTab !== "mega" && activeSlips.length === 0 && pool.length > 0 && (
          <div className="card p-6 text-center space-y-2">
            <p className="font-display font-bold text-ink-primary">
              No {activeTab === "aggressive" ? "Go Big" : activeTab === "balanced" ? "Balanced" : "Safe"} slip today
            </p>
            <p className="text-body-sm text-ink-secondary leading-relaxed max-w-md mx-auto">
              None of today&apos;s published picks fall inside this tier&apos;s odds range.
              Try another risk level, or fewer legs.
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
                <div className="rounded-xl border border-outline-strong bg-surface-base/60 p-3">
                  <div className="text-ink-tertiary text-caption uppercase tracking-widest">
                    Chance all {slip.legs.length} legs land
                  </div>
                  <div className={`font-display text-h1 font-bold mt-1 tabular-nums ${
                    slip.combined_prob < 0.25 ? "text-danger"
                      : slip.combined_prob < 0.5 ? "text-ds-warn"
                      : "text-ink-primary"
                  }`}>
                    {Math.round(slip.combined_prob * 100)}%
                  </div>
                  <div className="text-caption text-ink-tertiary mt-1">
                    so it loses about {Math.round((1 - slip.combined_prob) * 100)} times in 100
                  </div>
                </div>
                <div className="rounded-xl border border-outline-subtle p-3">
                  <div className="text-ink-tertiary text-caption uppercase tracking-widest">
                    Returns {slip.total_odds.toFixed(2)}× — only if it does
                  </div>
                  <div className="text-ds-accent font-display text-h1 font-bold mt-1 tabular-nums">
                    ₦{Math.round(slip.total_odds * stake).toLocaleString()}
                  </div>
                  <div className="text-caption text-ink-tertiary mt-1">
                    from a ₦{stake.toLocaleString()} stake
                  </div>
                </div>
              </div>
            </div>

            {/* Chip row — hit chance now shows adjusted with a note on naive */}
            <div className="flex flex-wrap gap-3 mb-4">
              <Chip
                label="Expected value"
                value={`${slip.ev_percent >= 0 ? "+" : ""}${slip.ev_percent}%`}
                highlight={slip.ev_percent > 0}
                negative={slip.ev_percent < 0}
              />
              <Chip
                label="Profit if all hit"
                value={`+₦${Math.round((slip.total_odds - 1) * stake).toLocaleString()}`}
                highlight
              />
              {slip.banker_legs > 0 && (
                <Chip
                  label="75%+ estimated chance"
                  value={`${slip.banker_legs} of ${slip.legs.length}`}
                  highlight
                />
              )}
            </div>

            <div className="space-y-2">
              {slip.legs.map((leg, li) => {
                const isBanker = leg.pick_prob >= BANKER_THRESHOLD;
                const legKey = `${fixtureKey(leg)}|${leg.pick_label}`;
                const isLockedLeg = lockedPicks.some((pick) => `${fixtureKey(pick)}|${pick.pick_label}` === legKey);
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
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-lg">{leg.flag}</span>
                          <span className="text-ink-tertiary text-body-sm truncate">
                            {leg.home} vs {leg.away}
                          </span>
                          {leg.date && (
                            <span className="text-[10px] uppercase tracking-widest bg-ng-green/10 text-ds-accent border border-ng-green/30 px-2 py-0.5 rounded-full font-semibold">
                              {formatFixtureDate(leg.date)}
                            </span>
                          )}
                          {displayPickTerms(leg).market && (
                            <span className="text-[10px] uppercase tracking-widest bg-surface-hover border border-outline-subtle text-ink-secondary px-2 py-0.5 rounded-full">
                              {displayPickTerms(leg).market}
                            </span>
                          )}
                          {isBanker && (
                            <span className="text-[10px] uppercase tracking-widest bg-ng-green/15 text-ds-accent border border-ng-green/40 px-2 py-0.5 rounded-full font-bold">
                              High
                            </span>
                          )}
                        </div>
                        <div className="font-semibold mt-1">
                          {displayPickTerms(leg).selection}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-ds-warn font-bold tabular-nums">@ {leg.fair_odds.toFixed(2)}</div>
                        <div className="text-ink-tertiary text-caption">{Math.round(leg.pick_prob * 100)}%</div>
                      </div>
                    </div>
                    {leg.reasons && leg.reasons.length > 0 && (
                      <ul className="pl-9 space-y-0.5">
                        {leg.reasons.slice(0, 3).map((r, ri) => (
                          <li key={ri} className="text-caption text-ink-tertiary leading-relaxed flex gap-1.5">
                            <span className="text-ds-accent shrink-0">·</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pl-9">
                      <Button
                        type="button"
                        size="sm"
                        variant={isLockedLeg ? "primary" : "secondary"}
                        disabled={!isLockedLeg && lockedPicks.length >= numLegs}
                        aria-pressed={isLockedLeg}
                        onClick={() => setLockedPicks((rows) =>
                          isLockedLeg
                            ? rows.filter((pick) => `${fixtureKey(pick)}|${pick.pick_label}` !== legKey)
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
                          setLockedPicks((rows) => rows.filter((pick) => `${fixtureKey(pick)}|${pick.pick_label}` !== legKey));
                          setExcludedPickKeys((keys) => new Set([...keys, legKey]));
                        }}
                      >
                        Replace leg
                      </Button>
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
// Dream Payout Builder section (Diamond tier only)
// ---------------------------------------------------------------------------
function MegaSection({
  isDiamond, tierPending, tierUnknown, isLoggedIn, pool, slips, payout, setPayout, stake,
}: {
  isDiamond: boolean;
  tierPending: boolean;
  tierUnknown: boolean;
  isLoggedIn: boolean;
  pool: Pick[];
  slips: MegaSlip[];
  payout: number;
  setPayout: (n: number) => void;
  stake: number;
}) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [customInput, setCustomInput] = useState<string>("");
  const pricing = usePricing();

  async function copyMega(slip: MegaSlip, idx: number) {
    try {
      await navigator.clipboard.writeText(formatMegaSlipForShare(slip, stake));
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch { /* ignore */ }
  }

  function applyCustomPayout() {
    const n = parseInt(customInput.replace(/[^0-9]/g, ""), 10);
    if (!isNaN(n) && n >= 10_000 && n <= 100_000_000) {
      setPayout(n);
    }
  }

  const impliedMultiplier = Math.round(payout / stake);

  // Paywall — not logged in
  if (!isLoggedIn) {
    return (
      <div className="card p-8 border-2 border-dashed border-gold/50 bg-gradient-glow text-center space-y-3 animate-slide-up">
        <div className="text-5xl"><Gem size={16} strokeWidth={2} aria-hidden="true" /></div>
        <h2 className="font-display text-h1 font-bold text-ink-primary">Log in to unlock Mega slips</h2>
        <p className="text-ink-secondary text-body-sm max-w-md mx-auto">
          Mega Accumulators are a Diamond-tier feature. Log in first, then subscribe to Diamond for 5-50 leg moonshot slips targeting ₦100k+ payouts.
        </p>
        <div className="pt-2 flex flex-wrap gap-2 justify-center">
          <Link
            href="/login?next=/accumulator"
            className="bg-gradient-brand text-white font-semibold px-5 py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
          >
            Log in
          </Link>
        </div>
      </div>
    );
  }

  // Still finding out — say so, rather than guessing the cheaper answer.
  // Falling through to the paywall here is what showed a paying Diamond
  // customer "Upgrade to Diamond · ₦10,000/mo".
  if (tierPending) {
    return (
      <div className="card p-8 text-center space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">Mega Accumulator</h2>
        <p className="text-ink-secondary text-body-sm">Checking your plan…</p>
        <div className="mx-auto h-11 w-48 rounded-lg bg-surface-hover animate-pulse" aria-hidden="true" />
      </div>
    );
  }

  // Lookup failed. "We couldn't confirm" is honest; "upgrade" is a sales
  // pitch aimed at someone who may already have paid.
  if (tierUnknown) {
    return (
      <div className="card p-8 text-center space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">Mega Accumulator</h2>
        <p className="text-ink-secondary text-body-sm max-w-md mx-auto">
          We couldn&apos;t confirm your plan just now. If you&apos;re on Diamond, reload the page
          and this will open.
        </p>
        <div className="pt-2 flex flex-wrap gap-2 justify-center">
          <button
            onClick={() => window.location.reload()}
            className="border border-outline-strong text-ink-primary font-semibold px-5 py-3 rounded-lg hover:bg-surface-hover transition-colors"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }

  // Paywall — logged in, tier resolved, and genuinely not Diamond
  if (!isDiamond) {
    return (
      <div className="card p-8 border-2 border-dashed border-gold/50 bg-gradient-glow text-center space-y-3 animate-slide-up">
        <div className="text-5xl"><Gem size={16} strokeWidth={2} aria-hidden="true" /></div>
        <h2 className="font-display text-h1 font-bold text-ink-primary">Mega Accumulator · Diamond only</h2>
        <p className="text-ink-secondary text-body-sm max-w-md mx-auto">
          5–50 leg moonshot slips targeting <b className="text-ink-primary">₦100,000+ total odds</b>.
          For punters who play the long shot. Ultra-low hit chance, ultra-high dream payout.
        </p>
        <div className="pt-2 flex flex-wrap gap-2 justify-center">
          <Link
            href="/subscribe/diamond"
            className="bg-gradient-premium text-surface-base font-bold px-5 py-3 rounded-lg shadow-glow-gold hover:brightness-110 transition-all"
          >
            Upgrade to Diamond · {pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "diamond").price)}
          </Link>
          <Link
            href="/pricing"
            className="border border-outline-strong text-ink-primary font-semibold px-5 py-3 rounded-lg hover:bg-surface-hover transition-colors"
          >
            Compare all tiers
          </Link>
        </div>
        <div className="text-caption text-ink-tertiary">Also included in Diamond: the Top 5 daily report and up to 40 daily picks.</div>
      </div>
    );
  }

  // Diamond user — show the Dream Payout Builder
  return (
    <div className="space-y-6">
      <section className="card p-6 border-gold/40 space-y-5">
        <div>
          <div className="text-caption text-ds-warn font-bold tracking-widest uppercase mb-1"><Gem size={16} strokeWidth={2} aria-hidden="true" /> DREAM PAYOUT BUILDER</div>
          <p className="text-ink-secondary text-body-sm">
            How much do you want to win? Pick a payout — we&apos;ll back-solve the leg count and selections needed to hit it.
          </p>
        </div>

        <div>
          <div className="flex items-baseline justify-between mb-2">
            <label className="text-caption text-ink-secondary uppercase tracking-widest font-semibold">
              I want to win…
            </label>
            <span className="text-caption text-ink-tertiary">
              from ₦{stake.toLocaleString("en-NG")} stake
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {DREAM_PAYOUT_PRESETS.map((p) => {
              const active = payout === p;
              const multiplier = Math.round(p / stake);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPayout(p)}
                  aria-pressed={active}
                  className={`rounded-lg py-3 px-3 text-center transition-all border ${
                    active
                      ? "bg-gradient-premium text-surface-base border-gold shadow-glow-gold"
                      : "bg-surface-base border-outline-subtle text-ink-primary hover:border-gold"
                  }`}
                >
                  <div className="font-display font-bold text-body-lg tabular-nums">
                    ₦{p >= 1_000_000 ? `${(p / 1_000_000).toFixed(0)}M` : `${(p / 1000).toFixed(0)}k`}
                  </div>
                  <div className={`text-caption mt-0.5 ${active ? "text-surface-base/80" : "text-ink-tertiary"}`}>
                    ~{multiplier.toLocaleString("en-NG")}× stake
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-caption text-ink-tertiary">Or custom:</span>
            <div className="flex items-center gap-1 bg-surface-base border border-outline-subtle rounded-md px-2 py-1">
              <span className="text-ink-tertiary text-body-sm">₦</span>
              <input
                type="text"
                inputMode="numeric"
                aria-label="Custom payout target in naira"
                placeholder="e.g. 250000"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") applyCustomPayout(); }}
                className="bg-transparent text-ink-primary text-body-sm w-28 outline-none"
              />
            </div>
            <button
              type="button"
              onClick={applyCustomPayout}
              className="min-h-11 text-body-sm font-semibold text-ds-warn hover:text-ds-warn/80 px-3"
            >
              Set
            </button>
          </div>

          <div className="mt-3 text-body-sm text-ink-primary bg-surface-base border border-outline-subtle rounded-md px-3 py-2">
            Target: <b className="text-brand-gradient">₦{payout.toLocaleString("en-NG")}</b> payout on ₦{stake.toLocaleString("en-NG")} stake · needs total odds ~<b className="tabular-nums">{impliedMultiplier.toLocaleString("en-NG")}</b>
          </div>
        </div>

        {pool.length === 0 && (
          <div className="text-body-sm text-ink-tertiary">Loading picks pool…</div>
        )}
      </section>

      {slips.length === 0 && pool.length > 0 && (
        <div className="card p-6 border-gold/40 text-center text-ds-warn">
          Couldn&apos;t build a slip that hits ₦{payout.toLocaleString("en-NG")} from this week&apos;s pool. Try a smaller target or wait for the next matchday drop.
        </div>
      )}

      {slips.length > 0 && (
        <div className="flex items-baseline justify-between">
          <div className="text-caption text-ds-warn font-bold tracking-widest uppercase">
            {slips.length} slip{slips.length === 1 ? "" : "s"} · targeting ₦{payout.toLocaleString("en-NG")}
          </div>
          <div className="text-caption text-ink-tertiary">Ranked by hit chance · pick the one you like</div>
        </div>
      )}

      {slips.map((slip, idx) => {
        const actualPayout = Math.round(slip.total_odds * stake);
        return (
        <div key={idx} className="card p-6 border-2 border-gold/50 bg-gradient-glow space-y-5">
          <div className="flex flex-wrap justify-between items-baseline gap-3">
            <div>
              <div className="text-caption text-ds-warn uppercase tracking-widest font-bold">
                <Gem size={16} strokeWidth={2} aria-hidden="true" /> Option {idx + 1} · {slip.legs.length} legs
              </div>
              <div className="font-display text-h1 font-bold mt-1 tabular-nums text-ds-warn">
                {slip.total_odds.toFixed(2)}
                <span className="text-ink-tertiary text-body-lg font-normal ml-2">total odds</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-caption text-ink-tertiary">₦{stake.toLocaleString("en-NG")} stake →</div>
              <div className="text-brand-gradient font-display text-h1 font-bold tabular-nums">
                ₦{actualPayout.toLocaleString("en-NG")}
              </div>
              <div className="text-caption text-ink-tertiary mt-1">if all {slip.legs.length} legs hit</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Chip
              label="Hit chance (adjusted)"
              value={`${(slip.combined_prob * 100).toPrecision(2)}%`}
            />
            <Chip
              label={`Hits ₦${payout >= 1_000_000 ? `${(payout / 1_000_000).toFixed(0)}M` : `${(payout / 1000).toFixed(0)}k`} target`}
              value={slip.meets_target ? "Yes" : "Close"}
              highlight={slip.meets_target}
              negative={!slip.meets_target}
            />
            {slip.banker_legs > 0 && (
              <Chip
                label="75%+ estimated chance"
                value={`${slip.banker_legs} of ${slip.legs.length}`}
                highlight
              />
            )}
          </div>

          {!slip.meets_target && (
            <div className="text-caption text-ds-warn bg-gold/10 border border-gold/40 rounded-lg px-3 py-2">
              This slip pays ₦{actualPayout.toLocaleString("en-NG")} — {actualPayout < payout ? "short of" : "past"} your ₦{payout.toLocaleString("en-NG")} target with {slip.legs.length} legs. Try a different target.
            </div>
          )}

          <div className="space-y-1.5 max-h-[500px] overflow-y-auto pr-1">
            {slip.legs.map((leg, li) => (
              <div key={li} className="flex items-center gap-2 p-2.5 bg-surface-base rounded-md border-l-2 border-l-gold/50">
                <div className="text-ink-tertiary text-caption w-6 shrink-0 tabular-nums">{li + 1}.</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm">{leg.flag}</span>
                    <span className="text-ink-tertiary text-caption truncate">
                      {leg.home} vs {leg.away}
                    </span>
                    {leg.date && (
                      <span className="text-[10px] uppercase tracking-widest bg-ng-green/10 text-ds-accent border border-ng-green/30 px-1.5 py-0.5 rounded-full font-semibold">
                        {formatFixtureDate(leg.date)}
                      </span>
                    )}
                    {displayPickTerms(leg).market && (
                      <span className="text-[10px] uppercase tracking-widest bg-gold/15 border border-gold/30 text-ds-warn px-1.5 py-0.5 rounded-full">
                        {displayPickTerms(leg).market}
                      </span>
                    )}
                  </div>
                  <div className="text-body-sm font-semibold text-ink-primary truncate">
                    {displayPickTerms(leg).selection}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-ds-warn font-bold tabular-nums text-body-sm">@ {leg.fair_odds.toFixed(2)}</div>
                  <div className="text-ink-tertiary text-caption">{Math.round(leg.pick_prob * 100)}%</div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => copyMega(slip, idx)}
              className="min-h-11 bg-gradient-premium text-surface-base font-bold px-4 rounded-md text-body-sm shadow-glow-gold hover:brightness-110 transition-all"
            >
              {copiedIdx === idx ? "Copied" : "Copy for WhatsApp"}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(formatMegaSlipForShare(slip, stake))}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center bg-surface-base border border-outline-strong hover:border-gold text-ink-primary px-4 rounded-md text-body-sm font-semibold transition-colors"
            >
              <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share on WhatsApp
            </a>
            <SlipAuditButton legs={slip.legs} totalOdds={slip.total_odds} stake={stake} />
          </div>
        </div>
        );
      })}

      {slips.length > 0 && (
        <div className="text-caption text-ink-tertiary text-center pt-2">
          <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" /> Dream Payout slips are intentionally low-probability, high-payout. Stake only what you can lose comfortably.
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] text-ink-tertiary uppercase tracking-widest font-semibold">{label}</div>
      <div className="text-body-sm text-ink-primary font-semibold mt-0.5 truncate">{value}</div>
    </div>
  );
}
