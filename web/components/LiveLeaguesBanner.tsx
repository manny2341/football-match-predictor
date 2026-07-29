"use client";

import { Radio } from "lucide-react";
/**
 * "Which leagues are live right now" banner.
 *
 * Sits above /picks and /accumulator so users understand why the pool might
 * be smaller than normal (European pre-season → only MLS has real fixtures).
 * Honesty > hiding the info — a user seeing "MLS-only this week, EPL from
 * Aug 15" trusts the product more than one who wonders why picks are sparse.
 */
import { useEffect, useState } from "react";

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

export function LiveLeaguesBanner() {
  const [data, setData] = useState<LiveLeaguesResponse | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
    fetch(`${apiUrl.replace(/\/$/, "")}/leagues/live`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(d))
      .catch(() => setData(null));
  }, []);

  if (!data || dismissed) return null;

  // If every league has fixtures, no need to explain anything.
  if (data.live_count === data.total_count) return null;

  const missing = data.all.filter((l) => !l.has_fixtures);
  const live = data.live;

  return (
    <div className="rounded-xl border border-ng-green/40 bg-gradient-to-r from-ng-green/10 to-ng-green/5 p-4 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-caption font-bold text-ng-green-light uppercase tracking-widest mb-1">
            <Radio size={16} strokeWidth={2} aria-hidden="true" /> Live coverage · {data.live_count} of {data.total_count} leagues
          </div>
          <div className="text-body-sm text-ink-primary leading-relaxed">
            <b>Real scheduled fixtures live for:</b>{" "}
            {live.length > 0 ? (
              live.map((l) => (
                <span key={l.code} className="inline-flex items-center gap-1 mr-2">
                  <span>{l.flag}</span>
                  <span className="font-semibold">{l.name}</span>
                  <span className="text-ink-tertiary">({l.fixture_count})</span>
                </span>
              ))
            ) : (
              <span className="text-ink-tertiary italic">none — waiting on fixture publishers</span>
            )}
          </div>
          <div className="text-caption text-ink-secondary leading-relaxed mt-1.5">
            European leagues (EPL, La Liga, Serie A, Bundesliga, Ligue 1, etc.) are on <b>pre-season</b>{" "}
            — their 2026/27 fixtures publish early August. Predictions for those leagues will appear
            automatically on the next weekly refresh once fixtures go live. In the meantime, we only
            show <b>real scheduled matches</b> — no synthetic hypotheticals.
          </div>
        </div>
        <button
          onClick={() => setDismissed(true)}
          aria-label="Dismiss coverage banner"
          className="shrink-0 text-ink-tertiary hover:text-ink-primary text-lg leading-none px-1"
        >
          ×
        </button>
      </div>
    </div>
  );
}
