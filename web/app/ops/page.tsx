"use client";

import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

/**
 * Maintenance dashboard — developer only.
 *
 * Not linked from anywhere, excluded in robots.ts, and useless without the
 * admin token, which is held only by the operator and never shipped to the
 * client bundle. It is a diagnostic surface, not a feature: the whole reason it
 * exists is that "recent picks are missing" and "recent picks were lost" looked
 * identical from the outside, and answering that took a manual DB session.
 *
 * Every number is read from /admin/pick-health, which computes from the picks
 * table and the results files that grading actually reads. Nothing is cached
 * and nothing is hardcoded.
 */
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
const TOKEN_KEY = "bankerai_ops_token";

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

export default function OpsPage() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (tok: string) => {
    if (!tok) return;
    setLoading(true); setError(null);
    try {
      const r = await fetch(`${API_BASE}/admin/pick-health`, {
        headers: { "X-Admin-Token": tok },
        cache: "no-store",
      });
      if (r.status === 401) throw new Error("Invalid admin token.");
      if (!r.ok) throw new Error(`Upstream returned ${r.status}.`);
      const payload: unknown = await r.json();
      if (!isHealth(payload)) throw new Error("Health response was malformed.");
      setData(payload);
      try { sessionStorage.setItem(TOKEN_KEY, tok); } catch { /* ignore */ }
    } catch (e) {
      setData(null);
      if (e instanceof Error && e.message === "Invalid admin token.") {
        try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
      }
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setLoading(false);
    }
  }, []);

  // sessionStorage, not localStorage: the token should not outlive the tab.
  // Restore once and load once. Tying this request to `token` submitted every
  // partial value while an operator typed, leaking prefixes and burning the
  // endpoint's rate limit before the complete token was entered.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(TOKEN_KEY);
      if (saved) {
        setToken(saved);
        void load(saved);
      }
    } catch { /* private mode */ }
  }, [load]);

  const p = data?.picks;

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <header>
        <h1 className="text-ds-xl font-bold text-ds-fg flex items-center gap-2">
          <ShieldAlert size={22} strokeWidth={2} aria-hidden="true" className="text-ds-warn" />
          Maintenance — pick &amp; feed health
        </h1>
        <p className="mt-1 text-ds-sm text-ds-muted">
          Internal diagnostics. Not linked from the app and not indexed.
          {data && <> Generated {new Date(data.generated_at).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })} WAT.</>}
        </p>
      </header>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => { e.preventDefault(); load(token); }}
      >
        <label className="block">
          <span className="block text-ds-xs font-medium uppercase tracking-wide text-ds-subtle mb-1.5">
            Admin token
          </span>
          <input
            id="ops-token"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="ADMIN_TOKEN"
            autoComplete="off"
            spellCheck={false}
            className="min-h-[44px] w-72 rounded-ds-md border border-ds-border bg-ds-inset px-3 text-ds-sm text-ds-fg"
          />
        </label>
        <button
          type="submit"
          disabled={loading || !token}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg disabled:opacity-50"
        >
          <RefreshCw size={15} strokeWidth={2} aria-hidden="true" className={loading ? "animate-spin" : ""} />
          {loading ? "Loading…" : "Load"}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-ds-md border border-ds-loss/40 bg-ds-loss/10 px-4 py-3 text-ds-sm text-ds-fg">
          {error}
        </p>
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

function Metric({ label, value, tone = "neutral" }: {
  label: string; value: number | string; tone?: "ok" | "bad" | "neutral";
}) {
  const colour = tone === "bad" ? "text-ds-loss" : tone === "ok" ? "text-ds-win" : "text-ds-fg";
  const shown = typeof value === "number" ? value.toLocaleString("en-NG") : value;
  return (
    <div className="rounded-ds-md border border-ds-border bg-ds-raised p-3">
      <div className="text-ds-xs uppercase tracking-wide text-ds-subtle">{label}</div>
      <div className={`mt-1 text-ds-lg font-bold tabular-nums ${colour}`}>{shown}</div>
    </div>
  );
}
