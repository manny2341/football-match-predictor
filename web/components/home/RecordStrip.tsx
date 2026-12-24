import Link from "next/link";
import { ArrowRight, Clock, Info } from "lucide-react";
import type { Pick, PicksHistoryResponse } from "@/lib/api";
import { displayPickTerms } from "@/lib/pickLabel";

/**
 * The live record: performance, transparency and trust in one block.
 *
 * Every figure is read from /picks/history's all_time block, which counts
 * picks_history rows with correct IS NOT NULL: the same definition the Track
 * Record page uses. Won is all_time.hits, lost is graded minus hits, the win
 * rate and the bar are computed from those two, and pending and voided picks
 * are in neither (pending_count is shown on its own). Nothing here is typed
 * in. When the summary is missing the block says so and shows no number,
 * because a stale or invented figure on the first screen is the one thing
 * this product cannot afford.
 *
 * Redesigned 9 Nov 2026 to the owner's brief: headline "Every pick. Every
 * result.", four metric cards with the win rate most prominent, a won/lost
 * bar, a pending row and a full-width button to the Track Record. Colours are
 * the design-system tokens (win, loss, warn), so both themes keep working.
 * Server-safe: no hooks, the win-rate explanation is a native <details>.
 *
 * Used on the homepage (HomeClient) and /how-to-choose-a-prediction-site.
 *
 * `recent` (homepage only) adds the latest settled picks as compact rows. It
 * replaced a separate "latest settled picks" section further down the page:
 * the same record, told twice, about a phone screen apart.
 */
export function RecordStrip({ history, recent }: {
  history: PicksHistoryResponse | null;
  /** Settled picks, newest first. Unsettled rows are ignored. */
  recent?: Pick[];
}) {
  const all = history?.all_time;
  if (!all || !all.graded) {
    return (
      <section aria-label="Live record" className="home-feature-panel rounded-ds-xl border px-5 py-4 text-ds-sm text-ds-muted">
        The live record could not be loaded just now.{" "}
        <Link href="/track-record" className="font-semibold text-ds-accent underline underline-offset-2">See every result on the Track Record</Link>.
      </section>
    );
  }
  const lost = all.graded - all.hits;
  const wonPct = (all.hits / all.graded) * 100;
  const lostPct = 100 - wonPct;
  const since = formatDay(all.first_graded);
  const latest = formatDay(history?.latest_graded_date ?? null);
  // Rows that can never be graded are not "pending": counting them showed 426
  // here and 236 on the Track Record page for the same ledger.
  const pending = Math.max(0, (history?.pending_count ?? 0) - (history?.unresolvable_count ?? 0));
  const n = (v: number) => v.toLocaleString("en-NG");

  return (
    <section aria-labelledby="live-record-kicker live-record" className="home-feature-panel rounded-ds-xl border p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div id="live-record-kicker" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ds-subtle">
            BankerAI · Live record
          </div>
          <h2 id="live-record" className="font-display text-[26px] font-bold leading-tight tracking-[-0.01em] text-ds-fg sm:text-[30px]">
            Every pick. Every result.
          </h2>
          <p className="max-w-xl text-ds-sm leading-relaxed text-ds-muted">
            BankerAI&apos;s published predictions and how they did. Wins and losses are recorded after
            matches finish.
          </p>
          {since && <p className="text-ds-xs text-ds-subtle">Record since {since}</p>}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-ds-full border border-ds-border px-2.5 py-1 text-ds-xs font-semibold text-ds-win">
          <span className="h-2 w-2 rounded-ds-full bg-ds-win" aria-hidden="true" />
          Live
        </span>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Metric label="Total graded" value={n(all.graded)} />
        <Metric label="Win rate" value={`${wonPct.toFixed(1)}%`} tone="text-ds-win" emphasised />
        <Metric label="Won" value={n(all.hits)} tone="text-ds-win" />
        <Metric label="Lost" value={n(lost)} tone="text-ds-loss" />
      </dl>

      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-3 text-ds-xs">
          <span className="text-ds-muted">Results distribution</span>
          <span className="tabular-nums text-ds-subtle">{n(all.graded)} settled</span>
        </div>
        <div
          role="img"
          aria-label={`${wonPct.toFixed(1)}% won, ${lostPct.toFixed(1)}% lost, of ${n(all.graded)} graded picks`}
          className="mt-2 flex h-2.5 w-full overflow-hidden rounded-ds-full bg-ds-raised"
        >
          <span className="h-full bg-ds-win" style={{ width: `${wonPct}%` }} />
          <span className="h-full bg-ds-loss" style={{ width: `${lostPct}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-ds-xs font-semibold tabular-nums" aria-hidden="true">
          <span className="text-ds-win">{wonPct.toFixed(1)}% won</span>
          <span className="text-ds-loss">{lostPct.toFixed(1)}% lost</span>
        </div>
      </div>

      {(pending > 0 || latest) && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-ds-lg border border-ds-border bg-ds-raised px-4 py-3">
          <div className="min-w-0 text-ds-sm">
            {pending > 0 && (
              <div className="font-semibold text-ds-fg">{n(pending)} pending result{pending === 1 ? "" : "s"}</div>
            )}
            {latest && <div className="text-ds-xs text-ds-muted">Last graded: {latest}</div>}
          </div>
          <Clock size={20} className="shrink-0 text-ds-warn" aria-hidden="true" />
        </div>
      )}

      {recent && <LatestResults picks={recent} />}

      <Link
        href="/track-record"
        className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-ds-md bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg transition-[filter] hover:brightness-[1.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
      >
        Explore all results <ArrowRight size={16} aria-hidden="true" />
      </Link>

      <p className="mt-4 text-ds-xs leading-relaxed text-ds-muted">
        Every published pick is recorded before kickoff and graded after the final result.
      </p>
      <details className="mt-2 text-ds-xs text-ds-muted">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold text-ds-fg">
          <Info size={14} aria-hidden="true" /> How the win rate is counted
        </summary>
        <p className="mt-1 leading-relaxed">
          Picks won divided by picks graded. A pick still waiting for its result is not counted,
          and a postponed or abandoned match is void: neither a win nor a loss. Past results do not
          guarantee future ones.
        </p>
      </details>
      <p className="mt-2 text-[11px] leading-relaxed text-ds-subtle">
        Football is uncertain. Every prediction can lose. 18+. BankerAI provides information only
        and does not accept bets.
      </p>
    </section>
  );
}

function Metric({ label, value, tone = "text-ds-fg", emphasised = false }: {
  label: string; value: string; tone?: string; emphasised?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-ds-lg border p-3.5 sm:p-4 ${
        emphasised ? "border-ds-win bg-ds-raised" : "border-ds-border bg-ds-raised"
      }`}
    >
      <dt className="text-ds-xs text-ds-muted">{label}</dt>
      <dd className={`mt-1.5 font-display text-[28px] font-bold leading-none tabular-nums sm:text-[34px] ${tone}`}>
        {value}
      </dd>
    </div>
  );
}

function formatDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(String(iso).slice(0, 10) + "T12:00:00Z");
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** The newest graded pick from each of the three most recent matches, one
 *  line each: score, selection, result. One per match because three markets
 *  on one fixture (three Leganés v Burgos rows, on 14 Nov) tell the reader
 *  about one game, not the record. Newest first and never filtered by
 *  result: a loss stays exactly where it fell. */
function LatestResults({ picks }: { picks: Pick[] }) {
  const seen = new Set<string>();
  const settled = picks.filter((p) => {
    if (p.correct === null || p.correct === undefined) return false;
    const key = `${String(p.date ?? "").slice(0, 10)}|${p.home}|${p.away}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
  if (!settled.length) return null;
  return (
    <div className="mt-4">
      <h3 className="text-ds-xs text-ds-muted">Latest results</h3>
      <ul className="mt-2 divide-y divide-ds-border overflow-hidden rounded-ds-lg border border-ds-border bg-ds-raised">
        {settled.map((p, i) => {
          const score = p.actual_score ? `${p.actual_score.home}–${p.actual_score.away}` : "v";
          return (
            <li key={`${p.date}-${p.home}-${p.away}-${i}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-ds-sm font-semibold text-ds-fg">
                  {p.home} <span className="tabular-nums">{score}</span> {p.away}
                </div>
                <div className="truncate text-ds-xs text-ds-muted">
                  {displayPickTerms(p).selection}{p.league_name ? ` · ${p.league_name}` : ""}
                </div>
              </div>
              <span className={`shrink-0 rounded-ds-full border px-2.5 py-0.5 text-ds-xs font-semibold ${
                p.correct ? "border-ds-win/40 text-ds-win" : "border-ds-loss/40 text-ds-loss"
              }`}>
                {p.correct ? "Won" : "Lost"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

