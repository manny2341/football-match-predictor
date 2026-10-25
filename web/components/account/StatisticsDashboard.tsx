"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { computeMetrics } from "@/lib/trackRecord";
import { authHeader } from "@/lib/supabase";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

interface Stats {
  /** Settled, published picks behind the figures. */
  sample: number;
  hits: number;
  predictsUsed: number | null;
  predictsLimit: number | null;
  predictsScope: "daily" | "per_league" | "unlimited";
  accuracy: number;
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
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    async function load() {
      setStatus("loading");
      try {
        const [meResp, picksResp] = await Promise.all([
          authHeader().then((h) => fetch(`${API_BASE}/me?email=${encodeURIComponent(email)}`, { cache: "no-store", headers: h })).then((r) => r.ok ? r.json() : null),
          // Published, settled rows only. Fair odds are model probabilities,
          // not historical bookmaker quotes, so no ROI is derived here.
          api.picksHistory({ n: 100 }).then((live) =>
            live.picks.filter((p) => p.correct !== null),
          ),
        ]);
        const all = computeMetrics(picksResp);
        const avgConf = picksResp.length
          ? picksResp.reduce((s, p) => s + p.pick_prob, 0) / picksResp.length
          : 0;
        const daysRemaining = tierExpiresAt
          ? Math.max(0, Math.ceil((new Date(tierExpiresAt).getTime() - Date.now()) / 86_400_000))
          : null;
        setStats({
          sample: all.total,
          hits: all.hits,
          predictsUsed: typeof meResp?.predicts_today === "number" ? meResp.predicts_today : null,
          predictsLimit: meResp?.predicts_daily_limit ?? null,
          predictsScope: meResp?.predicts_limit_scope ?? "daily",
          accuracy: all.hit_rate,
          avgConfidence: avgConf,
          daysRemaining,
        });
        setStatus("ready");
      } catch {
        setStats(null);
        setStatus("error");
      }
    }
    if (email) load();
  }, [email, tierExpiresAt]);

  if (status === "loading") {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3" role="status" aria-label="Loading account overview">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} aria-hidden="true" className="h-24 rounded-2xl border border-outline-subtle bg-surface-hover/40 animate-pulse" />
        ))}
      </div>
    );
  }

  if (status === "error" || !stats) {
    return (
      <div role="alert" className="rounded-2xl border border-outline-subtle bg-surface-base/60 p-4 text-body-sm text-ink-secondary">
        Account statistics are unavailable right now. Your plan and access are unchanged. View the{" "}
        <a href="/track-record" className="font-semibold text-ds-accent underline underline-offset-2">public track record</a>
        {" "}or try again later.
      </div>
    );
  }

  const ringColor = premium ? "#facc15" : "#22c55e";
  const accent = premium ? "text-ds-warn" : "text-ds-accent";

  const predictsProgress = stats.predictsScope === "per_league"
    ? 1
    : stats.predictsLimit && stats.predictsUsed != null
      ? Math.min(1, stats.predictsUsed / stats.predictsLimit)
      : 1;
  const predictsValue = stats.predictsScope === "per_league" && stats.predictsLimit != null
    ? `${stats.predictsLimit}/league`
    : stats.predictsLimit != null
      ? `${stats.predictsUsed ?? 0}/${stats.predictsLimit}`
      : "∞";

  const memberProgress = stats.daysRemaining != null ? Math.max(0, Math.min(1, stats.daysRemaining / 30)) : 1;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <CircularStat
        label="Predictions used"
        value={predictsValue}
        progress={predictsProgress}
        ring={ringColor} accent={accent} delay={0}
        hint={stats.predictsScope === "per_league" ? "per league daily" : stats.predictsLimit ? "today" : "unlimited"}
      />
      <CircularStat
        label="Published accuracy"
        value={stats.sample === 0 ? "—" : `${Math.round(stats.accuracy * 100)}%`}
        progress={stats.accuracy}
        ring={ringColor} accent={accent} delay={60}
        hint={stats.sample === 0
          ? "No settled picks yet"
          : `Last ${stats.sample} settled pick${stats.sample === 1 ? "" : "s"}`}
      />
      <CircularStat
        label="Settled picks"
        value={String(stats.sample)}
        progress={Math.min(1, stats.sample / 100)}
        ring={ringColor}
        accent={accent}
        delay={120}
        hint="Published before kickoff"
      />
      <CircularStat
        label="Correct picks"
        value={String(stats.hits)}
        progress={stats.sample ? stats.hits / stats.sample : 0}
        ring={ringColor} accent={accent} delay={180}
        hint="From the settled sample"
      />
      <CircularStat
        label="Avg estimated chance"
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
        hint={tierExpiresAt ? "until access ends" : "no expiry"}
      />
    </div>
  );
}
