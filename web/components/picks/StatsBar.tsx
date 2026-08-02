"use client";

import { useSettledMetrics } from "@/lib/useSettledMetrics";

interface Stats {
  winRate: number;      // 0..1
  roi: number;          // 0..1 (can be negative)
  streak: number;
  streakType: "W" | "L" | null;
  recentAcc: number;    // last-7-day hit rate
  recentTotal: number;
  /** How many settled picks these figures are computed from. A percentage
   *  without its denominator is the number that misleads. */
  sample: number;
  /** False when we're showing the backtest because nothing has settled yet. */
  isLive: boolean;
}

interface TileProps {
  label: string;
  value: string;
  hint?: string;
  accent: "green" | "gold" | "cyan" | "danger";
  delay: number;
}

const ACCENT: Record<TileProps["accent"], string> = {
  green:  "text-ds-accent",
  gold:   "text-ds-warn",
  cyan:   "text-[#7dd3fc]",
  danger: "text-danger",
};

function Tile({ label, value, hint, accent, delay }: TileProps) {
  return (
    <div
      className="rounded-2xl border border-outline-subtle bg-surface-base/60 backdrop-blur-sm p-3 shadow-sm opacity-0 animate-slide-up"
      style={{ animationDelay: `${delay}ms`, animationFillMode: "forwards" }}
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
    roi:         data.metrics.roi_per_bet,
    streak:      data.metrics.current_streak?.length ?? 0,
    streakType:  data.metrics.current_streak?.type ?? null,
    // Derived from the SAME rows the headline uses, never a second fetch —
    // two fetches could disagree and the page would show both.
    recentAcc:   data.recent.hit_rate,
    recentTotal: data.recent.total,
    sample:      data.sample,
    isLive:      data.isLive,
  };

  const winPct = !stats ? "…" : stats.sample === 0 ? "—" : `${(stats.winRate * 100).toFixed(0)}%`;
  const roiPct = !stats ? "…" : stats.sample === 0 ? "—"
    : `${stats.roi >= 0 ? "+" : ""}${(stats.roi * 100).toFixed(0)}%`;
  const streakValue = stats?.streakType
    ? `${stats.streak}${stats.streakType}`
    : "—";
  const recentPct = !stats ? "…"
    : stats.recentTotal === 0 ? "—" : `${(stats.recentAcc * 100).toFixed(0)}%`;
  const roiAccent: TileProps["accent"] = stats && stats.roi < 0 ? "danger" : "green";
  const streakAccent: TileProps["accent"] = stats?.streakType === "L" ? "danger" : "gold";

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
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Tile label="Win rate" value={winPct} hint={sampleHint} accent="green" delay={0} />
        <Tile label="ROI" value={roiPct} hint="1u flat stake" accent={roiAccent} delay={60} />
        <Tile
          label={stats?.streakType === "L" ? "Cold streak" : "Winning streak"}
          value={streakValue}
          hint={stats?.streakType ? (stats.isLive ? "current" : "in backtest") : ""}
          accent={streakAccent}
          delay={120}
        />
        <Tile
          label="Recent accuracy"
          value={recentPct}
          hint={!stats ? "" : stats.recentTotal === 0
            ? (stats.isLive ? "Last 7 days · none settled yet" : "Last 7 days · backtest")
            : `Last 7 days · ${stats.recentTotal}${stats.isLive ? " settled" : " backtest"}`}
          accent="cyan"
          delay={180}
        />
      </div>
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
