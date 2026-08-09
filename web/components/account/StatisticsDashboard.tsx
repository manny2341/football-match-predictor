"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { computeMetrics, filterByWindow } from "@/lib/trackRecord";
import { authHeader } from "@/lib/supabase";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

interface Stats {
  /** Settled picks behind the figures. 0 means unknown, not 0%. */
  sample: number;
  /** False when showing backtest figures because nothing has settled. */
  isLive: boolean;
  predictsUsed: number;
  predictsLimit: number | null;
  accuracy: number;
  monthlyROI: number;
  winRate: number;
  avgConfidence: number;
  daysRemaining: number | null;
}

interface Props {
  email: string;
  tierExpiresAt: string | null;
  premium?: boolean;
}

interface RingProps {
  label: string;
  value: string;
  progress: number;      // 0..1
  ring: string;          // hex
  accent: string;        // tailwind text-*
  delay: number;
  hint?: string;
}

function CircularStat({ label, value, progress, ring, accent, delay, hint }: RingProps) {
  const size = 84;
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const dash = circ * Math.max(0, Math.min(1, progress));
  const gap = circ - dash;

  return (
    <div
      className="rounded-2xl border border-outline-subtle bg-surface-base/60 backdrop-blur-sm p-3 flex items-center gap-3 opacity-0 animate-slide-up"
      style={{ animationDelay: `${delay}ms`, animationFillMode: "forwards" }}
    >
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-outline-subtle" />
          <circle
            cx={size / 2} cy={size / 2} r={radius}
            fill="none" stroke={ring} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${dash} ${gap}`}
            style={{ transition: "stroke-dasharray 700ms ease-out" }}
          />
        </svg>
        <div className={`absolute inset-0 grid place-items-center ${accent} font-display font-extrabold tabular-nums`}
             style={{ fontSize: 16 }}>
          {value}
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">{label}</div>
        {hint && <div className="text-caption text-ink-secondary mt-0.5 truncate">{hint}</div>}
      </div>
    </div>
  );
}

export function StatisticsDashboard({ email, tierExpiresAt, premium }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [meResp, picksResp] = await Promise.all([
          authHeader().then((h) => fetch(`${API_BASE}/me?email=${encodeURIComponent(email)}`, { cache: "no-store", headers: h })).then((r) => r.ok ? r.json() : null),
          // Settled record first. This used to be the backtest unconditionally,
          // labelled "Last 100 picks" — a simulation shown as the customer's
          // own accuracy on their account page.
          // Settled picks only — no backtest fallback. A customer's account
          // page showing a simulation as their accuracy is the worst place
          // for that confusion to live.
          api.picksHistory({ n: 100 }).then((live) => ({
            picks: live.picks.filter((p) => p.correct !== null),
            isLive: true,
          })),
        ]);
        const all = computeMetrics(picksResp.picks);
        const recent30 = computeMetrics(filterByWindow(picksResp.picks, 30));
        const avgConf = picksResp.picks.length
          ? picksResp.picks.reduce((s, p) => s + p.pick_prob, 0) / picksResp.picks.length
          : 0;
        const daysRemaining = tierExpiresAt
          ? Math.max(0, Math.ceil((new Date(tierExpiresAt).getTime() - Date.now()) / 86_400_000))
          : null;
        setStats({
          sample: all.total,
          isLive: picksResp.isLive,
          predictsUsed: meResp?.predicts_today ?? 0,
          predictsLimit: meResp?.predicts_daily_limit ?? null,
          accuracy: all.hit_rate,
          monthlyROI: recent30.roi_per_bet,
          winRate: all.hit_rate,
          avgConfidence: avgConf,
          daysRemaining,
        });
      } catch {
        setStats(null);
      }
    }
    if (email) load();
  }, [email, tierExpiresAt]);

  if (!stats) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-24 rounded-2xl border border-outline-subtle bg-surface-hover/40 animate-pulse" />
        ))}
      </div>
    );
  }

  const ringColor = premium ? "#facc15" : "#22c55e";
  const accent = premium ? "text-ds-warn" : "text-ds-accent";

  const predictsProgress = stats.predictsLimit ? Math.min(1, stats.predictsUsed / stats.predictsLimit) : 1;
  const predictsValue = stats.predictsLimit != null
    ? `${stats.predictsUsed}/${stats.predictsLimit}`
    : "∞";

  const memberProgress = stats.daysRemaining != null ? Math.max(0, Math.min(1, stats.daysRemaining / 30)) : 1;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <CircularStat
        label="Predictions used"
        value={predictsValue}
        progress={predictsProgress}
        ring={ringColor} accent={accent} delay={0}
        hint={stats.predictsLimit ? "today" : "unlimited"}
      />
      <CircularStat
        label="AI accuracy"
        value={stats.sample === 0 ? "—" : `${Math.round(stats.accuracy * 100)}%`}
        progress={stats.accuracy}
        ring={ringColor} accent={accent} delay={60}
        hint={stats.sample === 0
          ? "No settled picks yet"
          : stats.isLive
            ? `Last ${stats.sample} settled pick${stats.sample === 1 ? "" : "s"}`
            : `Backtest · ${stats.sample} picks`}
      />
      <CircularStat
        label="Monthly ROI"
        value={`${stats.monthlyROI >= 0 ? "+" : ""}${(stats.monthlyROI * 100).toFixed(0)}%`}
        progress={Math.min(1, Math.max(0, stats.monthlyROI + 0.5))}
        ring={stats.monthlyROI >= 0 ? ringColor : "#ef4444"}
        accent={stats.monthlyROI >= 0 ? accent : "text-danger"}
        delay={120}
        hint="Last 30 days · 1u stake"
      />
      <CircularStat
        label="Win rate"
        value={`${Math.round(stats.winRate * 100)}%`}
        progress={stats.winRate}
        ring={ringColor} accent={accent} delay={180}
        hint="All-time"
      />
      <CircularStat
        label="AI confidence"
        value={`${Math.round(stats.avgConfidence * 100)}%`}
        progress={stats.avgConfidence}
        ring={ringColor} accent={accent} delay={240}
        hint="Avg across picks"
      />
      <CircularStat
        label="Days remaining"
        value={stats.daysRemaining != null ? String(stats.daysRemaining) : "∞"}
        progress={memberProgress}
        ring={ringColor} accent={accent} delay={300}
        hint={tierExpiresAt ? "until renewal" : "no expiry"}
      />
    </div>
  );
}
