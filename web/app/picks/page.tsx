"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api, type Pick, type PicksEnvelope } from "@/lib/api";
import { loadPreferences, hasPreferences, RISK_BANDS } from "@/lib/preferences";
import { personalizePicks, type PersonalizedPick } from "@/lib/personalize";
import { deriveReasons } from "@/lib/reasons";
import { formatFixtureDate, matchesFixtureDateFilter } from "@/lib/format";
import { FixtureDateFilter, useFixtureDateFilter } from "@/components/FixtureDateFilter";
import { TeamLogo } from "@/components/TeamLogo";
import { ConfidenceRing } from "@/components/ConfidenceRing";
import { AskCoachButton } from "@/components/AskCoachButton";
import { shareUrlFor, whatsappShareMessage } from "@/lib/shareLink";
import { LiveLeaguesBanner } from "@/components/LiveLeaguesBanner";
import { PickListSkeleton } from "@/components/Skeleton";
import { EmptyState } from "@/components/EmptyState";
import { useSession } from "@/lib/useSession";

const MARKET_FAMILIES = [
  { key: "1x2",       label: "Match result (1X2)",     match: (m: string) => m === "1X2" || m === "" },
  { key: "dc",        label: "Double Chance",           match: (m: string) => m === "Double Chance" },
  { key: "btts",      label: "Both teams to score",     match: (m: string) => m.toLowerCase().includes("btts") || m.toLowerCase().includes("both teams") },
  { key: "totals",    label: "Over / Under goals",      match: (m: string) => m.startsWith("Over/Under") || m.toLowerCase().includes("over") || m.toLowerCase().includes("under") },
  { key: "handicap",  label: "Handicap / Asian line",   match: (m: string) => m.toLowerCase().includes("handicap") || m.toLowerCase().includes("asian") },
  { key: "cs",        label: "Correct score",           match: (m: string) => m === "Correct Score" },
];

function matchesMarketFamilies(pick: Pick, activeKeys: string[]): boolean {
  if (activeKeys.length === 0) return true;
  const m = pick.market || "";
  return activeKeys.some((k) => MARKET_FAMILIES.find((f) => f.key === k)?.match(m));
}

export default function PicksPage() {
  const { user } = useSession();
  const [mode, setMode] = useState<"backtest" | "upcoming">("backtest");
  const [n, setN] = useState(10);
  const [rawPicks, setRawPicks] = useState<Pick[] | null>(null);
  const [envelope, setEnvelope] = useState<PicksEnvelope | null>(null);
  const [hasPrefs, setHasPrefs] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [minConfidence, setMinConfidence] = useState(0);   // 0..100 (percent)
  const [activeMarkets, setActiveMarkets] = useState<string[]>([]);
  const [activeLeagues, setActiveLeagues] = useState<string[]>([]);

  useEffect(() => { setHasPrefs(hasPreferences()); }, []);

  useEffect(() => {
    setRawPicks(null);
    api.picks({
      mode,
      n: Math.max(n * 3, 20),
      email: user?.email || undefined,
    })
      .then((env) => {
        setEnvelope(env);
        setRawPicks(env.picks);
      })
      .catch(() => setRawPicks([]));
  }, [mode, n, user?.email]);

  const prefs = loadPreferences();

  const [dateFilter, setDateFilter] = useFixtureDateFilter("all");

  // Filter the raw pool BEFORE personalisation runs so filters have real effect.
  // Date-filter chips (Today/Tomorrow/Weekend/All) only make sense for upcoming
  // fixtures — applying "Weekend" to backtest picks rejects every past match,
  // producing an empty Recent results page with no way to recover (the chips
  // are hidden on backtest mode). Skip the date filter entirely in backtest.
  const filteredRaw = useMemo(() => {
    if (rawPicks == null) return null;
    return rawPicks.filter((p) => {
      if (mode === "upcoming" && !matchesFixtureDateFilter(p.date, dateFilter)) return false;
      if (p.pick_prob * 100 < minConfidence) return false;
      if (!matchesMarketFamilies(p, activeMarkets)) return false;
      if (activeLeagues.length > 0 && !activeLeagues.includes(p.league)) return false;
      return true;
    });
  }, [rawPicks, mode, dateFilter, minConfidence, activeMarkets, activeLeagues]);

  // Count how many picks match each date filter — used to grey out empty chips.
  const dateFilterCounts = useMemo(() => {
    if (rawPicks == null) return {};
    return {
      today:    rawPicks.filter((p) => matchesFixtureDateFilter(p.date, "today")).length,
      tomorrow: rawPicks.filter((p) => matchesFixtureDateFilter(p.date, "tomorrow")).length,
      weekend:  rawPicks.filter((p) => matchesFixtureDateFilter(p.date, "weekend")).length,
      all:      rawPicks.length,
    };
  }, [rawPicks]);

  const availableLeagues = useMemo(() => {
    if (rawPicks == null) return [];
    const seen = new Map<string, { code: string; name: string; flag: string }>();
    for (const p of rawPicks) if (!seen.has(p.league)) {
      seen.set(p.league, { code: p.league, name: p.league_name, flag: p.flag });
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rawPicks]);

  const picks: PersonalizedPick[] = personalizePicks(filteredRaw ?? [], prefs, n);
  const filtersActive = minConfidence > 0 || activeMarkets.length > 0 || activeLeagues.length > 0;

  function clearFilters() {
    setMinConfidence(0);
    setActiveMarkets([]);
    setActiveLeagues([]);
  }

  const correct = picks.filter((p) => p.correct).length;
  const scored = picks.filter((p) => p.correct !== null).length;
  const band = RISK_BANDS[prefs.risk_tolerance];

  const prefSummary =
    prefs.favourite_leagues.length === 0 && prefs.favourite_teams.length === 0
      ? `${band.label} risk · all 34 leagues`
      : [
          `${band.label} risk`,
          prefs.favourite_leagues.length > 0
            ? `${prefs.favourite_leagues.length} league${prefs.favourite_leagues.length > 1 ? "s" : ""}`
            : "all leagues",
          prefs.favourite_teams.length > 0
            ? `${prefs.favourite_teams.length} fav team${prefs.favourite_teams.length > 1 ? "s" : ""}`
            : null,
        ].filter(Boolean).join(" · ");

  const tier = envelope?.tier || "waitlist";
  const tierLimit = envelope?.tier_limit ?? 3;
  const isPaid = tier === "silver" || tier === "gold" || tier === "diamond";
  const nextTierUp = tier === "waitlist" || tier === "free"
    ? { key: "silver",  label: "Silver",  picks: 10, price: "₦1,500/mo" }
    : tier === "silver"
    ? { key: "gold",    label: "Gold",    picks: 25, price: "₦3,500/mo" }
    : null;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-4">
      <div>
        <h1 className="font-display text-h1 font-bold mb-1">🔥 Your Top Picks</h1>
        <p className="text-ink-secondary text-body-sm">
          Personalised to your preferences — every user sees a different feed.
        </p>
      </div>

      <LiveLeaguesBanner />

      {/* Tier badge — always visible so users know what they're getting */}
      <div className="card p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-lg grid place-items-center text-white font-bold ${
            isPaid ? "bg-gradient-brand shadow-glow-brand" : "bg-surface-hover text-ink-secondary"
          }`}>
            {isPaid ? "💎" : "○"}
          </div>
          <div>
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">Current plan</div>
            <div className="font-semibold text-ink-primary">
              {envelope?.tier_label || "Waitlist / Free"} · {tierLimit} picks/day
            </div>
          </div>
        </div>
        {nextTierUp && (
          <Link
            href={`/subscribe/${nextTierUp.key}`}
            className="bg-gradient-brand text-white font-semibold px-4 py-2 rounded-lg shadow-glow-brand hover:brightness-110 transition-all text-body-sm"
          >
            Upgrade to {nextTierUp.label} · {nextTierUp.picks} picks/day →
          </Link>
        )}
      </div>

      {!user && (
        <div className="card p-4 mb-6 border-info/40 bg-info/5">
          <div className="font-semibold text-ink-primary flex items-center gap-2">
            🔐 Log in to sync across devices
          </div>
          <div className="text-ink-secondary text-body-sm mt-1">
            Your subscription tier + bet history stays anonymous until you log in.
          </div>
          <Link
            href="/login?next=/picks"
            className="mt-3 inline-flex items-center gap-1.5 border border-outline-strong text-ink-primary px-4 py-2 rounded-lg text-body-sm font-semibold hover:bg-surface-hover transition-colors"
          >
            Log in →
          </Link>
        </div>
      )}

      {!hasPrefs && (
        <div className="card p-4 mb-6 border-ng-green/40">
          <div className="font-semibold text-ink-primary">Set your preferences to unlock personalized picks</div>
          <div className="text-ink-secondary text-body-sm mt-1">
            Right now you're seeing our default Balanced-risk feed across all leagues.
          </div>
          <Link
            href="/settings"
            className="mt-3 inline-flex items-center gap-1.5 bg-gradient-brand px-4 py-2 rounded-lg text-body-sm font-semibold text-white shadow-glow-brand hover:brightness-110 transition-all"
          >
            ⚙️ Set preferences
          </Link>
        </div>
      )}

      {/* Compact control bar — mode, date, and filters live on one row so
          the actual picks appear above the fold, not seven cards down. */}
      <div className="flex flex-wrap gap-2 items-center mb-3">
        <div className="flex gap-1 p-1 card">
          {([
            { key: "upcoming", label: "Upcoming picks" },
            { key: "backtest", label: "Recent results" },
          ] as const).map((m) => (
            <button key={m.key} onClick={() => setMode(m.key)}
              className={`px-3 py-1 rounded text-body-sm transition-colors ${
                mode === m.key ? "bg-gradient-brand text-white font-semibold" : "text-ink-secondary hover:text-ink-primary"
              }`}>
              {m.label}
            </button>
          ))}
        </div>
        {mode === "upcoming" && (
          <FixtureDateFilter
            value={dateFilter}
            onChange={setDateFilter}
            counts={dateFilterCounts}
          />
        )}
        {scored > 0 && (
          <span className="ml-auto text-body-sm text-gold font-semibold">
            📊 {correct}/{scored} correct
          </span>
        )}
      </div>

      {/* Meta row: feed summary + count slider + change link — small text, one line. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-tertiary mb-3">
        <span>Your feed: <span className="text-ink-secondary">{prefSummary}</span></span>
        <span className="opacity-40">·</span>
        <label className="inline-flex items-center gap-1.5">
          Show
          <input type="range" min={3} max={20} value={n} onChange={(e) => setN(+e.target.value)}
            className="align-middle w-20 accent-ng-green" />
          <span className="font-semibold text-ink-secondary">{n} picks</span>
        </label>
        <Link href="/settings" className="ml-auto hover:text-ink-primary">⚙️ Change feed</Link>
      </div>

      {/* Advanced filters — persist within the session, not to localStorage */}
      <div className="card p-4 mb-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            className="flex items-center gap-2 text-body-sm font-semibold text-ink-primary"
          >
            <span>🎛️ Advanced filters</span>
            {filtersActive && (
              <span className="text-caption bg-ng-green/15 text-ng-green-light border border-ng-green/30 px-2 py-0.5 rounded-full font-bold">
                on
              </span>
            )}
            <span className="text-ink-tertiary">{filtersOpen ? "▴" : "▾"}</span>
          </button>
          {filtersActive && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-caption text-ink-tertiary hover:text-ink-primary underline underline-offset-4"
            >
              Clear all
            </button>
          )}
        </div>

        {filtersOpen && (
          <div className="mt-4 space-y-5">
            <div>
              <div className="flex items-baseline justify-between mb-1.5">
                <label htmlFor="min-conf" className="text-caption text-ink-secondary uppercase tracking-widest font-semibold">
                  Minimum confidence
                </label>
                <span className="text-body-sm font-bold text-ink-primary tabular-nums">{minConfidence}%</span>
              </div>
              <input
                id="min-conf"
                type="range"
                min={0} max={90} step={5}
                value={minConfidence}
                onChange={(e) => setMinConfidence(+e.target.value)}
                className="w-full accent-ng-green"
              />
              <div className="flex justify-between text-caption text-ink-tertiary mt-1">
                <span>Any</span>
                <span>50%</span>
                <span>90%</span>
              </div>
            </div>

            <div>
              <div className="text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-2">
                Market family
              </div>
              <div className="flex flex-wrap gap-2">
                {MARKET_FAMILIES.map((f) => {
                  const on = activeMarkets.includes(f.key);
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setActiveMarkets((prev) =>
                        on ? prev.filter((k) => k !== f.key) : [...prev, f.key]
                      )}
                      className={`px-3 py-1.5 rounded-lg text-caption font-semibold border transition-colors ${
                        on
                          ? "bg-ng-green/15 border-ng-green/50 text-ng-green-light"
                          : "bg-surface-base border-outline-subtle text-ink-secondary hover:border-outline-strong"
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {availableLeagues.length > 0 && (
              <div>
                <div className="text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-2">
                  Leagues in this pool
                </div>
                <div className="flex flex-wrap gap-2">
                  {availableLeagues.map((l) => {
                    const on = activeLeagues.includes(l.code);
                    return (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => setActiveLeagues((prev) =>
                          on ? prev.filter((c) => c !== l.code) : [...prev, l.code]
                        )}
                        className={`px-3 py-1.5 rounded-lg text-caption font-semibold border transition-colors ${
                          on
                            ? "bg-ng-green/15 border-ng-green/50 text-ng-green-light"
                            : "bg-surface-base border-outline-subtle text-ink-secondary hover:border-outline-strong"
                        }`}
                      >
                        {l.flag} {l.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="text-caption text-ink-tertiary">
              Showing {picks.length} of {rawPicks?.length ?? 0} picks in the pool.
            </div>
          </div>
        )}
      </div>

      {rawPicks == null ? (
        <PickListSkeleton count={5} />
      ) : picks.length === 0 ? (
        <EmptyState
          kind="picks"
          title="No picks match your filters"
          subtitle="Broaden your risk tolerance or pick more leagues to see picks."
          ctaHref="/settings"
          ctaLabel="Adjust preferences"
        />
      ) : (
        <div className="space-y-3">
          {picks.map((p, i) => <PickCard key={`${p.home}-${p.away}-${i}`} pick={p} rank={i + 1} />)}

          {/* Paywall CTA — shown when the tier limit is what's holding them back */}
          {nextTierUp && picks.length >= tierLimit && (
            <div className="card p-6 border-2 border-dashed border-ng-green/40 bg-gradient-glow text-center space-y-3 animate-slide-up">
              <div className="text-3xl">🔒</div>
              <div className="font-display text-h2 font-bold text-ink-primary">
                {nextTierUp.picks - tierLimit} more picks unlocked with {nextTierUp.label}
              </div>
              <div className="text-ink-secondary text-body-sm max-w-md mx-auto">
                You've hit your {tierLimit}-pick daily limit on the {envelope?.tier_label || "Free"} tier.
                Upgrade to {nextTierUp.label} for {nextTierUp.picks} picks/day plus all markets, no ads, and the WhatsApp VIP group.
              </div>
              <div className="pt-2">
                <Link
                  href={`/subscribe/${nextTierUp.key}`}
                  className="inline-flex bg-gradient-brand text-white font-semibold px-5 py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
                >
                  Upgrade to {nextTierUp.label} · {nextTierUp.price}
                </Link>
              </div>
              <div className="text-caption text-ink-tertiary">
                Cancel anytime. Auto-renews monthly via Paystack.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PickCard({ pick: p, rank }: { pick: PersonalizedPick; rank: number }) {
  const reasons = deriveReasons(p);
  return (
    <div className="card p-5 space-y-4 animate-slide-up">
      {/* Header row: rank + league + confidence ring */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-caption text-ink-tertiary uppercase tracking-widest">
            <span className="font-bold text-ng-green-light">#{rank}</span>
            <span>·</span>
            <span>{p.flag}</span>
            <span className="truncate">{p.league_name}</span>
            {p.date && (
              <>
                <span>·</span>
                <span className="text-ng-green-light font-semibold normal-case tracking-normal">
                  {formatFixtureDate(p.date)}
                </span>
              </>
            )}
          </div>
          {/* Team row with crests */}
          <div className="flex items-center gap-3 mt-2">
            <div className="flex items-center gap-2 min-w-0">
              <TeamLogo team={p.home} size={32} />
              <span className="font-display font-bold text-ink-primary truncate">{p.home}</span>
            </div>
            <span className="text-ink-tertiary text-caption">vs</span>
            <div className="flex items-center gap-2 min-w-0">
              <TeamLogo team={p.away} size={32} />
              <span className="font-display font-bold text-ink-primary truncate">{p.away}</span>
            </div>
          </div>
        </div>
        <ConfidenceRing value={p.pick_prob} size={62} stroke={6} />
      </div>

      {/* Pick badge row */}
      <div className="flex flex-wrap items-center gap-2">
        {p.market && (
          <span className="text-caption uppercase tracking-widest bg-surface-hover border border-outline-subtle text-ink-secondary px-2.5 py-1 rounded-full font-semibold">
            {p.market}
          </span>
        )}
        <span className="text-caption bg-gradient-brand text-white px-2.5 py-1 rounded-full font-bold">
          {p.selection || `${p.pick_team} to win`}
        </span>
        <span className="text-caption bg-gold/15 text-gold border border-gold/40 px-2.5 py-1 rounded-full font-bold tabular-nums">
          @ {p.fair_odds.toFixed(2)}
        </span>
        {p.book_odds != null && (
          <span className="text-caption bg-surface-hover border border-outline-subtle text-ink-secondary px-2.5 py-1 rounded-full font-semibold tabular-nums">
            Book @ {p.book_odds.toFixed(2)}
          </span>
        )}
        {p.actual_score && (
          <span className={`ml-auto text-caption font-semibold ${p.correct ? "text-success" : "text-danger"}`}>
            {p.correct ? "✅" : "❌"} {p.home} {p.actual_score.home}–{p.actual_score.away} {p.away}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <SharePickButton pick={p} />
          <AskCoachButton
            matchContext={{
              league: p.league,
              home: p.home,
              away: p.away,
              market: p.market,
              pickLabel: p.selection || (p.pick_team ? `${p.pick_team} to win` : undefined),
              pickProb: p.pick_prob,
            }}
          />
        </div>
      </div>

      {/* Personal boost badges (favourite league / team) */}
      {p.personal_reasons.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {p.personal_reasons.map((r, ri) => (
            <span key={ri}
              className="text-caption bg-ng-green/15 text-ng-green-light border border-ng-green/30 px-2 py-1 rounded-full">
              ⭐ {r}
            </span>
          ))}
        </div>
      )}

      {/* Why the model backs this — 3-4 rich reasons */}
      <div className="pt-2 border-t border-outline-subtle">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold mb-3">
          💡 Why the model backs this
        </div>
        <div className="space-y-2.5">
          {reasons.map((r, ri) => (
            <div key={ri} className="flex gap-3 text-body-sm text-ink-primary leading-relaxed">
              <span className="text-base leading-6 shrink-0">{r.icon}</span>
              <span>{r.text}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Explainability CTA — deeper "why" via Coach chat */}
      <div className="pt-3 border-t border-outline-subtle">
        <AskCoachButton
          variant="full"
          matchContext={{
            league: p.league,
            home: p.home,
            away: p.away,
            market: p.market,
            pickLabel: p.selection || (p.pick_team ? `${p.pick_team} to win` : undefined),
            pickProb: p.pick_prob,
          }}
        />
      </div>
    </div>
  );
}

function SharePickButton({ pick }: { pick: PersonalizedPick }) {
  const [copied, setCopied] = useState(false);
  const onShare = async () => {
    const url = shareUrlFor(pick);
    const text = whatsappShareMessage(pick);
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "BankerAI Pick", text, url });
        return;
      } catch {
        // user cancelled or share failed — fall through to WhatsApp intent
      }
    }
    // Desktop / WhatsApp fallback: open a wa.me link with the pick text
    const wa = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(wa, "_blank", "noopener,noreferrer");
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked — silently ignore, WhatsApp share still worked
    }
  };
  return (
    <button
      onClick={onShare}
      title="Share this pick"
      className="text-caption bg-surface-hover border border-outline-subtle hover:border-ng-green text-ink-secondary hover:text-ink-primary px-2.5 py-1 rounded-full font-semibold transition-colors"
    >
      {copied ? "✓ Link copied" : "📱 Share"}
    </button>
  );
}
