"use client";

import { useSettledMetrics } from "@/lib/useSettledMetrics";

interface StatTileProps {
  value: string;
  label: string;
  accent: "green" | "gold" | "cyan";
  delay: number;
}

const ACCENT: Record<StatTileProps["accent"], string> = {
  green: "text-ds-accent",
  gold:  "text-ds-warn",
  cyan:  "text-[#7dd3fc]",
};

function StatTile({ value, label, accent, delay }: StatTileProps) {
  return (
    <div
      className="relative overflow-hidden rounded-2xl border border-outline-subtle bg-surface-base/60 backdrop-blur-sm px-2.5 py-4 shadow-md min-[380px]:px-3 opacity-0 animate-slide-up"
      style={{ animationDelay: `${delay}ms`, animationFillMode: "forwards" }}
    >
      <div className={`font-display text-2xl font-extrabold min-[380px]:text-3xl tabular-nums ${ACCENT[accent]}`}>
        {value}
      </div>
      <div className="text-[10px] text-ink-tertiary uppercase font-semibold mt-1 min-[380px]:text-caption min-[380px]:tracking-wide">
        {label}
      </div>
    </div>
  );
}

export function QuickStats() {
  // Was api.picks({mode:"backtest"}) presented as the live record. Shared hook
  // now prefers settled picks and labels the fallback.
  const data = useSettledMetrics(100);
  const stats = data
    ? {
        acc: data.metrics.hit_rate * 100,
        total: data.sample,
        streak: data.metrics.current_streak?.length ?? 0,
        streakType: data.metrics.current_streak?.type ?? null,
      }
    : null;

  const acc = stats?.acc ?? 0;
  const total = stats?.total ?? 0;
  const streak = stats?.streak ?? 0;

  return (
    <div className="grid grid-cols-3 gap-3">
      <StatTile
        value={!stats ? "…" : total === 0 ? "—" : `${acc.toFixed(1)}%`}
        label="AI Accuracy"
        accent="green"
        delay={0}
      />
      <StatTile
        value={!stats ? "…" : data?.unavailable ? "—" : String(total)}
        label="Predictions"
        accent="gold"
        delay={60}
      />
      <StatTile
        value={!stats ? "…" : data?.unavailable ? "—" : `${streak}${stats.streakType ?? ""}`}
        label={stats?.streakType === "L" ? "Cold streak" : "Win Streak"}
        accent="cyan"
        delay={120}
      />
    </div>
  );
}
