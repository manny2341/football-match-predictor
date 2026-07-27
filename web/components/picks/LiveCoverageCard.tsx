"use client";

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

export function LiveCoverageCard() {
  const [data, setData] = useState<LiveLeaguesResponse | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    fetch(`${API_BASE}/leagues/live`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(d))
      .catch(() => setData(null));
  }, []);

  if (!data) return null;
  if (data.live_count === data.total_count) return null;   // nothing to explain

  const live = data.live;
  const shown = expanded ? live : live.slice(0, 7);
  const progress = data.total_count ? (data.live_count / data.total_count) * 100 : 0;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-ng-green/25 bg-gradient-to-br from-ng-green/10 via-transparent to-transparent p-4 space-y-3.5">
      {/* Top row: LIVE badge + progress numbers */}
      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-danger/15 border border-danger/40 text-danger text-[10px] font-bold uppercase tracking-widest">
          <span className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse" aria-hidden="true" />
          LIVE
        </span>
        <div className="flex-1 text-body-sm text-ink-primary font-semibold">
          <span className="tabular-nums font-display font-extrabold text-ng-green-light text-lg leading-none">
            {data.live_count}
          </span>
          <span className="text-ink-tertiary"> / </span>
          <span className="tabular-nums font-display font-extrabold text-lg leading-none">
            {data.total_count}
          </span>
          <span className="text-ink-tertiary text-caption ml-1.5">Leagues available</span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full rounded-full bg-outline-subtle overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-ng-green to-ng-green-light transition-all duration-700 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* League chips */}
      <div className="flex flex-wrap gap-1.5">
        {shown.map((l) => (
          <span
            key={l.code}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-outline-subtle bg-surface-base/70 text-body-sm text-ink-secondary"
          >
            <span aria-hidden="true">{l.flag}</span>
            <span className="font-medium">{l.name}</span>
            <span className="text-caption text-ink-tertiary tabular-nums">· {l.fixture_count}</span>
          </span>
        ))}
        {live.length > 7 && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-ng-green/40 bg-ng-green/8 text-body-sm text-ng-green-light font-semibold hover:bg-ng-green/15 transition-colors"
          >
            {expanded ? "Collapse" : `View all ${live.length} leagues →`}
          </button>
        )}
      </div>

      {/* Info tip — replaces the huge paragraph */}
      <div className="flex items-start gap-2 rounded-xl bg-surface-hover/50 border border-outline-subtle/60 p-2.5">
        <span className="shrink-0 text-info text-body-sm mt-0.5" aria-hidden="true">ⓘ</span>
        <div className="text-caption text-ink-secondary leading-relaxed">
          European leagues are in pre-season. Fixtures appear automatically once officially released.
          We only display <b className="text-ink-primary">verified real fixtures</b> — no synthetic hypotheticals.
        </div>
      </div>
    </div>
  );
}
