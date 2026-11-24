"use client";

import { Radio } from "lucide-react";
import { useEffect, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

interface LiveLeague {
  code: string;
  name: string;
  flag: string;
  has_fixtures: boolean;
  fixture_count: number;
  earliest: string | null;
  latest: string | null;
}

interface LiveLeaguesResponse {
  live_count: number;
  total_count: number;
  live: LiveLeague[];
  all: LiveLeague[];
}

/** Range like "12 Aug → 25 Oct" from the earliest+latest across live leagues.
 *  Returns null when data is empty so callers can hide the strip. */
function computeFixtureWindow(live: LiveLeague[]): string | null {
  const dates: number[] = [];
  for (const l of live) {
    if (l.earliest) { const t = new Date(l.earliest).getTime(); if (!Number.isNaN(t)) dates.push(t); }
    if (l.latest)   { const t = new Date(l.latest).getTime();   if (!Number.isNaN(t)) dates.push(t); }
  }
  if (dates.length < 1) return null;
  const min = new Date(Math.min(...dates));
  const max = new Date(Math.max(...dates));
  const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `${fmt(min)} → ${fmt(max)}`;
}

export function LiveCoverageCard({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<LiveLeaguesResponse | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    fetch(`${API_BASE}/leagues/live`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(d))
      .catch(() => setData(null));
  }, []);

  // Reserve the space instead of occupying none.
  //
  // This returned null until the Railway fetch resolved, then inserted a 648px
  // card (521px on desktop) above the picks list — measured CLS 0.332 on
  // /picks and 0.350 on /accumulator, against 0.000 on the landing page, which
  // is the one page that does not render this component. Anything below it
  // jumped two-thirds of a phone screen, mid-read.
  //
  // The skeleton mirrors the real layout row for row rather than hard-coding a
  // height, so the reserved box tracks the card at every breakpoint instead of
  // being right at 393px and wrong at 1280px.
  if (!data) return compact ? <CompactCoverageSkeleton /> : <CoverageSkeleton />;
  if (data.live_count === data.total_count) return null;   // nothing to explain

  const live = data.live;
  const shown = expanded ? live : live.slice(0, 8);
  const progress = data.total_count ? (data.live_count / data.total_count) * 100 : 0;
  const totalFixtures = live.reduce((s, l) => s + (l.fixture_count || 0), 0);
  const window = computeFixtureWindow(live);

  if (compact) {
    return (
      <section className="picks-coverage-strip rounded-lg border px-4 py-3" aria-label="Live fixture coverage">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-ng-green/30 bg-ng-green/10 text-ds-accent">
              <Radio size={17} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-body-sm font-semibold text-ink-primary">Live fixture coverage</h2>
                <span className="inline-flex items-center gap-1 rounded border border-ng-green/25 bg-ng-green/8 px-1 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent">
                  <span className="h-1.5 w-1.5 rounded-full bg-ng-green-light" aria-hidden="true" />
                  Active
                </span>
              </div>
              <p className="mt-0.5 truncate text-caption text-ink-tertiary">
                {data.live_count} of {data.total_count} competitions · {totalFixtures} scheduled fixtures{window ? ` · ${window}` : ""}
              </p>
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-sm bg-outline-subtle sm:w-40" aria-label={`${Math.round(progress)}% of competitions currently have fixtures`} role="img">
            <div className="h-full bg-ds-accent" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="relative overflow-hidden min-w-0 rounded-3xl border border-ng-green/25 bg-gradient-to-br from-ng-green/12 via-surface-raised to-surface-hover p-5 shadow-xl">
      {/* Ambient glows */}
      <div className="absolute -top-16 -right-14 w-52 h-52 rounded-full bg-ng-green opacity-15 blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute -bottom-20 -left-10 w-52 h-52 rounded-full bg-info opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />

      <div className="relative">
        {/* Header row: avatar tile + title + LIVE badge */}
        <div className="flex items-start gap-4">
          <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-ng-green-light via-ng-green to-ng-green-dark grid place-items-center text-2xl text-black shadow-glow-brand"><Radio size={16} strokeWidth={2} aria-hidden="true" /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-danger/40 bg-danger/15 text-danger text-[10px] font-bold uppercase tracking-widest">
                <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-danger opacity-70 animate-ping" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-danger" />
                </span>
                Live
              </span>
              <span className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">
                Coverage
              </span>
            </div>
            <h2 className="font-display text-lg font-extrabold text-ink-primary leading-tight mt-1">
              <span className="tabular-nums text-ds-accent">{data.live_count}</span>
              <span className="text-ink-tertiary font-normal"> / </span>
              <span className="tabular-nums">{data.total_count}</span>
              <span className="text-body-sm text-ink-secondary font-semibold ml-1">leagues available</span>
            </h2>
            <p className="text-caption text-ink-secondary mt-0.5">
              Only real, verified fixtures — never synthetic pairings.
            </p>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mt-4 h-1.5 w-full rounded-full bg-outline-subtle overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-ng-green via-ng-green-dark to-ng-green-light transition-all duration-700 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Mini-stat strip */}
        {/* Two columns on phones, the date range on its own row: in a third
            of 343px "1 Nov → 25 Dec" truncated to "1 Nov → 2…" (24 Nov 2026). */}
        <div className="mt-4 pt-4 border-t border-outline-subtle/60 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <MiniStat label="Live" value={String(data.live_count)} hint="leagues" />
          <MiniStat label="Fixtures" value={String(totalFixtures)} hint="loaded" />
          <MiniStat label="Window" value={window ?? "—"} hint="upcoming" className="col-span-2 sm:col-span-1" />
        </div>

        {/* League chips */}
        <div className="mt-4 pt-4 border-t border-outline-subtle/60">
          <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-2">
            Available now
          </div>
          <div className="flex flex-wrap gap-2">
            {shown.map((l) => (
              <span
                key={l.code}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-outline-subtle bg-surface-base text-body-sm text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary transition-colors"
              >
                <span aria-hidden="true">{l.flag}</span>
                <span className="font-medium">{l.name}</span>
                <span className="text-caption text-ink-tertiary tabular-nums">· {l.fixture_count}</span>
              </span>
            ))}
            {live.length > 8 && (
              <button
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="motion-press inline-flex min-h-11 items-center gap-1 px-3 rounded-full border border-ng-green/40 bg-ng-green/10 text-body-sm text-ds-accent font-semibold hover:bg-ng-green/20 transition-all"
              >
                {expanded ? "Collapse ↑" : `View all ${live.length} →`}
              </button>
            )}
          </div>
        </div>

        {/* Info tip */}
        <div className="mt-4 flex items-start gap-3 rounded-xl bg-info/8 border border-info/25 p-3">
          <span
            className="shrink-0 w-6 h-6 rounded-lg bg-info/15 border border-info/30 grid place-items-center text-info text-caption font-bold"
            aria-hidden="true"
          >
            ⓘ
          </span>
          <div className="text-caption text-ink-secondary leading-relaxed">
            Competitions without a published schedule stay out of the feed until fixtures arrive.
            We display <b className="text-ink-primary">scheduled fixtures from the live feed</b>, never synthetic pairings.
          </div>
        </div>
      </div>
    </div>
  );
}

function CompactCoverageSkeleton() {
  return (
    <div aria-hidden="true" className="picks-coverage-strip animate-pulse rounded-lg border px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="h-9 w-9 shrink-0 rounded-md bg-outline-subtle" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-40 rounded bg-outline-subtle" />
          <div className="h-2.5 w-64 max-w-full rounded bg-outline-subtle" />
        </div>
        <div className="hidden h-1.5 w-40 rounded-sm bg-outline-subtle sm:block" />
      </div>
    </div>
  );
}

/** Same shell, same rows, no data. Sized by structure, not by a magic number. */
function CoverageSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="relative overflow-hidden min-w-0 rounded-3xl border border-ng-green/25 bg-gradient-to-br from-ng-green/12 via-surface-raised to-surface-hover p-5 shadow-xl animate-pulse"
    >
      <div className="relative">
        <div className="flex items-start gap-4">
          <div className="shrink-0 w-14 h-14 rounded-2xl bg-outline-subtle" />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="h-4 w-32 rounded bg-outline-subtle" />
            <div className="h-6 w-48 rounded bg-outline-subtle" />
            <div className="h-3 w-full max-w-[18rem] rounded bg-outline-subtle" />
          </div>
        </div>

        <div className="mt-4 h-1.5 w-full rounded-full bg-outline-subtle" />

        <div className="mt-4 pt-4 border-t border-outline-subtle/60 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`min-w-0 space-y-2 ${i === 2 ? "col-span-2 sm:col-span-1" : ""}`}>
              <div className="h-2.5 w-12 rounded bg-outline-subtle" />
              <div className="h-6 w-16 rounded bg-outline-subtle" />
              <div className="h-2.5 w-10 rounded bg-outline-subtle" />
            </div>
          ))}
        </div>

        <div className="mt-4 pt-4 border-t border-outline-subtle/60">
          <div className="h-3 w-24 rounded bg-outline-subtle mb-2" />
          <div className="flex flex-wrap gap-2">
            {[28, 22, 26, 20, 30, 24, 26, 22, 18].map((w, i) => (
              <div key={i} className="h-7 rounded-full bg-outline-subtle" style={{ width: `${w * 4}px` }} />
            ))}
          </div>
        </div>

        <div className="mt-4 flex items-start gap-3 rounded-xl bg-info/8 border border-info/25 p-3">
          <div className="shrink-0 w-6 h-6 rounded-lg bg-outline-subtle" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-full rounded bg-outline-subtle" />
            <div className="h-3 w-full rounded bg-outline-subtle" />
            <div className="h-3 w-2/3 rounded bg-outline-subtle" />
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value, hint, className = "" }: { label: string; value: string; hint: string; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="text-[10px] text-ink-tertiary uppercase tracking-widest font-semibold">{label}</div>
      <div className="font-display text-lg font-extrabold text-ink-primary tabular-nums mt-0.5 truncate">
        {value}
      </div>
      <div className="text-caption text-ink-tertiary mt-0.5">{hint}</div>
    </div>
  );
}
