"use client";

import { useSettledMetrics } from "@/lib/useSettledMetrics";

interface Stats {
  winRate: number;      // 0..1
  recentAcc: number;    // last-7-day hit rate
  recentTotal: number;
  /** How many settled picks these figures are computed from. A percentage
   *  without its denominator is the number that misleads. */
  sample: number;
  hits: number;
  /** False when we're showing the backtest because nothing has settled yet. */
  isLive: boolean;
}

interface TileProps {
  label: string;
  value: string;
  hint?: string;
  accent: "green" | "cyan";
  delay: number;
}

const ACCENT: Record<TileProps["accent"], string> = {
  green:  "text-ds-accent",
  cyan:   "text-[#7dd3fc]",
};

// Visible at rest: the tiles used to start at opacity 0 and rely on an
// animation to appear, so a stalled animation hid the record entirely.
function Tile({ label, value, hint, accent, delay }: TileProps) {
  return (
    <div
      className="motion-rise rounded-2xl border border-outline-subtle bg-surface-base/60 p-3"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className={`font-display font-extrabold tabular-nums leading-tight text-xl md:text-2xl ${ACCENT[accent]}`}>
        {value}
      </div>
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mt-1 leading-tight">
        {label}
      </div>
      {hint && (
        <div className="text-[10px] text-ink-tertiary mt-0.5 leading-tight">
          {hint}
        </div>
      )}
    </div>
  );
}

export function StatsBar() {
  // One implementation, shared. This component had its own copy of the
  // live-first / backtest-fallback logic, as did QuickStats and the account
  // dashboard — and the same defect (presenting the backtest as the live
  // record) shipped in all of them. The hook owns source, sample and
  // fallback so there is nothing left to get independently wrong.
  const data = useSettledMetrics(100);
  const stats: Stats | null = data && {
    winRate:     data.metrics.hit_rate,
    // Derived from the SAME rows the headline uses, never a second fetch —
    // two fetches could disagree and the page would show both.
    recentAcc:   data.recent.hit_rate,
    recentTotal: data.recent.total,
    sample:      data.sample,
    hits:        data.metrics.hits,
    isLive:      data.isLive,
  };

  const winPct = !stats ? "…" : stats.sample === 0 ? "—" : `${(stats.winRate * 100).toFixed(0)}%`;
  const showRecent = stats != null && stats.recentTotal > 0 && stats.recentTotal < stats.sample;
  const recentPct = !stats ? "…"
    : stats.recentTotal === 0 ? "—" : `${(stats.recentAcc * 100).toFixed(0)}%`;

  // The denominator travels with the percentage AND names its source. This
  // said "Last N settled picks" whatever the source, so when the live fetch
  // timed out and the backtest filled in, the tile read "50% · Last 10 settled
  // picks" while the real settled record was 24/31. The disclaimer underneath
  // said "backtest" at the same time — the two contradicted each other, and
  // the label was the one that was wrong.
  const sampleHint = !stats
    ? ""
    : stats.sample === 0
      ? "No settled picks yet"
      : stats.isLive
        ? `Last ${stats.sample} settled pick${stats.sample === 1 ? "" : "s"}`
        : `Backtest · ${stats.sample} pick${stats.sample === 1 ? "" : "s"}`;

  return (
    <div className="space-y-2">
      {/* Two tiles were dropped. "Winning streak" picked out the best run
          rather than the record, and "Recent accuracy" repeated the win rate
          whenever the last 7 days held the same picks (both read 62% on
          3 Nov). It shows only when it covers a genuinely smaller window. */}
      <div className={`grid grid-cols-2 gap-2.5 ${showRecent ? "md:grid-cols-3" : ""}`}>
        <Tile label="Win rate" value={winPct} hint={sampleHint} accent="green" delay={0} />
        <Tile
          label="Settled picks"
          value={!stats ? "…" : String(stats.sample)}
          hint={!stats ? "" : `${stats.hits} correct · published before kickoff`}
          accent="cyan"
          delay={60}
        />
        {showRecent && (
          <Tile
            label="Last 7 days"
            value={recentPct}
            hint={`${stats.recentTotal}${stats.isLive ? " settled" : " backtest"}`}
            accent="cyan"
            delay={120}
          />
        )}
      </div>
      <a href="/track-record" className="inline-flex min-h-11 items-center text-caption font-semibold text-ds-accent hover:underline">
        See every result on the Track Record →
      </a>
      {stats && !stats.isLive && (
        // Saying nothing here would let backtest figures read as the live
        // record, which is the specific claim this product must never make.
        <p className="text-[10px] leading-relaxed text-ink-tertiary">
          Backtest figures — the model re-scored on past fixtures using only
          pre-kickoff data. Not the live published record; that&apos;s on the{" "}
          <a href="/track-record" className="text-ds-accent underline underline-offset-2">
            track record
          </a>{" "}
          page, and fills in as picks settle.
        </p>
      )}
    </div>
  );
}
