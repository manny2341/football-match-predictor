"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { computeMetrics } from "@/lib/trackRecord";

interface StatTileProps {
  value: string;
  label: string;
  accent: "green" | "gold" | "cyan";
  delay: number;
}

const ACCENT: Record<StatTileProps["accent"], string> = {
  green: "text-ng-green-light",
  gold:  "text-gold",
  cyan:  "text-[#7dd3fc]",
};

function StatTile({ value, label, accent, delay }: StatTileProps) {
  return (
    <div
      className="relative overflow-hidden rounded-2xl border border-outline-subtle bg-surface-base/60 backdrop-blur-sm p-4 shadow-md opacity-0 animate-slide-up"
      style={{ animationDelay: `${delay}ms`, animationFillMode: "forwards" }}
    >
      <div className={`font-display text-3xl font-extrabold tabular-nums ${ACCENT[accent]}`}>
        {value}
      </div>
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mt-1">
        {label}
      </div>
    </div>
  );
}

export function QuickStats() {
  const [stats, setStats] = useState<{ acc: number; total: number; streak: number; streakType: "W" | "L" | null } | null>(null);

  useEffect(() => {
    api.picks({ mode: "backtest", n: 100 })
      .then((r) => {
        const m = computeMetrics(r.picks);
        setStats({
          acc: m.hit_rate * 100,
          total: r.picks.length,
          streak: m.current_streak?.length ?? 0,
          streakType: m.current_streak?.type ?? null,
        });
      })
      .catch(() => setStats({ acc: 0, total: 0, streak: 0, streakType: null }));
  }, []);

  const acc = stats?.acc ?? 0;
  const total = stats?.total ?? 0;
  const streak = stats?.streak ?? 0;

  return (
    <div className="grid grid-cols-3 gap-2.5">
      <StatTile
        value={stats ? `${acc.toFixed(1)}%` : "…"}
        label="AI Accuracy"
        accent="green"
        delay={0}
      />
      <StatTile
        value={stats ? String(total) : "…"}
        label="Predictions"
        accent="gold"
        delay={60}
      />
      <StatTile
        value={stats ? `${streak}${stats.streakType ?? ""}` : "…"}
        label={stats?.streakType === "L" ? "Cold streak" : "Win Streak"}
        accent="cyan"
        delay={120}
      />
    </div>
  );
}
