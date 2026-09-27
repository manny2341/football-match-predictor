"use client";

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  CreditCard,
  Database,
  Radio,
  RefreshCw,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { authHeader } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";

/**
 * Owner-only monitoring dashboard.
 *
 * Not linked from anywhere and excluded in robots.ts. It is a diagnostic
 * surface, not a feature: the whole reason it exists is that "recent picks are
 * missing" and "recent picks were lost" looked identical from the outside,
 * and answering that took a manual DB session.
 *
 * Operational health comes from /admin/pick-health; audience and entitlement
 * totals come from /admin/stats. Both require a Supabase-verified account on
 * the server-side admin allowlist, are computed from source-of-truth tables,
 * and are never cached here.
 */
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

interface LeagueHealth {
  code: string;
  name: string;
  source: string;
  latest_fixture: string | null;
  latest_result: string | null;
  days_behind: number | null;
  picks_total: number;
  picks_graded: number;
  picks_pending: number;
  latest_graded: string | null;
  stale: boolean;
  dormant: boolean;
}

interface InvalidRow {
  id: number;
  match_date: string | null;
  league: string;
  home: string;
  away: string;
  pick_label: string;
  created_at: string | null;
}

interface Health {
  generated_at: string;
  picks: {
    total: number; graded: number; pending: number;
    invalid_missing_date: number;
    latest_graded: string | null;
    earliest_pending: string | null;
    last_write: string | null;
  };
  invalid_rows: InvalidRow[];
  leagues: LeagueHealth[];
  stale_leagues: string[];
  dormant_leagues: string[];
  /** Payment gateway mode and any misconfiguration. Live secret key paired
   *  with test plan codes fails at checkout, in front of a paying customer,
   *  with nothing obviously broken upstream — so it is surfaced here. */
  payments?: { mode: string; email_configured?: boolean; warnings: string[] };
  sync: {
    last_success: string | null;
    last_failure: string | null;
    grading_failures: number;
  };
}

interface AdminStats {
  total: number;
  by_tier: {
    waitlist: number;
    free: number;
    silver: number;
    gold: number;
    diamond: number;
  };
  with_future_expiry: number;
  founding: {
    spots_used: number;
    cap: number;
    spots_left: number;
    open: boolean;
    warn_at: number;
  };
  as_of: string;
}

class AdminRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const nullableString = (value: unknown) => value == null || typeof value === "string";
const finiteNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);

function isHealth(value: unknown): value is Health {
  if (!isRecord(value) || typeof value.generated_at !== "string"
      || Number.isNaN(Date.parse(value.generated_at))
      || !isRecord(value.picks) || !isRecord(value.sync)
      || !Array.isArray(value.invalid_rows) || !Array.isArray(value.leagues)
      || !Array.isArray(value.stale_leagues) || !Array.isArray(value.dormant_leagues)) return false;
  const picks = value.picks;
  const sync = value.sync;
  return ["total", "graded", "pending", "invalid_missing_date"]
    .every((key) => finiteNumber(picks[key]))
    && [picks.latest_graded, picks.earliest_pending, picks.last_write].every(nullableString)
    && finiteNumber(sync.grading_failures)
    && [sync.last_success, sync.last_failure].every(nullableString)
    && value.invalid_rows.every((row) => isRecord(row)
      && finiteNumber(row.id)
      && [row.league, row.home, row.away, row.pick_label].every((item) => typeof item === "string")
      && [row.match_date, row.created_at].every(nullableString))
    && value.leagues.every((league) => isRecord(league)
      && [league.code, league.name, league.source].every((item) => typeof item === "string")
      && [league.latest_fixture, league.latest_result, league.latest_graded].every(nullableString)
      && (league.days_behind == null || finiteNumber(league.days_behind))
      && [league.picks_total, league.picks_graded, league.picks_pending].every(finiteNumber)
      && typeof league.stale === "boolean" && typeof league.dormant === "boolean")
    && value.stale_leagues.every((item) => typeof item === "string")
    && value.dormant_leagues.every((item) => typeof item === "string")
    && (value.payments == null || (isRecord(value.payments)
      && typeof value.payments.mode === "string"
      && (value.payments.email_configured == null || typeof value.payments.email_configured === "boolean")
      && Array.isArray(value.payments.warnings)
      && value.payments.warnings.every((warning) => typeof warning === "string")));
}

function isAdminStats(value: unknown): value is AdminStats {
  if (!isRecord(value) || !finiteNumber(value.total)
      || !isRecord(value.by_tier) || !isRecord(value.founding)
      || !finiteNumber(value.with_future_expiry)
      || typeof value.as_of !== "string" || Number.isNaN(Date.parse(value.as_of))) return false;
  const byTier = value.by_tier;
  const founding = value.founding;
  return ["waitlist", "free", "silver", "gold", "diamond"]
    .every((tier) => finiteNumber(byTier[tier]))
    && ["spots_used", "cap", "spots_left", "warn_at"]
      .every((key) => finiteNumber(founding[key]))
    && typeof founding.open === "boolean";
}

async function fetchAdminData<T>(
  path: string,
  headers: Record<string, string>,
  validate: (value: unknown) => value is T,
): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401) throw new AdminRequestError("Your session expired. Sign in again.", 401);
  if (response.status === 403) throw new AdminRequestError("This account is not linked to BankerAI Admin.", 403);
  if (!response.ok) throw new AdminRequestError(`Upstream returned ${response.status}.`, response.status);
  const payload: unknown = await response.json();
  if (!validate(payload)) throw new AdminRequestError(`${path} returned malformed data.`);
  return payload;
}

export default function OpsPage() {
  const { user, loading: sessionLoading } = useSession();
  const userId = user?.id;
  const [data, setData] = useState<Health | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const load = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setError(null);
    setAccessDenied(false);
    const started = performance.now();
    try {
      const headers = await authHeader();
      if (!headers.Authorization) {
        throw new AdminRequestError("Your session expired. Sign in again.", 401);
      }
      const [healthResult, statsResult] = await Promise.allSettled([
        fetchAdminData("/admin/pick-health", headers, isHealth),
        fetchAdminData("/admin/stats", headers, isAdminStats),
      ]);
      const results = [healthResult, statsResult];
      const authorizationFailure = results.find((result) =>
        result.status === "rejected"
        && result.reason instanceof AdminRequestError
        && (result.reason.status === 401 || result.reason.status === 403),
      );
      if (authorizationFailure?.status === "rejected") {
        setData(null);
        setStats(null);
        const reason = authorizationFailure.reason as AdminRequestError;
        setAccessDenied(reason.status === 403);
        throw reason;
      }

      if (healthResult.status === "fulfilled") setData(healthResult.value);
      if (statsResult.status === "fulfilled") setStats(statsResult.value);
      const failed = results.filter((result) => result.status === "rejected").length;
      if (failed === results.length) throw new AdminRequestError("BankerAI monitoring is temporarily unreachable.");
      if (failed > 0) setError("Some monitoring data could not refresh. The last successful values remain visible.");

      setLatencyMs(Math.round(performance.now() - started));
      setLastChecked(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (sessionLoading) return;
    if (!userId) {
      setData(null);
      setStats(null);
      setError(null);
      setAccessDenied(false);
      return;
    }
    void load();
  }, [load, sessionLoading, userId]);

  const hasDashboardData = data !== null || stats !== null;
  useEffect(() => {
    if (!userId || !hasDashboardData) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [hasDashboardData, load, userId]);

  const p = data?.picks;
  const paidMembers = stats
    ? stats.by_tier.silver + stats.by_tier.gold + stats.by_tier.diamond
    : null;
  const syncFailureActive = Boolean(
    data?.sync.last_failure
    && (!data.sync.last_success
      || Date.parse(data.sync.last_failure) > Date.parse(data.sync.last_success)),
  );
  const alerts: { title: string; detail: string }[] = [];
  for (const warning of data?.payments?.warnings ?? []) {
    alerts.push({ title: "Payment configuration", detail: warning });
  }
  if ((p?.invalid_missing_date ?? 0) > 0) {
    alerts.push({
      title: "Ungradable prediction rows",
      detail: `${p?.invalid_missing_date ?? 0} stored pick(s) have no match date and cannot be graded.`,
    });
  }
  if ((data?.sync.grading_failures ?? 0) > 0) {
    alerts.push({
      title: "Grading failures",
      detail: `${data?.sync.grading_failures ?? 0} grading failure event(s) require review.`,
    });
  }
  if ((data?.stale_leagues.length ?? 0) > 0) {
    alerts.push({
      title: "Stale result feeds",
      detail: `${data?.stale_leagues.join(", ")} have pending picks blocked by stale results.`,
    });
  }
  if (syncFailureActive) {
    alerts.push({
      title: "Latest refresh failed",
      detail: `The latest recorded refresh failure is newer than the latest successful refresh.`,
    });
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ds-border pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-ds-xl font-bold text-ds-fg flex items-center gap-2">
              <ShieldCheck size={22} strokeWidth={2} aria-hidden="true" className="text-ds-accent" />
              BankerAI Admin
            </h1>
            {hasDashboardData && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-ds-win/35 bg-ds-win/10 px-2.5 py-1 text-ds-xs font-semibold text-ds-win">
                <span className="h-1.5 w-1.5 rounded-full bg-ds-win" aria-hidden="true" />
                Monitor connected
              </span>
            )}
          </div>
          <p className="mt-1 text-ds-sm text-ds-muted">
            Owner-only monitoring for customers, access, payments, predictions and data feeds.
          </p>
        </div>
        {lastChecked && (
          <div className="text-right text-ds-xs text-ds-subtle" role="status" aria-live="polite">
            <div>Last checked {lastChecked.toLocaleTimeString("en-NG", { timeZone: "Africa/Lagos" })} WAT</div>
            <div>Auto-refresh every 60 seconds · {latencyMs?.toLocaleString("en-NG") ?? "—"} ms</div>
          </div>
        )}
      </header>

      {sessionLoading ? (
        <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-4 text-ds-sm text-ds-muted" role="status">
          Checking your BankerAI account…
        </div>
      ) : user ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-ds-lg border border-ds-border bg-ds-raised p-4">
          <div>
            <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">Administrator account</div>
            <div className="mt-1 text-ds-sm font-semibold text-ds-fg">{user.email}</div>
          </div>
          <Button
            type="button"
            variant="primary"
            onClick={() => void load()}
            disabled={loading || refreshing}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" className={loading || refreshing ? "animate-spin" : ""} />
            {loading ? "Connecting…" : refreshing ? "Refreshing…" : hasDashboardData ? "Refresh now" : "Open dashboard"}
          </Button>
        </div>
      ) : (
        <section className="rounded-ds-lg border border-ds-border bg-ds-raised p-5" aria-labelledby="admin-sign-in">
          <h2 id="admin-sign-in" className="text-ds-base font-semibold text-ds-fg">Sign in to BankerAI Admin</h2>
          <p className="mt-1 max-w-2xl text-ds-sm leading-relaxed text-ds-muted">
            Use your existing BankerAI account. The server verifies the signed-in email before returning any monitoring data.
          </p>
          <Link href="/login?next=/ops" className="mt-4 inline-flex min-h-[44px] items-center rounded-ds-md bg-ds-accent px-4 py-2 text-ds-sm font-semibold text-white hover:brightness-110">
            Sign in with email
          </Link>
        </section>
      )}

      {error && (
        <p role="alert" className="rounded-ds-md border border-ds-loss/40 bg-ds-loss/10 px-4 py-3 text-ds-sm text-ds-fg">
          {error}
        </p>
      )}

      {user && !hasDashboardData && !loading && (
        <section className="rounded-ds-lg border border-ds-border bg-ds-raised p-5" aria-labelledby="admin-access">
          <h2 id="admin-access" className="text-ds-base font-semibold text-ds-fg">
            {accessDenied ? "Admin access is not linked" : "Connect the monitor"}
          </h2>
          <p className="mt-1 max-w-2xl text-ds-sm leading-relaxed text-ds-muted">
            {accessDenied
              ? "This signed-in account is valid, but its verified email is not on the server-side admin allowlist."
              : "BankerAI will open the dashboard after your signed-in account is verified."}
          </p>
        </section>
      )}

      {hasDashboardData && (
        <>
          <section aria-labelledby="overview">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="overview" className="text-ds-base font-semibold text-ds-fg">Overview</h2>
              <span className={`inline-flex items-center gap-1.5 text-ds-xs font-semibold ${
                data == null ? "text-ds-warn" : alerts.length > 0 ? "text-ds-loss" : "text-ds-win"
              }`}>
                {data == null || alerts.length > 0
                  ? <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
                  : <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />}
                {data == null ? "Partial monitoring data" : alerts.length > 0 ? `${alerts.length} issue${alerts.length === 1 ? "" : "s"} need attention` : "All monitored checks pass"}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Metric icon={Activity} label="Monitor state" value={data == null ? "Partial" : alerts.length > 0 ? "Attention" : "Operational"} tone={data == null || alerts.length > 0 ? "bad" : "ok"} />
              <Metric icon={Clock3} label="API round trip" value={latencyMs == null ? "—" : `${latencyMs.toLocaleString("en-NG")} ms`} />
              <Metric icon={Users} label="Accounts" value={stats?.total ?? "—"} />
              <Metric icon={CreditCard} label="Paid members" value={paidMembers ?? "—"} />
              <Metric icon={Database} label="Stored predictions" value={p?.total ?? "—"} />
              <Metric icon={Radio} label="Pending grading" value={p?.pending ?? "—"} tone={(p?.pending ?? 0) > 0 ? "neutral" : "ok"} />
              <Metric label="Stale feeds blocking picks" value={data?.stale_leagues.length ?? "—"} tone={(data?.stale_leagues.length ?? 0) > 0 ? "bad" : "ok"} />
              <Metric label="Payment warnings" value={data?.payments?.warnings.length ?? "—"} tone={(data?.payments?.warnings.length ?? 0) > 0 ? "bad" : "ok"} />
            </div>
          </section>

          {alerts.length > 0 ? (
            <section aria-labelledby="attention">
              <h2 id="attention" className="mb-3 flex items-center gap-2 text-ds-base font-semibold text-ds-fg">
                <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" className="text-ds-loss" />
                Attention needed
              </h2>
              <ul className="space-y-2">
                {alerts.map((alert) => (
                  <li key={`${alert.title}:${alert.detail}`} className="rounded-ds-md border border-ds-loss/35 bg-ds-loss/10 px-4 py-3">
                    <div className="text-ds-sm font-semibold text-ds-fg">{alert.title}</div>
                    <div className="mt-0.5 text-ds-xs leading-relaxed text-ds-muted">{alert.detail}</div>
                  </li>
                ))}
              </ul>
            </section>
          ) : data ? (
            <section className="flex items-start gap-3 rounded-ds-lg border border-ds-win/35 bg-ds-win/10 p-4" aria-label="Operational status">
              <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0 text-ds-win" />
              <div>
                <div className="text-ds-sm font-semibold text-ds-fg">No active operational alerts</div>
                <p className="mt-0.5 text-ds-xs text-ds-muted">Payment configuration, grading integrity and blocking feed freshness checks currently pass.</p>
              </div>
            </section>
          ) : null}

          {stats && (
            <section aria-labelledby="customers">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 id="customers" className="text-ds-base font-semibold text-ds-fg">Customers &amp; access</h2>
                  <p className="mt-0.5 text-ds-xs text-ds-subtle">Authoritative account tiers from BankerAI&apos;s user table.</p>
                </div>
                <span className="text-ds-xs tabular-nums text-ds-subtle">
                  As of {new Date(stats.as_of).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })} WAT
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                <Metric label="Waitlist" value={stats.by_tier.waitlist} />
                <Metric label="Free" value={stats.by_tier.free} />
                <Metric label="Silver" value={stats.by_tier.silver} />
                <Metric label="Gold" value={stats.by_tier.gold} />
                <Metric label="Diamond" value={stats.by_tier.diamond} />
                <Metric label="Future expiry set" value={stats.with_future_expiry} />
                <Metric label="Founding spots used" value={`${stats.founding.spots_used.toLocaleString("en-NG")} / ${stats.founding.cap.toLocaleString("en-NG")}`} tone={stats.founding.spots_used >= stats.founding.warn_at ? "bad" : "neutral"} />
                <Metric label="Founding spots left" value={stats.founding.spots_left} tone={stats.founding.open ? "ok" : "bad"} />
              </div>
            </section>
          )}
        </>
      )}

      {p && (
        <>
          <section aria-labelledby="pick-store">
            <h2 id="pick-store" className="text-ds-base font-semibold text-ds-fg mb-3">Pick store</h2>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <Metric label="Total stored" value={p.total} />
              <Metric label="Graded" value={p.graded} />
              <Metric label="Pending" value={p.pending} />
              <Metric
                label="Invalid (no match_date)"
                value={p.invalid_missing_date}
                tone={p.invalid_missing_date > 0 ? "bad" : "ok"}
              />
              <Metric label="Latest graded" value={p.latest_graded ?? "—"} />
              <Metric label="Earliest pending" value={p.earliest_pending ?? "—"} />
              <Metric label="Last write" value={p.last_write ? p.last_write.slice(0, 16).replace("T", " ") : "—"} />
              <Metric
                label="Grading failures"
                value={data.sync.grading_failures}
                tone={data.sync.grading_failures > 0 ? "bad" : "ok"}
              />
            </div>
          </section>

          {data.payments && (
            <section aria-labelledby="payments">
              <h2 id="payments" className="text-ds-base font-semibold text-ds-fg mb-3">Payments</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Metric
                  label="Paystack mode"
                  value={data.payments.mode}
                  tone={data.payments.mode === "live" ? "ok" : "neutral"}
                />
                <Metric
                  label="Config warnings"
                  value={data.payments.warnings.length}
                  tone={data.payments.warnings.length > 0 ? "bad" : "ok"}
                />
                <Metric
                  label="Transactional email"
                  value={data.payments.email_configured ? "configured" : "NOT configured"}
                  tone={data.payments.email_configured ? "ok" : "bad"}
                />
              </div>
              {data.payments.warnings.length > 0 ? (
                <ul className="mt-3 space-y-1.5">
                  {data.payments.warnings.map((w, i) => (
                    <li key={i} className="rounded-ds-md border border-ds-loss/40 bg-ds-loss/10 p-2.5 text-ds-sm text-ds-fg">
                      {w}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-ds-xs text-ds-subtle">
                  {data.payments.mode === "live"
                    ? "Live key with live plan codes. Checkout is configured correctly."
                    : "Test mode — no live payments will be taken."}
                </p>
              )}
            </section>
          )}

          <section aria-labelledby="sync">
            <h2 id="sync" className="text-ds-base font-semibold text-ds-fg mb-3">Sync</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Metric label="Last successful sync" value={data.sync.last_success ?? "not recorded"} />
              <Metric label="Last failed sync" value={data.sync.last_failure ?? "not recorded"} />
            </div>
            {!data.sync.last_success && (
              <p className="mt-2 text-ds-xs text-ds-subtle">
                Sync history is empty because the refresh job doesn&apos;t log an event yet —
                treat &ldquo;not recorded&rdquo; as unknown, not as success.
              </p>
            )}
          </section>

          {p.invalid_missing_date > 0 && (
            <section aria-labelledby="invalid">
              <h2 id="invalid" className="text-ds-base font-semibold text-ds-fg mb-1 flex items-center gap-2">
                <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" className="text-ds-warn" />
                Ungradable rows ({p.invalid_missing_date})
              </h2>
              <p className="mb-3 text-ds-xs text-ds-subtle">
                Empty match_date, so grading skips them forever. The write path now rejects
                these; these are pre-validation leftovers. Review
                {" "}<code className="text-ds-fg">scripts/cleanup_invalid_picks.sql</code>{" "}
                before removing anything.
              </p>
              <div className="overflow-x-auto rounded-ds-md border border-ds-border">
                <table className="w-full text-ds-xs">
                  <thead className="bg-ds-hover text-ds-subtle">
                    <tr>
                      <th scope="col" className="p-2 text-left">ID</th>
                      <th scope="col" className="p-2 text-left">League</th>
                      <th scope="col" className="p-2 text-left">Home</th>
                      <th scope="col" className="p-2 text-left">Away</th>
                      <th scope="col" className="p-2 text-left">Pick</th>
                      <th scope="col" className="p-2 text-left">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.invalid_rows.map((r) => (
                      <tr key={r.id} className="border-t border-ds-border">
                        <td className="p-2 tabular-nums text-ds-fg">{r.id}</td>
                        <td className="p-2 text-ds-muted">{r.league}</td>
                        <td className="p-2 text-ds-fg">{r.home}</td>
                        <td className="p-2 text-ds-fg">{r.away}</td>
                        <td className="p-2 text-ds-muted">{r.pick_label}</td>
                        <td className="p-2 tabular-nums text-ds-subtle">
                          {r.created_at ? r.created_at.slice(0, 16).replace("T", " ") : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section aria-labelledby="feeds">
            <h2 id="feeds" className="text-ds-base font-semibold text-ds-fg mb-1">Feed health by league</h2>
            <p className="mb-3 text-ds-xs text-ds-subtle">
              <b className="text-ds-loss">Stale</b> = more than 30 days behind <em>and</em> holding picks
              that can&apos;t settle. <b className="text-ds-fg">Dormant</b> = behind but with nothing
              pending, i.e. a closed season. Behind-ness alone flags all of Europe every summer,
              which is why the two are separated.
              {" "}Stale now: {data.stale_leagues.length ? data.stale_leagues.join(", ") : "none"}.
              {" "}Dormant: {data.dormant_leagues.length}.
            </p>
            <div className="overflow-x-auto rounded-ds-md border border-ds-border">
              <table className="w-full text-ds-xs">
                <thead className="bg-ds-hover text-ds-subtle">
                  <tr>
                    <th scope="col" className="p-2 text-left">League</th>
                    <th scope="col" className="p-2 text-left">Latest fixture</th>
                    <th scope="col" className="p-2 text-left">Latest result</th>
                    <th scope="col" className="p-2 text-right">Days behind</th>
                    <th scope="col" className="p-2 text-right">Picks</th>
                    <th scope="col" className="p-2 text-right">Graded</th>
                    <th scope="col" className="p-2 text-right">Pending</th>
                    <th scope="col" className="p-2 text-left">Source</th>
                    <th scope="col" className="p-2 text-left">State</th>
                  </tr>
                </thead>
                <tbody>
                  {data.leagues.map((l) => (
                    <tr key={l.code} className="border-t border-ds-border">
                      <td className="p-2 text-ds-fg whitespace-nowrap">
                        <span className="text-ds-subtle tabular-nums">{l.code}</span> {l.name}
                      </td>
                      <td className="p-2 tabular-nums text-ds-muted">{l.latest_fixture ?? "—"}</td>
                      <td className="p-2 tabular-nums text-ds-muted">{l.latest_result ?? "—"}</td>
                      <td className="p-2 text-right tabular-nums text-ds-muted">{l.days_behind ?? "—"}</td>
                      <td className="p-2 text-right tabular-nums text-ds-fg">{l.picks_total}</td>
                      <td className="p-2 text-right tabular-nums text-ds-win">{l.picks_graded}</td>
                      <td className="p-2 text-right tabular-nums text-ds-warn">{l.picks_pending}</td>
                      <td className="p-2 text-ds-subtle whitespace-nowrap">{l.source}</td>
                      <td className="p-2 whitespace-nowrap">
                        {l.stale ? (
                          <span className="inline-flex items-center gap-1 text-ds-loss font-semibold">
                            <AlertTriangle size={12} strokeWidth={2.5} aria-hidden="true" />Stale
                          </span>
                        ) : l.dormant ? (
                          <span className="text-ds-subtle">Dormant</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-ds-win">
                            <CheckCircle2 size={12} strokeWidth={2.5} aria-hidden="true" />Current
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, tone = "neutral", icon: Icon }: {
  label: string;
  value: number | string;
  tone?: "ok" | "bad" | "neutral";
  icon?: LucideIcon;
}) {
  const colour = tone === "bad" ? "text-ds-loss" : tone === "ok" ? "text-ds-win" : "text-ds-fg";
  const shown = typeof value === "number" ? value.toLocaleString("en-NG") : value;
  return (
    <div className="rounded-ds-md border border-ds-border bg-ds-raised p-3">
      <div className="flex items-center gap-1.5 text-ds-xs uppercase tracking-wide text-ds-subtle">
        {Icon && <Icon size={13} strokeWidth={2} aria-hidden="true" />}
        {label}
      </div>
      <div className={`mt-1 text-ds-lg font-bold tabular-nums ${colour}`}>{shown}</div>
    </div>
  );
}
