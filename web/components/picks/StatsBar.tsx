"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { computeMetrics, filterByWindow } from "@/lib/trackRecord";

interface Stats {
  winRate: number;      // 0..1
  roi: number;          // 0..1 (can be negative)
  streak: number;
  streakType: "W" | "L" | null;
  recentAcc: number;    // last-7-day hit rate
  recentTotal: number;
}

interface TileProps {
  label: string;
  value: string;
  hint?: string;
  accent: "green" | "gold" | "cyan" | "danger";
  delay: number;
}

const ACCENT: Record<TileProps["accent"], string> = {
  green:  "text-ng-green-light",
  gold:   "text-gold",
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
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    api.picks({ mode: "backtest", n: 100 })
      .then((r) => {
        const all = computeMetrics(r.picks);
        const recent = computeMetrics(filterByWindow(r.picks, 7));
        setStats({
          winRate:     all.hit_rate,
          roi:         all.roi_per_bet,
          streak:      all.current_streak?.length ?? 0,
          streakType:  all.current_streak?.type ?? null,
          recentAcc:   recent.hit_rate,
          recentTotal: recent.total,
        });
      })
      .catch(() => setStats(null));
  }, []);

  const winPct = stats ? `${(stats.winRate * 100).toFixed(0)}%` : "…";
  const roiPct = stats ? `${stats.roi >= 0 ? "+" : ""}${(stats.roi * 100).toFixed(0)}%` : "…";
  const streakValue = stats?.streakType
    ? `${stats.streak}${stats.streakType}`
    : "—";
  const recentPct = stats ? `${(stats.recentAcc * 100).toFixed(0)}%` : "…";
  const roiAccent: TileProps["accent"] = stats && stats.roi < 0 ? "danger" : "green";
  const streakAccent: TileProps["accent"] = stats?.streakType === "L" ? "danger" : "gold";

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
      <Tile label="Win rate" value={winPct} hint="Last 100 picks" accent="green" delay={0} />
      <Tile label="ROI" value={roiPct} hint="1u flat stake" accent={roiAccent} delay={60} />
      <Tile
        label={stats?.streakType === "L" ? "Cold streak" : "Winning streak"}
        value={streakValue}
        hint={stats?.streakType ? "current" : ""}
        accent={streakAccent}
        delay={120}
      />
      <Tile
        label="Recent accuracy"
        value={recentPct}
        hint={stats ? `Last 7 days · ${stats.recentTotal} picks` : ""}
        accent="cyan"
        delay={180}
      />
    </div>
  );
}
