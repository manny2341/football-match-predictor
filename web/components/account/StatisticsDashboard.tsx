"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { computeMetrics } from "@/lib/trackRecord";
import { authHeader } from "@/lib/supabase";
import { accountEntitlements } from "@/lib/entitlements";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

interface Stats {
  /** The published record could not be read; its figures are unknown, not 0. */
  recordUnavailable: boolean;
  /** Settled, published picks behind the figures. */
  sample: number;
  hits: number;
  predictsUsed: number | null;
  predictsLimit: number | null;
  /** Null when the plan details could not be read. Unknown is not unlimited. */
  predictsScope: "daily" | "per_league" | "unlimited" | null;
  accuracy: number;
  avgConfidence: number;
  daysRemaining: number | null;
}

interface Props {
  email: string;
  tierExpiresAt: string | null;
  premium?: boolean;
}

interface TileProps {
  label: string;
  value: string;
  accent: string;        // tailwind text-*
  hint?: string;
}

/** A number and what it counts. These were ring gauges, but the ring meant
 *  nothing for half of them: "∞ unlimited", "100 settled" and "28 days" all
 *  drew a full circle. Visible at rest, not faded in. */
function StatTile({ label, value, accent, hint }: TileProps) {
  return (
    <div className="rounded-2xl border border-outline-subtle bg-surface-base/60 p-3">
      <div className={`font-display text-xl font-extrabold tabular-nums ${accent}`}>{value}</div>
      <div className="mt-1 text-caption font-semibold uppercase tracking-widest text-ink-tertiary">{label}</div>
      {hint && <div className="mt-0.5 text-caption leading-snug text-ink-secondary">{hint}</div>}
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
          api.picksHistory({ n: 100 }).then((live) => ({
            picks: live.picks.filter((p) => p.correct !== null),
            unavailable: !!live.unavailable,
          })),
        ]);
        const settled = picksResp.picks;
        const all = computeMetrics(settled);
        const avgConf = settled.length
          ? settled.reduce((s, p) => s + p.pick_prob, 0) / settled.length
          : 0;
        const daysRemaining = tierExpiresAt
          ? Math.max(0, Math.ceil((new Date(tierExpiresAt).getTime() - Date.now()) / 86_400_000))
          : null;
        const entitlements = accountEntitlements(meResp?.entitlements);
        setStats({
          sample: all.total,
          recordUnavailable: picksResp.unavailable,
          hits: all.hits,
          predictsUsed: entitlements?.predictor.used_today ?? null,
          predictsLimit: entitlements?.predictor.daily_limit ?? null,
          predictsScope: entitlements?.predictor.scope ?? null,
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="status" aria-label="Loading account overview">
        {[0, 1, 2, 3].map((i) => (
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

  const accent = premium ? "text-ds-warn" : "text-ds-accent";

  const predictsValue = stats.predictsScope === null ? "—"
    : stats.predictsScope === "per_league" && stats.predictsLimit != null
    ? `${stats.predictsLimit}/league`
    : stats.predictsLimit != null
      ? `${stats.predictsUsed ?? 0}/${stats.predictsLimit}`
      : "Unlimited";

  // Four tiles, not six: "Correct picks 62" restated "Published accuracy
  // 62%" from the same 100 picks, so the count now sits under the rate.
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile
        label="Predictions used"
        value={predictsValue}
        accent={accent}
        hint={stats.predictsScope === null ? "Couldn't load just now"
          : stats.predictsScope === "per_league" ? "per league daily" : stats.predictsLimit ? "today" : "on your plan"}
      />
      <StatTile
        label="Published accuracy"
        value={stats.sample === 0 ? "—" : `${Math.round(stats.accuracy * 100)}%`}
        accent={accent}
        hint={stats.recordUnavailable ? "Couldn't load just now" : stats.sample === 0
          ? "No settled picks yet"
          : `${stats.hits} of the last ${stats.sample} settled`}
      />
      <StatTile
        label="Avg estimated chance"
        value={stats.sample === 0 ? "—" : `${Math.round(stats.avgConfidence * 100)}%`}
        accent={accent}
        hint="across those picks"
      />
      <StatTile
        label="Days remaining"
        value={stats.daysRemaining != null ? String(stats.daysRemaining) : "—"}
        accent={accent}
        hint={tierExpiresAt ? "until access ends" : "no expiry"}
      />
    </div>
  );
}
