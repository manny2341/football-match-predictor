"use client";

import { Activity, Lock, Search, ShieldCheck, SlidersHorizontal, Target } from "lucide-react";
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api, type Pick, type PicksEnvelope } from "@/lib/api";
import { usePreferences } from "@/lib/usePreferences";
import { personalizePicks, type PersonalizedPick } from "@/lib/personalize";
import { matchesFixtureDateFilter } from "@/lib/format";
import { FixtureDateFilter, useFixtureDateFilter } from "@/components/FixtureDateFilter";
import { PickListSkeleton } from "@/components/Skeleton";
import { qualifiesForTier, RISK_TIERS, TIER_CONFIG } from "@/lib/accumulator";
import type { RiskTolerance } from "@/lib/preferences";
import { EmptyState } from "@/components/EmptyState";
import { InternationalBreakNotice } from "@/components/home/InternationalBreakNotice";
import type { InternationalBreak } from "@/lib/internationalBreak";
import { useSession } from "@/lib/useSession";
import { ReferralNudge } from "@/components/referral/ReferralNudge";
import { authHeader } from "@/lib/supabase";
import { StatsBar } from "@/components/picks/StatsBar";
import { PreferencesCard } from "@/components/picks/PreferencesCard";
import { PremiumMatchCard } from "@/components/picks/PremiumMatchCard";
import { LeagueRecordNote } from "@/components/picks/LeagueRecordLine";
import { widenedFeedNote } from "../../../shared/widenedFeed";
import { DiamondToolsPanel } from "@/components/picks/DiamondToolsPanel";
import { LockedPicksCard } from "@/components/picks/LockedPicksCard";
import { trackUpgradeClick } from "@/lib/upgradeCta";
import { SlipTray } from "@/components/predict/SlipTray";
import { FilterChip, ChipRow } from "@/components/picks/FilterChips";
import { groupPicksByFixture } from "@/lib/groupPicks";
import { planFrom, formatMonthly, formatNaira, weekPassFrom } from "@/lib/pricing";
import { usePricing } from "@/lib/usePricing";
import { accountEntitlements, type AccountEntitlements } from "@/lib/entitlements";
import { NotificationOptInPrompt } from "@/components/notifications/NotificationOptInPrompt";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

const MARKET_FAMILIES = [
  { key: "1x2",       label: "Full-time (1X2)",   match: (m: string) => m === "1X2" || m === "" },
  { key: "dc",        label: "Double chance",     match: (m: string) => m === "Double Chance" },
  { key: "btts",      label: "BTTS / GG–NG",      match: (m: string) => m.toLowerCase().includes("btts") || m.toLowerCase().includes("both teams") },
  { key: "totals",    label: "Total goals O/U",   match: (m: string) => m.startsWith("Over/Under") || m.toLowerCase().includes("over") || m.toLowerCase().includes("under") },
  { key: "handicap",  label: "Asian handicap",    match: (m: string) => m.toLowerCase().includes("handicap") || m.toLowerCase().includes("asian") },
  { key: "cs",        label: "Correct score",    match: (m: string) => m === "Correct Score" },
];

const CONFIDENCE_CHIPS = [
  { key: 0,  label: "Any" },
  { key: 50, label: "50%+" },
  { key: 65, label: "65%+" },
  { key: 80, label: "80%+" },
];

function matchesMarketFamilies(pick: Pick, activeKeys: string[]): boolean {
  if (activeKeys.length === 0) return true;
  const m = pick.market || "";
  return activeKeys.some((k) => MARKET_FAMILIES.find((f) => f.key === k)?.match(m));
}

function labelForTier(tier: string): string {
  switch (tier) {
    case "diamond":  return "Diamond";
    case "gold":     return "Gold";
    case "silver":   return "Silver";
    case "free":     return "Free";
    // An unidentified or pre-launch account gets the free allowance, so
    // that is what it is called. "Waitlist" told a live user they were queuing.
    default:         return "Free";
  }
}

/** Human-readable "updated N ago" — small, live-updating chip that never lies. */
function formatFreshness(fetchedAt: Date | null): string | null {
  if (!fetchedAt) return null;
  const diffSec = Math.max(0, (Date.now() - fetchedAt.getTime()) / 1000);
  if (diffSec < 45) return "just now";
  if (diffSec < 90) return "a minute ago";
  const minutes = Math.round(diffSec / 60);
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  return `${hours}h ago`;
}

export interface PicksSeed {
  picks: Pick[];
  envelope: PicksEnvelope | null;
  /** Tier resolved server-side from the caller's token, so the plan badge is
   *  correct on first paint instead of flashing Waitlist until /me answers. */
  tier: { tier: string; label: string } | null;
}

export default function PicksClient({ seed, intlBreak = null }: { seed?: PicksSeed | null; intlBreak?: InternationalBreak | null }) {
  // `loading` matters as much as `user`. Without it a null user during session
  // restore is indistinguishable from a logged-out one, so a Diamond account
  // fetched /picks anonymously, got the genuine waitlist payload back, and
  // rendered "Waitlist · 3 picks/day" as a resolved answer.
  const { user, loading: sessionLoading } = useSession();
  const preferenceState = usePreferences(
    sessionLoading ? undefined : (user?.email ?? null),
  );
  const [mode, setMode] = useState<"backtest" | "upcoming">("upcoming");
  const pricing = usePricing();
  // The plan's full allowance by default. This started at 10 for everyone,
  // so Gold (25) and Diamond (40) saw 10 unless they found the slider below
  // the list. The seed carries the caller's limit; the effect further down
  // raises it once the plan is known, unless the reader has moved the slider.
  const [n, setN] = useState(seed?.envelope?.tier_limit ?? 10);
  const nChosen = useRef(false);
  const [rawPicks, setRawPicks] = useState<Pick[] | null>(seed?.picks ?? null);
  const [envelope, setEnvelope] = useState<PicksEnvelope | null>(seed?.envelope ?? null);
  // How many leagues actually carry fixtures right now. Shown in the empty
  // state because "no games today" and "we only looked at a few leagues" are
  // indistinguishable from the reader's side, and the second is what people
  // reasonably assume when a whole day comes back empty.
  const [leaguesCovered, setLeaguesCovered] = useState<number | null>(null);
  /** Everything we cover, fixtures or not — so the line below can explain why
   *  the active number is smaller instead of looking like a contradiction. */
  const [leaguesTotal, setLeaguesTotal] = useState<number | null>(null);
  const [minConfidence, setMinConfidence] = useState(0);
  // Same eligibility rule the Accumulator uses — imported, not restated.
  const [riskTier, setRiskTier] = useState<RiskTolerance | null>(null);
  const [activeMarkets, setActiveMarkets] = useState<string[]>([]);
  const [activeLeagues, setActiveLeagues] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const deferredSearchQuery = useDeferredValue(searchQuery.trim().toLocaleLowerCase("en"));
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [freshnessTick, setFreshnessTick] = useState(0);
  // Tier is fetched separately via /me so we never fall through to the
  // Waitlist banner while a paid user's /picks response is in flight or
  // returns something stale. null = not yet resolved.
  const [meTier, setMeTier] = useState<{
    tier: string;
    label: string;
    entitlements?: AccountEntitlements;
  } | null>(seed?.tier ?? null);
  const [meFailed, setMeFailed] = useState(false);

  // /me had no timeout and no retry, and swallowed failures. One blip — a
  // Railway cold start is 10-15s — left meTier null, the /picks envelope's
  // waitlist value won the fallback chain, and a Diamond member was shown
  // the free tier: 3 picks a day and an upgrade prompt for a plan they pay
  // for. A failed request must never downgrade someone.
  useEffect(() => {
    // "Session not restored yet" is not "signed out". This cleared the
    // server-seeded tier on the very first effect run — before Supabase had
    // read the cookie — so the tier page.tsx resolved from a verified token
    // was thrown away every time and refetched after hydration. That is what
    // kept tierResolved false through first paint.
    if (sessionLoading || !preferenceState.ready) return;
    if (!user?.email) { setMeTier(null); setMeFailed(false); return; }
    let cancelled = false;
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
    const url = `${apiUrl.replace(/\/$/, "")}/me?email=${encodeURIComponent(user.email)}`;
    (async () => {
      for (const ms of [15_000, 8_000]) {
        try {
          const r = await fetch(url, {
            cache: "no-store",
            headers: await authHeader(),
            signal: AbortSignal.timeout(ms),
          });
          if (!r.ok) continue;
          const d = await r.json();
          if (cancelled || !d) return;
          const raw = (d.tier || "waitlist").toString().trim().toLowerCase();
          const valid = ["waitlist", "free", "silver", "gold", "diamond"].includes(raw) ? raw : "waitlist";
          const entitlements = accountEntitlements(d.entitlements);
          if (!entitlements) continue;
          setMeTier({ tier: valid, label: d.tier_label || labelForTier(valid), entitlements });
          setMeFailed(false);
          return;
        } catch { /* retry on the shorter budget */ }
      }
      // Couldn't establish the tier. Say so rather than assuming the cheapest.
      if (!cancelled) setMeFailed(true);
    })();
    return () => { cancelled = true; };
  }, [sessionLoading, user?.email]);

  useEffect(() => {
    api.leagues()
      .then((ls) => {
        setLeaguesCovered(ls.filter((l) => l.has_fixtures !== false).length);
        setLeaguesTotal(ls.length);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Wait for the session before asking for picks. Firing early sends no
    // email, and the backend correctly answers with the 3-pick waitlist slate —
    // so a paid user briefly saw a free user's feed and tier.
    if (sessionLoading) return;
    // Deliberately NOT clearing rawPicks here. It used to reset to null so the
    // skeleton showed while refetching, which would throw away the
    // server-rendered picks and reintroduce exactly the blank wait this page
    // was changed to remove.
    api.picks({
      mode,
      n: Math.max(n * 3, 20),
      // The threshold goes to the server so it selects from the whole
      // published slate before the tier cap trims it. Filtering here would
      // filter the already-trimmed list, which is the bug this fixes.
      minConf: minConfidence || undefined,
      // Sent to the server for the same reason as the confidence floor: the
      // tier cap is applied there, so a band filtered in the browser filters a
      // list the band's picks never reached.
      minOdds: riskTier ? TIER_CONFIG[riskTier].minOdds : undefined,
      maxOdds: riskTier ? TIER_CONFIG[riskTier].maxOdds : undefined,
      email: user?.email || undefined,
    })
      .then((env) => {
        setEnvelope(env);
        // A failed refresh must not erase an accountable server-rendered
        // slate that is already on screen. Keep it and expose the failure only
        // when there was no usable seed to begin with.
        setRawPicks((previous) => env.unavailable ? (previous ?? []) : env.picks);
        if (!env.unavailable) setFetchedAt(new Date());
      })
      // Do NOT blank a server-rendered list because a refetch failed — that
      // replaces real content with an empty state for no reason.
      .catch(() => setRawPicks((prev) => prev ?? []));
  }, [mode, n, minConfidence, riskTier, user?.email, sessionLoading, preferenceState.ready]);

  // Re-tick every 30s so the "updated N ago" label stays honest.
  useEffect(() => {
    const id = setInterval(() => setFreshnessTick((v) => v + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const prefs = preferenceState.preferences;
  const hasPrefs = preferenceState.configured;
  const [dateFilter, setDateFilter] = useFixtureDateFilter("all");

  const filteredRaw = useMemo(() => {
    if (rawPicks == null) return null;
    return rawPicks.filter((p) => {
      if (mode === "upcoming" && !matchesFixtureDateFilter(p.date, dateFilter)) return false;
      if (p.pick_prob * 100 < minConfidence) return false;
      if (riskTier && !qualifiesForTier(p, riskTier)) return false;
      if (!matchesMarketFamilies(p, activeMarkets)) return false;
      if (activeLeagues.length > 0 && !activeLeagues.includes(p.league)) return false;
      if (deferredSearchQuery) {
        const searchable = [p.home, p.away, p.league, p.league_name, p.market, p.selection, p.pick_team]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase("en");
        if (!searchable.includes(deferredSearchQuery)) return false;
      }
      return true;
    });
  }, [rawPicks, mode, dateFilter, minConfidence, riskTier, activeMarkets, activeLeagues, deferredSearchQuery]);

  // Counted AFTER the confidence, market and league filters, so each chip says
  // how many picks you'd actually get by clicking it.
  //
  // These used to count rawPicks — everything the API returned, before any
  // filter. With a confidence floor or a market selection active the chip could
  // read "Today (5)" while the list underneath showed one, which looks like
  // picks going missing rather than filters doing their job. The date is the
  // only filter deliberately excluded: that's the one each chip represents.
  const dateFilterCounts = useMemo(() => {
    if (rawPicks == null) return {};
    const passesNonDateFilters = (p: Pick) =>
      p.pick_prob * 100 >= minConfidence
      && (!riskTier || qualifiesForTier(p, riskTier))
      && matchesMarketFamilies(p, activeMarkets)
      && (activeLeagues.length === 0 || activeLeagues.includes(p.league))
      && (!deferredSearchQuery || [p.home, p.away, p.league, p.league_name, p.market, p.selection, p.pick_team]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("en")
        .includes(deferredSearchQuery));
    const base = rawPicks.filter(passesNonDateFilters);
    return {
      today:    base.filter((p) => matchesFixtureDateFilter(p.date, "today")).length,
      tomorrow: base.filter((p) => matchesFixtureDateFilter(p.date, "tomorrow")).length,
      weekend:  base.filter((p) => matchesFixtureDateFilter(p.date, "weekend")).length,
      all:      base.length,
    };
  }, [rawPicks, minConfidence, riskTier, activeMarkets, activeLeagues, deferredSearchQuery]);

  const availableLeagues = useMemo(() => {
    if (rawPicks == null) return [];
    const seen = new Map<string, { code: string; name: string; flag: string }>();
    for (const p of rawPicks) if (!seen.has(p.league)) {
      seen.set(p.league, { code: p.league, name: p.league_name, flag: p.flag });
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rawPicks]);

  const picks: PersonalizedPick[] = personalizePicks(filteredRaw ?? [], prefs, n, { explainBand: hasPrefs });
  // Entitlement and the prediction cap have already been enforced by the API.
  // Group only those allowed rows; grouping must never become a way to reveal
  // additional markets that the browser did not receive.
  const fixtureGroups = useMemo(() => groupPicksByFixture(picks), [picks]);
  // Paid lists get one line per prediction with details on tap: the full
  // card is ~480px, which put Diamond's 40 picks at 24 phone screens.
  const compactList = picks.length > 6;
  const filtersActive = searchQuery.trim().length > 0 || minConfidence > 0 || riskTier !== null || activeMarkets.length > 0 || activeLeagues.length > 0;
  const visibleConfidenceScores = picks
    .map((pick) => Math.round(pick.pick_prob * 100))
    .filter((score) => Number.isFinite(score));
  const visibleConfidenceRange = visibleConfidenceScores.length > 0
    ? {
        min: Math.min(...visibleConfidenceScores),
        max: Math.max(...visibleConfidenceScores),
      }
    : null;

  /**
   * The soonest date we actually have picks for, and how many land on it.
   *
   * The date filter persists in localStorage, so a "Today" chosen last week is
   * still applied on a day with no fixtures — and 4 Aug 2026 had zero across
   * all 35 leagues. The page then rendered "Your leagues are between seasons,
   * personalise your feed", which is a diagnosis it never made: the seasons
   * started three days later, the pool held 25 picks, and changing settings
   * would not have surfaced one of them. Naming the next matchday is both true
   * and the thing the reader wants.
   */
  const nextFixture = useMemo(() => {
    const now = Date.now();
    const upcoming = (rawPicks ?? [])
      .map((p) => (p.date ? new Date(p.date) : null))
      .filter((d): d is Date => !!d && !isNaN(d.getTime()) && d.getTime() >= now - 6 * 3600_000)
      .sort((a, b) => a.getTime() - b.getTime());
    if (!upcoming.length) return null;
    const first = upcoming[0];
    const sameDay = upcoming.filter((d) => d.toDateString() === first.toDateString()).length;
    return { date: first, count: sameDay };
  }, [rawPicks]);

  // The date window emptied the feed on its own — every other filter is off,
  // and widening the window would bring picks back.
  const emptiedByDateWindow =
    picks.length === 0 && !filtersActive && dateFilter !== "all" && (rawPicks?.length ?? 0) > 0;

  // personalizePicks ALSO filters — by risk band, favourite leagues and
  // preferred markets from Settings — and it does so silently. That is how the
  // page could offer "Today (5)" and show one pick: four were removed by
  // preferences the user set once and has no reminder of. It only broadens
  // when the result would be empty, so a single surviving pick never triggers
  // the fallback. Say what happened, and where to change it.
  const hiddenByPrefs = Math.max(
    0,
    (filteredRaw?.length ?? 0) - picks.length - Math.max(0, (filteredRaw?.length ?? 0) - n),
  );
  const widenedNote = mode === "upcoming" ? widenedFeedNote(envelope?.preferences_widened) : null;
  function clearFilters() {
    setSearchQuery("");
    setMinConfidence(0);
    setActiveMarkets([]);
    setActiveLeagues([]);
  }

  const scored = picks.filter((p) => p.correct !== null).length;
  const correct = picks.filter((p) => p.correct).length;

  // Prefer /me (fetched via its own dedicated useEffect above) as the tier
  // source of truth. The /picks envelope's tier lags on paid users when the
  // picks fetch races the session — that's why a Diamond user was seeing
  // 'Waitlist · 3 picks/day' until the picks call resolved.
  const envelopeTier = envelope?.tier ? envelope.tier.toString().trim().toLowerCase() : null;
  // "waitlist" is only the answer once we KNOW there's no session. While it's
  // still restoring, the honest state is "loading" — showing a downgrade to a
  // paying customer is worse than showing a spinner.
  // A signed-in user is never demoted by a failed lookup. The /picks envelope
  // reports waitlist when it was fetched without an email or the API was
  // cold, so for a logged-in account it is only trusted once it says
  // something a free account could not be.
  const envelopeTrustworthy =
    !user?.email || (envelopeTier != null && envelopeTier !== "waitlist" && envelopeTier !== "free");
  // meTier first, session second. It is either seeded by the server from a
  // verified token or fetched from /me — both authoritative — so waiting on
  // the session to trust it only delays what we already know. That delay is
  // what made Top5DailyPanel mount after first paint and shove the picks list
  // down the page on every Diamond load.
  const tier = meTier?.tier
    || (sessionLoading
      ? "loading"
      : (envelopeTrustworthy ? envelopeTier : null)
        || (user?.email ? "loading" : "waitlist"));
  const tierResolved = tier !== "loading";
  // Authenticated allowance comes from the numeric, versioned /me contract.
  // The picks envelope remains authoritative for anonymous/server-rendered
  // slates; marketing copy is never parsed to decide access.
  const tierLimit = meTier?.entitlements?.picks.daily_limit ?? envelope?.tier_limit ?? 3;
  const tierLabel = meTier?.label
    ?? envelope?.tier_label
    ?? (tier === "loading" ? "Loading…" : labelForTier(tier));
  const isPaid = tier === "silver" || tier === "gold" || tier === "diamond";
  useEffect(() => {
    if (tierResolved && !nChosen.current) setN(tierLimit);
  }, [tierResolved, tierLimit]);
  const nextTierUp = tier === "waitlist" || tier === "free"
    ? { key: "silver",  label: "Silver",  picks: planFrom(pricing, "silver").picks_per_day, price: pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "silver").price) }
    : tier === "silver"
    ? { key: "gold",    label: "Gold",    picks: planFrom(pricing, "gold").picks_per_day, price: pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "gold").price) }
    : null;

  const freshness = formatFreshness(fetchedAt);
  const modeLabel = mode === "upcoming" ? "Today's AI Picks" : "Recent Results";
  // Paid plans are capped per match day, with a larger weekend allowance.
  const weekendLimit = meTier?.entitlements?.picks.weekend_daily_limit ?? envelope?.tier_limit_weekend;
  const allowanceLabel = !tierResolved
    ? "Confirming allowance"
    : weekendLimit && weekendLimit > tierLimit
      ? `Up to ${tierLimit} picks a day, ${weekendLimit} on Sat & Sun`
      : `Up to ${tierLimit} picks a day`;

  return (
    <CinematicPageShell variant="picks" contentClassName="picks-workspace space-y-5" maxWidthClassName="max-w-7xl">
      <section className="grid gap-3 lg:grid-cols-[minmax(0,1.65fr)_minmax(19rem,0.85fr)]" aria-label="AI Picks overview">
        <header className="picks-command-card relative overflow-hidden rounded-xl border p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="hidden h-11 w-11 shrink-0 place-items-center rounded-lg border border-ng-green/30 bg-ng-green/10 text-ds-accent sm:grid">
              <Activity size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              {/* No "Live slate" badge: a pulsing dot on a list published once
                  a day said live while "Updated …" below already said when. */}
              <h1 className="font-display text-h2 font-bold leading-tight text-ink-primary sm:text-h1 lg:text-[38px]">
                {modeLabel}
              </h1>
              <p className="mt-2 hidden max-w-2xl text-body-sm leading-relaxed text-ink-secondary sm:block">
                Model-published football picks with an estimated chance and calculated fair odds for every selection.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-tertiary sm:mt-4 sm:border-t sm:border-outline-subtle sm:pt-4">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck size={14} className="text-ds-accent" aria-hidden="true" />
                  Recorded before kickoff
                </span>
                {freshness ? (
                  <span>
                    Updated {freshness}
                    <span className="sr-only" data-tick={freshnessTick} />
                  </span>
                ) : null}
              </div>
              {/* Below lg the plan card is folded into this line. */}
              <div className="mt-1 flex flex-wrap items-center gap-x-3 text-caption sm:mt-3 lg:hidden" aria-label="Subscription and allowance">
                <span className="font-semibold text-ink-primary">
                  {tierResolved ? tierLabel : "Confirming plan…"}
                </span>
                <span className="text-ink-tertiary">{allowanceLabel}</span>
                {tierResolved && nextTierUp ? (
                  <Link href={`/subscribe/${nextTierUp.key}`} className="inline-flex min-h-11 items-center font-semibold text-ds-accent hover:underline">
                    Upgrade →
                  </Link>
                ) : null}
                {tierResolved && tier === "diamond" ? (
                  <a href="#diamond-tools" className="inline-flex min-h-11 items-center font-semibold text-ds-accent hover:underline">
                    Diamond tools ↓
                  </a>
                ) : null}
                {tierResolved && !nextTierUp && isPaid ? (
                  <Link href="/account" className="inline-flex min-h-11 items-center font-semibold text-ds-accent hover:underline">
                    Manage plan →
                  </Link>
                ) : null}
                {meFailed ? (
                  <p className="w-full leading-relaxed text-ds-warn">
                    We couldn&apos;t confirm your plan just now. Your access has not changed.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </header>

        <aside className="picks-command-card hidden rounded-xl border p-5 lg:block" aria-label="Subscription and allowance">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-caption font-semibold uppercase tracking-widest text-ink-tertiary">Current plan</p>
              <p className="mt-1 font-display text-h2 font-bold text-ink-primary">
                {tierResolved ? tierLabel : "Confirming…"}
              </p>
            </div>
            <div className={`grid h-10 w-10 place-items-center rounded-lg border ${tier === "gold" || tier === "diamond" ? "border-gold/35 bg-gold/10 text-ds-warn" : "border-outline-subtle bg-surface-hover text-ink-secondary"}`}>
              {tierResolved ? <ShieldCheck size={18} aria-hidden="true" /> : <span className="animate-pulse">…</span>}
            </div>
          </div>
          <div className="mt-5 border-t border-outline-subtle pt-4">
            <p className="text-caption uppercase tracking-widest text-ink-tertiary">Daily plan allowance</p>
            <p className="mt-1 text-body-sm font-semibold text-ink-primary">{allowanceLabel}</p>
            {meFailed ? (
              <p className="mt-2 text-caption leading-relaxed text-ds-warn">
                We couldn&apos;t confirm your plan just now. Your access has not changed.
              </p>
            ) : null}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {tierResolved && nextTierUp ? (
              <Link href={`/subscribe/${nextTierUp.key}`} className="inline-flex min-h-11 items-center rounded-md bg-ds-accent px-4 text-caption font-semibold text-ds-accent-fg hover:brightness-110">
                Upgrade plan
              </Link>
            ) : null}
            {tierResolved && !nextTierUp && isPaid ? (
              <Link href="/account" className="inline-flex min-h-11 items-center rounded-md border border-outline-strong px-4 text-caption font-semibold text-ink-primary hover:border-ng-green/50 hover:bg-surface-hover">
                Manage plan
              </Link>
            ) : null}
          </div>
        </aside>
      </section>

      {/* On a phone this panel and the title card filled the first screen,
          so pick #1 started under the tab bar. The heading is for screen
          readers there, the date chips keep to one row, and search moves in
          with the other filters. */}
      <section className="picks-filter-panel space-y-3 rounded-xl border p-3 sm:space-y-4 sm:p-4" aria-labelledby="upcoming-picks-heading">
        <div className="flex flex-wrap items-center gap-2">
        <h2 id="upcoming-picks-heading" className="sr-only mr-auto font-display text-h3 font-semibold text-ink-primary sm:not-sr-only">
          Upcoming picks
        </h2>
        {mode === "upcoming" && (
          <FixtureDateFilter
            value={dateFilter}
            onChange={setDateFilter}
            counts={dateFilterCounts}
          />
        )}
        {mode === "backtest" && scored > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 text-caption font-semibold px-3 py-2 rounded-full bg-gold/10 border border-gold/40 text-ds-warn">
            <span aria-hidden="true"><Target size={16} strokeWidth={2} aria-hidden="true" /></span>
            {correct}/{scored} correct
          </span>
        )}
        {/* Folded at every width now. Open on desktop, the search box and
            four chip rows filled the first screen and pick #1 started at
            1031px on a 900px window (rubric audit, 6 Nov 2026); on a phone
            they were already folded. The label says when a filter is on. */}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          icon={SlidersHorizontal}
          aria-expanded={filtersExpanded}
          aria-controls="advanced-pick-filters"
          onClick={() => setFiltersExpanded((expanded) => !expanded)}
          className="w-full sm:w-auto"
        >
          {filtersExpanded ? "Hide filters" : filtersActive ? "Adjust active filters" : "Search and filters"}
        </Button>
        </div>

      {/* Filter chips — inline, no dropdowns */}
      <div id="advanced-pick-filters" className={`${filtersExpanded ? "block" : "hidden"} space-y-3`}>
        <label className="relative block">
          <span className="sr-only">Search picks</span>
          <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-tertiary" aria-hidden="true" />
          <Input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search team, competition or market"
            className="pl-10"
          />
        </label>
        <ChipRow label="Risk" active={riskTier !== null} onClear={() => setRiskTier(null)}>
          {RISK_TIERS.map((t) => (
            <FilterChip key={t.key} active={riskTier === t.key}
                        onClick={() => setRiskTier(riskTier === t.key ? null : t.key)}>
              {t.label}
            </FilterChip>
          ))}
        </ChipRow>

        <ChipRow label="Minimum estimated chance" active={minConfidence > 0} onClear={() => setMinConfidence(0)}>
          {CONFIDENCE_CHIPS.map((c) => (
            <FilterChip key={c.key} active={minConfidence === c.key} onClick={() => setMinConfidence(c.key)}>
              {c.label}
            </FilterChip>
          ))}
        </ChipRow>
        <ChipRow label="Market" active={activeMarkets.length > 0} onClear={() => setActiveMarkets([])}>
          {MARKET_FAMILIES.map((f) => (
            <FilterChip
              key={f.key}
              active={activeMarkets.includes(f.key)}
              onClick={() => setActiveMarkets((prev) =>
                prev.includes(f.key) ? prev.filter((k) => k !== f.key) : [...prev, f.key]
              )}
            >
              {f.label}
            </FilterChip>
          ))}
        </ChipRow>
        {availableLeagues.length > 1 && (
          <ChipRow label="League" active={activeLeagues.length > 0} onClear={() => setActiveLeagues([])}>
            {availableLeagues.map((l) => (
              <FilterChip
                key={l.code}
                active={activeLeagues.includes(l.code)}
                onClick={() => setActiveLeagues((prev) =>
                  prev.includes(l.code) ? prev.filter((c) => c !== l.code) : [...prev, l.code]
                )}
              >
                <span aria-hidden="true">{l.flag}</span>
                <span>{l.name}</span>
              </FilterChip>
            ))}
          </ChipRow>
        )}
      </div>
      </section>

      {/* International break: why "Today (0)", and what is on instead. */}
      {mode === "upcoming" && intlBreak && <InternationalBreakNotice info={intlBreak} />}

      {/* Transparency strip — raw pool vs personalised count. Answers 'is the
          model struggling?' with real numbers: whether the low count is a
          quiet-week reality or a filter that's chopping too hard. */}
      {rawPicks != null && rawPicks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-caption text-ink-tertiary">
          <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
            <span>
              <b className="text-ink-primary tabular-nums">{picks.length}</b>{" "}
              pick{picks.length === 1 ? "" : "s"}
              {fixtureGroups.length !== picks.length && (
                <> across <b className="text-ink-primary tabular-nums">{fixtureGroups.length}</b> match{fixtureGroups.length === 1 ? "" : "es"}</>
              )}
              {filtersActive && (
                <span> · <b className="text-ink-tertiary tabular-nums">{rawPicks.length - (filteredRaw?.length ?? 0)}</b> hidden by filters</span>
              )}
            </span>
            {minConfidence > 0 && visibleConfidenceRange && (
              <span className="rounded-full border border-ng-green/25 bg-ng-green/8 px-2 py-1 text-ink-secondary">
                Minimum estimated chance <b className="text-ds-accent tabular-nums">{minConfidence}%</b>
                {" · "}shown range{" "}
                <b className="text-ink-primary tabular-nums">
                  {visibleConfidenceRange.min === visibleConfidenceRange.max
                    ? `${visibleConfidenceRange.min}%`
                    : `${visibleConfidenceRange.min}–${visibleConfidenceRange.max}%`}
                </b>
              </span>
            )}
          </div>
          {widenedNote && (
            <p data-widened-feed className="mb-3 rounded-ds-md border border-ds-border bg-ds-raised px-3 py-2 text-caption text-ink-secondary">
              {widenedNote}{" "}
              <Link href="/settings" className="text-ds-accent underline underline-offset-2">Change your favourites</Link>
            </p>
          )}
          {hiddenByPrefs > 0 && (
            <div className="mb-3 rounded-ds-md border border-ds-border bg-ds-raised px-3 py-2 text-caption text-ink-secondary">
              {hiddenByPrefs} more pick{hiddenByPrefs === 1 ? "" : "s"} today {hiddenByPrefs === 1 ? "was" : "were"} hidden by your
              {" "}<Link href="/settings" className="text-ds-accent underline underline-offset-2">personalisation settings</Link>
              {" "}(risk profile, favourite leagues or preferred markets).
            </div>
          )}
          {picks.length < 10 && rawPicks.length > picks.length && filtersActive && (
            <button
              onClick={clearFilters}
              className="inline-flex min-h-11 items-center text-caption text-ds-accent hover:underline font-semibold"
            >
              Clear filters to see all →
            </button>
          )}
        </div>
      )}

      {/* Feed */}
      {rawPicks == null ? (
        <PickListSkeleton count={5} />
      ) : picks.length === 0 ? (
        envelope?.unavailable ? (
          /* An empty list because we could not reach the model is not the same
             as an empty list because nobody is playing, and the reader cannot
             tell them apart. Previously this case was papered over with a
             bundled snapshot, which is how already-played July fixtures came
             to sit under "Upcoming Picks". */
          <div className="rounded-ds-lg border border-ds-warn/40 bg-ds-raised p-6 text-center">
            <h3 className="text-ds-lg font-semibold text-ink-primary">
              Couldn&apos;t reach the model
            </h3>
            <p className="mt-2 text-body-sm text-ink-secondary max-w-md mx-auto leading-relaxed">
              Today&apos;s picks couldn&apos;t be loaded, so none are shown — rather than
              showing you an old slate. The model may be waking up; this usually
              clears in under a minute.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-ds-md bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-[1.08] transition-[filter] duration-ds"
            >
              Try again
            </button>
          </div>
        ) : emptiedByDateWindow ? (
          <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-6 text-center">
            <h3 className="text-ds-lg font-semibold text-ink-primary">
              No fixtures {dateFilter === "today" ? "today" : dateFilter === "tomorrow" ? "tomorrow" : "this weekend"}
            </h3>
            <p className="mt-2 text-body-sm text-ink-secondary max-w-md mx-auto leading-relaxed">
              {nextFixture ? (
                <>
                  Nothing is scheduled — the model is working normally. The next{" "}
                  <b className="text-ink-primary tabular-nums">{nextFixture.count}</b>{" "}
                  pick{nextFixture.count === 1 ? " lands" : "s land"} on{" "}
                  <b className="text-ink-primary">
                    {nextFixture.date.toLocaleDateString(undefined, {
                      weekday: "long", day: "numeric", month: "long",
                    })}
                  </b>.
                </>
              ) : (
                <>Nothing is scheduled in this window. The model is working normally.</>
              )}
            </p>
            {/* Says "leagues and competitions", because three of these are the
                UEFA competitions and calling them leagues is what made this
                number look like it contradicted the homepage. And it names the
                total, so a smaller active count reads as "the rest are between
                seasons" rather than "coverage shrank". */}
            {leaguesCovered != null && (
              <p className="mt-2 text-caption text-ink-tertiary">
                Checked all {leaguesCovered} of {leaguesTotal ?? leaguesCovered} leagues
                and competitions we cover — the rest have no fixtures scheduled
                right now.
              </p>
            )}
            <button
              type="button"
              onClick={() => setDateFilter("all")}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-ds-md bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-[1.08] transition-[filter] duration-ds"
            >
              Show all {rawPicks?.length ?? 0} upcoming picks
            </button>
          </div>
        ) : filtersActive ? (
          <EmptyState
            kind="picks"
            title="No picks match these filters"
            subtitle="Try clearing a chip above or widening your risk band."
            ctaLabel="Clear all filters"
            ctaOnClick={clearFilters}
          />
        ) : (
          <>
            <EmptyState
              kind="picks"
              title="No predictions today"
              subtitle="Your leagues are between seasons. Personalise your feed to unlock the active competitions."
              ctaHref="/settings"
              ctaLabel="Personalise feed"
            />
            {/* An empty feed is where new users assume something is broken. The
                handbook explains the season gate and why we withhold picks. */}
            <p className="mt-4 text-center text-body-sm text-ink-tertiary">
              New to BankerAI?{" "}
              <a
                href="/handbook"
                                className="text-ds-warn underline underline-offset-2 hover:text-ds-warn/90"
              >
                Read the handbook
              </a>{" "}
              to see how picks are chosen — and why we hold them back when there&apos;s no value.
            </p>
          </>
        )
      ) : (
        <div className="space-y-3">
          {fixtureGroups.map((group, i) => (
            <Fragment key={group.fixtureId}>
              <PremiumMatchCard
                fixtureId={group.fixtureId}
                picks={group.picks}
                rank={i + 1}
                compact={compactList}
              />
            </Fragment>
          ))}

          <LeagueRecordNote className="px-1" />

          {/* After the list, not between pick #1 and #2, where it split the
              feed a reader came for. */}
          {mode === "upcoming" && (
            <NotificationOptInPrompt
              identity={user?.email}
              sessionLoading={sessionLoading}
            />
          )}

          {/* Free paywall: the matches Silver has a pick on, from the same
              slate (upgrade_preview). Silver members keep the Gold card. */}
          {nextTierUp?.key === "silver" && envelope?.upgrade_preview && envelope.upgrade_preview.day_picks > tierLimit ? (
            <LockedPicksCard
              preview={envelope.upgrade_preview}
              freeLimit={tierLimit}
              pricing={pricing}
              email={user?.email}
            />
          ) : nextTierUp && picks.length >= tierLimit && (
            <div className="relative overflow-hidden rounded-3xl border-2 border-dashed border-ng-green/40 bg-gradient-glow p-6 text-center space-y-3 animate-slide-up">
              <div className="text-3xl"><Lock size={16} strokeWidth={2} aria-hidden="true" /></div>
              <div className="font-display text-h2 font-bold text-ink-primary">
                {nextTierUp.picks - tierLimit} more picks unlocked with {nextTierUp.label}
              </div>
              <div className="text-ink-secondary text-body-sm max-w-md mx-auto">
                You've hit your {tierLimit}-pick daily limit on {envelope?.tier_label || "Free"}.
                Upgrade to {nextTierUp.label} for {nextTierUp.picks} picks/day plus all markets and accumulator tools.
              </div>
              <Link
                href={`/subscribe/${nextTierUp.key}`}
                className="motion-press inline-flex bg-gradient-brand text-white font-semibold px-5 py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"
              >
                Upgrade to {nextTierUp.label} · {nextTierUp.price}
              </Link>
              {(() => {
                const week = weekPassFrom(pricing, nextTierUp.key as "silver" | "gold");
                return week ? (
                  <div>
                    <Link
                      href={`/subscribe/${nextTierUp.key}?plan=week`}
                      className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent hover:underline"
                    >
                      Or {formatNaira(week.price)} for {week.days} days →
                    </Link>
                  </div>
                ) : null;
              })()}
              {/* This said "Auto-renews via Paystack", but checkout defaults
                  to a one-off payment that never renews. */}
              <div className="text-caption text-ink-tertiary">
                Pay once by transfer, USSD or card, or subscribe monthly by card. 18+.
              </div>
            </div>
          )}

          {/* After the day's picks (and below any upgrade card, which keeps
              its place): the member's invite link. */}
          {mode === "upcoming" && !!user && picks.length > 0 && (
            <ReferralNudge placement="picks" />
          )}
        </div>
      )}

      {/* Paid plans can request any feed size up to their actual server cap. */}
      {tierResolved && tierLimit > 3 && (
      <div className="flex items-center justify-center gap-2 text-caption text-ink-tertiary pt-2">
        <label className="inline-flex items-center gap-2">
          Picks requested
          <input
            type="range" min={3} max={tierLimit} value={Math.min(n, tierLimit)}
            onChange={(e) => { nChosen.current = true; setN(+e.target.value); }}
            aria-label="Number of picks requested"
            aria-valuetext={`${Math.min(n, tierLimit)} picks`}
            className="min-h-11 w-32 accent-ng-green"
          />
          <span className="tabular-nums font-semibold text-ink-secondary">{Math.min(n, tierLimit)} picks</span>
        </label>
      </div>
      )}

      {/* Everything that is not a pick sits below the feed, and only one
          prompt at a time: sign in if signed out, otherwise personalise. Six
          stacked sections after three picks buried the upgrade card. The
          fixture-coverage strip (an operations metric) stays on the
          Accumulator, and "Not convinced by an AI Pick?" repeated what every
          card's Analyse match button and the Predict tab already offer. */}
      {!user ? (
        <div className="rounded-lg border border-info/30 bg-info/8 p-4">
          <div className="flex items-start gap-3">
            <Lock size={18} className="mt-0.5 shrink-0 text-info" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink-primary">Log in to sync across devices</p>
              <p className="mt-1 text-caption leading-relaxed text-ink-tertiary">Keep your plan and saved picks with your account.</p>
            </div>
            <Link href="/login?next=/picks" className="inline-flex min-h-11 shrink-0 items-center text-caption font-semibold text-ds-accent hover:underline">Log in →</Link>
          </div>
        </div>
      ) : !hasPrefs ? <PreferencesCard /> : null}

      {tierResolved && tier === "diamond" ? <DiamondToolsPanel /> : null}

      {/* Stats bar — shows real numbers so users see the model working */}
      <StatsBar />

      <SlipTray />
    </CinematicPageShell>
  );
}
