"use client";

import { BookOpen, CheckCircle2, Info, Lock, Search, Shield, XCircle } from "lucide-react";

import { useEffect, useMemo, useState } from "react";
import { api, type Pick, type League } from "@/lib/api";
import { Stat, StatRow, StatCell } from "@/components/ui/Stat";
import {
  computeMetrics, computeSeries, filterByWindow,
  computeCommitmentHash,
  computeMonthlySeries, confidenceBand,
} from "@/lib/trackRecord";
import { TrackRecordCharts } from "@/components/TrackRecordCharts";
import { describePick } from "@/lib/pickLabel";
import { HitRateChart, ProfitLossChart, MonthlySummaryCards } from "@/components/charts/MonthlyCharts";

type DateRangeKey = "all" | "7" | "30" | "90" | "365";
/** Rows shown before the reader asks for the rest. */
const ROWS_PER_PAGE = 25;

const DATE_RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: "all",  label: "All time" },
  { key: "7",    label: "Last 7 days" },
  { key: "30",   label: "Last 30 days" },
  { key: "90",   label: "Last 90 days" },
  { key: "365",  label: "Last 12 months" },
];

export interface TrackRecordSeed {
  picks: Pick[];
  leagues: League[];
  grading: {
    latestGraded: string | null; pending: number; stored: number;
    unresolvable?: number;
  } | null;
}

export default function TrackRecordClient({ seed }: { seed?: TrackRecordSeed | null }) {
  // Seeded from the server render. The record, the headline counts and the
  // league filter are all in the HTML, so a phone sees the table immediately
  // instead of ~2s after the shell. The effects below still run and replace
  // this with a live read.
  const [scoredPicks, setScoredPicks] = useState<Pick[]>(seed?.picks ?? []);
  const [upcomingPicks, setUpcomingPicks] = useState<Pick[]>([]);
  const [commitmentHash, setCommitmentHash] = useState<string>("");
  const [filter, setFilter] = useState<"all" | "wins" | "losses">("all");
  // The table rendered up to 100 rows, which is a long scroll before anything
  // else on the page is reachable. Show a readable slice and let the reader
  // ask for the rest — the full record is still one tap away, so nothing is
  // hidden, just not forced.
  const [showAllRows, setShowAllRows] = useState(false);
  const [leagueFilter, setLeagueFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [allLeagues, setAllLeagues] = useState<League[]>(seed?.leagues ?? []);
  // Whether the numbers above come from picks we actually published, or from
  // the backtest standing in while live history fills up. Surfaced to the user
  // — claiming a backtest is a live record would be dishonest.
  const [source, setSource] = useState<"live" | "backtest">(seed?.picks?.length ? "live" : "backtest");
  // Grading state as reported by the API. Null latestGraded means nothing has
  // been graded yet, which the empty state has to say out loud.
  const [grading, setGrading] = useState<{
    latestGraded: string | null; pending: number; stored: number;
    unresolvable?: number;
  } | null>(seed?.grading ?? null);

  useEffect(() => {
    // Prefer the real published record; fall back to the backtest only when we
    // haven't graded any live picks yet. Previously this page read the backtest
    // unconditionally, so real results could never appear here no matter how
    // many picks had settled.
    // The hit rate is computed over whatever this returns, so a cap here
    // silently judges the model on a subset. At n=500 the page was rating
    // itself on 500 of 956 settled picks. Ask for the lot.
    api.picksHistory({ n: 5000 }).then((live) => {
      // Grading state comes from the server, computed over the whole table.
      // Deriving it from the returned rows would silently under-report as soon
      // as `n` truncates, and the banner has to be exact.
      setGrading({
        latestGraded: live.latest_graded_date ?? null,
        pending: live.pending_count ?? 0,
        stored: live.stored_total ?? 0,
        unresolvable: live.unresolvable_count ?? 0,
      });
      // Published picks only. This page is the product's credibility claim,
      // so substituting re-scored history when the live record is thin
      // inflates it with matches that were never published. The banner and
      // empty state already explain a sparse record honestly.
      setScoredPicks(live.picks);
      setSource("live");
    }).catch(() => { setSource("live"); });
    // Deliberately anonymous — do NOT add `email` here. /picks is tier-gated,
    // so an identified request returns a different slate, and this call feeds
    // the commitment hash rendered below as "anyone can verify". A hash that
    // varies by the viewer's tier is unverifiable: a Diamond member would hash
    // 25 picks and a visitor 3, and neither could reproduce the other. The
    // commitment has to cover one public slate, the same for everybody.
    api.picks({ mode: "upcoming", n: 25 }).then(async (r) => {
      setUpcomingPicks(r.picks);
      setCommitmentHash(await computeCommitmentHash(r.picks));
    }).catch(() => {});
    // Fetch the FULL supported-league list so the dropdown shows every league
    // the model covers, not just the summer in-season ones with scored picks.
    api.leagues().then(setAllLeagues).catch(() => {});
  }, []);

  // Apply the page-level filters (league + date range) to every downstream
  // metric so headline totals, rolling windows, charts, and the pick list
  // all reflect the same slice.
  const filteredScoped = useMemo(() => {
    let base = scoredPicks;
    if (leagueFilter !== "all") base = base.filter((p) => p.league === leagueFilter);
    if (dateRange !== "all") base = filterByWindow(base, Number(dateRange));
    return base;
  }, [scoredPicks, leagueFilter, dateRange]);

  const scoped = useMemo(() => computeMetrics(filteredScoped), [filteredScoped]);
  const allTime = useMemo(() => computeMetrics(scoredPicks), [scoredPicks]);
  const last7 = useMemo(() => computeMetrics(filterByWindow(scoredPicks, 7)),  [scoredPicks]);
  const last30 = useMemo(() => computeMetrics(filterByWindow(scoredPicks, 30)), [scoredPicks]);
  const last90 = useMemo(() => computeMetrics(filterByWindow(scoredPicks, 90)), [scoredPicks]);
  const series = useMemo(() => computeSeries(filteredScoped), [filteredScoped]);
  const monthly = useMemo(() => computeMonthlySeries(filteredScoped), [filteredScoped]);

  // League options for the filter — combine the full model registry with any
  // codes that appear in scored picks (defensive: covers UCLQ/UELQ or similar
  // cross-league codes the /leagues endpoint might not report). Codes with
  // no scored picks yet are marked so users understand why 'No picks match'.
  const leagueOptions = useMemo(() => {
    const withScored = new Set(scoredPicks.map((p) => p.league));
    const seen = new Map<string, { code: string; name: string; flag: string; hasScored: boolean }>();
    for (const l of allLeagues) {
      seen.set(l.code, { code: l.code, name: l.name, flag: l.flag, hasScored: withScored.has(l.code) });
    }
    // Cross-league codes (UCLQ/UELQ) show up in picks but not in api.leagues().
    for (const code of withScored) {
      if (!seen.has(code)) seen.set(code, { code, name: code, flag: "", hasScored: true });
    }
    return [...seen.values()].sort((a, b) => {
      // Sort with-picks first, then alphabetically by name.
      if (a.hasScored !== b.hasScored) return a.hasScored ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [allLeagues, scoredPicks]);

  // "Since launch" totals — everything we've ever published, including
  // pending picks that haven't been graded yet.
  // Counts come from the database, not from adding two fetched lists.
  //
  // This was `scoredPicks.length + upcomingPicks.length`, which double-counts:
  // upcoming picks are now served FROM picks_history, so they are already in
  // scoredPicks. It also fluctuated — upcoming picks drop out as they kick
  // off — so "Published" fell from 146 to 122 and back to 134 within a day.
  // A cumulative total must never go down.
  //
  // stored/pending are computed over the whole table by pick_health(), so they
  // are unaffected by the page's fetch limit.
  const totalPublished = grading?.stored ?? scoredPicks.length;
  const totalPending = grading?.pending ?? 0;
  const totalGraded = grading ? Math.max(0, grading.stored - grading.pending) : allTime.total;

  // Newest date we actually have a result for. Read from the data rather than
  // assumed, so the note can never claim we're more current than we are.
  const newestGradedDate = useMemo(() => {
    const dates = scoredPicks
      .filter((p) => p.correct !== null && p.date)
      .map((p) => String(p.date).slice(0, 10))
      .sort();
    return dates.length ? dates[dates.length - 1] : null;
  }, [scoredPicks]);


  // "26 July 2026" from an ISO date, in the user's locale. Never a hardcoded
  // string — every date on this page is read from the database.
  const fmtDate = (iso: string | null | undefined) => {
    if (!iso) return null;
    const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    // en-GB, not the visitor's locale: the surrounding copy is British English
    // and a date that reads "July 26, 2026" for one user and "26 July 2026" for
    // another makes the same sentence inconsistent. UTC so the day never shifts.
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  };
  const latestGradedLabel = fmtDate(grading?.latestGraded ?? newestGradedDate);

  // When the live record actually begins. Read from the data, never a
  // constant: a start date that drifts from the picks would misdate the whole
  // record, and this page's job is to be checkable.
  const firstGradedDate = useMemo(() => {
    const dates = scoredPicks
      .filter((p) => p.correct !== null && p.date)
      .map((p) => String(p.date).slice(0, 10))
      .sort();
    return dates.length ? dates[0] : null;
  }, [scoredPicks]);
  const firstGradedLabel = fmtDate(firstGradedDate);
  const pendingCount = grading?.pending ?? totalPending;
  // Pending splits two ways: genuinely awaiting a result, and never going to
  // get one. Only the first is a promise we can keep.
  const unresolvableCount = grading?.unresolvable ?? 0;
  const awaitingCount = Math.max(0, pendingCount - unresolvableCount);

  const displayed = filteredScoped
    .filter((p) => filter === "all"
      ? true
      : filter === "wins" ? p.correct : !p.correct)
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  // Rendered on the server and again on the client, seconds apart, so the
  // seconds in this string never matched and React bailed out of hydration
  // (#418) on every load. Client-only, after mount.
  const [commitmentTimeStr, setCommitmentTimeStr] = useState("");
  useEffect(() => {
    const tick = () =>
      setCommitmentTimeStr(new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC");
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  const commitmentDateStr = new Date().toISOString().slice(0, 10);

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-10">
      {/* Grading status banner.
          Users read a record that stops several days short of today as picks
          being hidden. It isn't: predictions are stored the moment they're
          made, but a win or loss can only be written once the results provider
          publishes the final score, and that lags by a few days and varies by
          league. Every figure here is computed server-side from the whole
          picks table — no dates or counts are hardcoded. */}
      {grading && (
        <div
          role="status"
          className="rounded-ds-lg border border-ds-info/40 bg-ds-info/10 p-4 flex items-start gap-3"
        >
          <Info size={18} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0 text-ds-info" />
          <div className="min-w-0 text-body-sm text-ink-secondary leading-relaxed">
            {latestGradedLabel ? (
              <>
                <b className="text-ink-primary">
                  {firstGradedLabel && <>Live record since {firstGradedLabel}. </>}
                  Latest graded match: {latestGradedLabel}.
                </b>{" "}
                {/* Split, because some of these will never resolve: a Draw No
                    Bet on a draw is a push, and a cards or half-time pick in a
                    league whose feed carries neither has nothing to judge it
                    by. Counting them as "waiting for results" promises a
                    result that is not coming, and makes grading look broken. */}
                {awaitingCount > 0 && (
                  <>
                    {awaitingCount} prediction{awaitingCount === 1 ? " is" : "s are"} waiting
                    for official match results.{" "}
                  </>
                )}
                {unresolvableCount > 0 && (
                  <>
                    {unresolvableCount} {unresolvableCount === 1 ? "is" : "are"} settled as a
                    push or cannot be scored, so {unresolvableCount === 1 ? "it is" : "they are"}{" "}
                    excluded from the record rather than counted either way.{" "}
                  </>
                )}
                Results are graded automatically when our verified football data
                provider publishes the final scores.
              </>
            ) : (
              <>
                <b className="text-ink-primary">No predictions have been graded yet.</b>{" "}
                {pendingCount > 0 && <>{pendingCount} {pendingCount === 1 ? "prediction is" : "predictions are"} stored and waiting. </>}
                Results will appear automatically as official match data becomes
                available.
              </>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold"><span className="inline-flex items-center gap-2.5"><Search size={26} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />Track record — nothing hidden</span></h1>
        {/* The copy has to match the data actually on screen. Describing a
            backtest as "every pick we've published" would be a false claim. */}
        {source === "live" ? (
          <p className="text-ds-muted mt-2 max-w-3xl">
            Every pick we've published, with its actual outcome. Wins <b>and</b> losses.
            Numbers refresh as new matches finish. Below you can verify tomorrow's
            picks are committed to <b>before</b> kickoff.
          </p>
        ) : (
          <>
            <p className="text-ds-muted mt-2 max-w-3xl">
              These are <b>real predictions on real matches</b>. Each fixture below was
              scored by the model using only the data available before kickoff — no
              knowledge of the result — and checked against the actual scoreline.
              Below you can verify tomorrow's picks are committed to <b>before</b> kickoff.
            </p>
            <div className="mt-3 inline-flex items-start gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-body-sm text-ink-secondary">
              <span aria-hidden="true"><Info size={16} strokeWidth={2} aria-hidden="true" /></span>
              <span>
                <b className="text-ink-primary">Scored after the fact, not published in advance.</b>{" "}
                The model ran on these fixtures retrospectively, so they measure its
                accuracy rather than a slate you could have followed. The picks we
                publish before kickoff are being graded now and will replace these.
              </span>
            </div>
          </>
        )}
      </div>

      {/* ---------------------------------------------------------------
          AGGREGATE FIRST. Never filtered, never cherry-picked, and every
          figure carries equal visual weight.

          Previously the hit rate was rendered in gold while the loss-making
          P&L sat in default ink — the emphasis itself did the cherry-picking.
          Win rate and ROI now share one row, one size and one treatment, so a
          57% hit rate cannot be read without the negative return beside it.
          Per-league and per-market breakdowns live BELOW this, never instead
          of it, and the filter bar does not touch these numbers.

          Each percentage passes its denominator to <Stat>, which requires it.
      ---------------------------------------------------------------- */}
      <section aria-labelledby="aggregate-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="aggregate-heading" className="text-ds-lg font-semibold text-ds-fg">
            Overall record{source === "backtest" ? " (backtest)" : ""}
          </h2>
          <span className="text-ds-xs text-ds-subtle">
            All published predictions. Not filtered.
          </span>
        </div>

        <StatRow cols={5}>
          <StatCell>
            <Stat label="Published" value={totalPublished} size="lg"
                  hint={`${totalGraded.toLocaleString()} graded`} />
          </StatCell>
          <StatCell>
            <Stat label="Settled" value={totalGraded} size="lg"
                  hint={totalPending > 0 ? `${totalPending} awaiting result` : "all finished"} />
          </StatCell>
          <StatCell>
            <Stat label="Win rate" unit="%" value={allTime.hit_rate * 100}
                  sample={allTime.total} sampleLabel="of" size="lg" />
          </StatCell>
          <StatCell>
            <Stat label="ROI per bet" unit="%" value={allTime.roi_per_bet * 100}
                  sample={allTime.total} sampleLabel="of" size="lg" signed
                  tone={allTime.roi_per_bet < 0 ? "loss" : allTime.roi_per_bet > 0 ? "win" : "neutral"}
                  hint="flat 1u stake" />
          </StatCell>
          <StatCell>
            <Stat label="Profit / loss" unit="u" value={allTime.total_units} size="lg" signed
                  sample={allTime.total} sampleLabel="from"
                  tone={allTime.total_units < 0 ? "loss" : allTime.total_units > 0 ? "win" : "neutral"} />
          </StatCell>
        </StatRow>

        <p className="text-ds-xs text-ds-subtle">
          Past performance does not predict future results. Figures are statistical model
          outputs, not advice or a guarantee of any outcome.
        </p>
      </section>

      {/* Filter bar — controls all downstream sections (except since-launch above
          and Silver+ guarantee). Two dropdowns, sticky feel via card style. */}
      <section className="card p-4 flex flex-wrap items-center gap-3">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mr-1">
          Filter
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="tr-league" className="text-body-sm text-ink-secondary">League:</label>
          <select
            id="tr-league"
            className="bg-surface-base border border-outline-subtle rounded-lg px-3 py-1.5 text-body-sm text-ink-primary focus:border-ng-green transition-colors"
            value={leagueFilter}
            onChange={(e) => setLeagueFilter(e.target.value)}
          >
            <option value="all">All leagues ({leagueOptions.length})</option>
            {leagueOptions.some((l) => l.hasScored) && (
              <optgroup label="With scored history">
                {leagueOptions.filter((l) => l.hasScored).map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.name}
                  </option>
                ))}
              </optgroup>
            )}
            {leagueOptions.some((l) => !l.hasScored) && (
              <optgroup label="No scored picks yet">
                {leagueOptions.filter((l) => !l.hasScored).map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="tr-range" className="text-body-sm text-ink-secondary">Range:</label>
          <select
            id="tr-range"
            className="bg-surface-base border border-outline-subtle rounded-lg px-3 py-1.5 text-body-sm text-ink-primary focus:border-ng-green transition-colors"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DateRangeKey)}
          >
            {DATE_RANGE_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
        </div>
        {(leagueFilter !== "all" || dateRange !== "all") && (
          <button
            onClick={() => { setLeagueFilter("all"); setDateRange("all"); }}
            className="ml-auto text-caption text-ink-tertiary hover:text-ink-primary underline underline-offset-4"
          >
            Clear filters
          </button>
        )}
      </section>

      {/* Headline metric — scoped to filter selection */}
      <section className="grid md:grid-cols-4 gap-4">
        <BigMetric
          label={dateRange === "all" ? "Hit rate (filtered)" : `Hit rate (${DATE_RANGE_OPTIONS.find((o) => o.key === dateRange)?.label.toLowerCase()})`}
          value={`${(scoped.hit_rate * 100).toFixed(1)}%`}
          sub={`${scoped.hits} of ${scoped.total} correct`}
          highlight
        />
        <BigMetric
          label="Total P&L"
          value={`${scoped.total_units >= 0 ? "+" : ""}${scoped.total_units.toFixed(2)}u`}
          sub={`ROI ${(scoped.roi_per_bet * 100).toFixed(1)}% per bet · 1u flat stake`}
          highlight={scoped.total_units > 0}
          negative={scoped.total_units < 0}
        />
        <BigMetric
          label="Current streak"
          value={scoped.current_streak
            ? `${scoped.current_streak.length}${scoped.current_streak.type}`
            : "—"}
          sub={scoped.current_streak?.type === "W" ? "consecutive wins" : "consecutive losses"}
          highlight={scoped.current_streak?.type === "W"}
        />
        <BigMetric
          label="Average odds"
          value={scoped.avg_odds ? scoped.avg_odds.toFixed(2) : "—"}
          sub={`Best streak: ${scoped.best_win_streak}W · worst: ${scoped.worst_loss_streak}L`}
        />
      </section>

      {/* Glossary — helps new users interpret the numbers above without
          leaving the page. Collapsed by default; opens with a click. */}
      <details className="card p-5 group">
        <summary className="cursor-pointer flex items-center gap-2 font-semibold text-ink-primary marker:content-none">
          <span className="text-lg"><BookOpen size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>What do "units", "ROI", and "hit rate" mean?</span>
          <span className="ml-auto text-ink-tertiary group-open:rotate-180 transition-transform">▾</span>
        </summary>
        <div className="mt-4 pt-4 border-t border-outline-subtle grid md:grid-cols-3 gap-5 text-body-sm">
          <div>
            <div className="font-semibold text-ink-primary mb-1">Hit rate</div>
            <div className="text-ink-secondary leading-relaxed">
              What % of our published picks won. A hit rate of 65% means 65 out
              of every 100 picks turned out to be correct. Sanity check: for a
              typical 1X2 pick a coin-flip baseline is ~33% (three outcomes).
            </div>
          </div>
          <div>
            <div className="font-semibold text-ink-primary mb-1">Units (u)</div>
            <div className="text-ink-secondary leading-relaxed">
              A unit is your standard stake — whatever amount you're comfortable
              betting per pick (₦500, ₦1,000, ₦5,000, etc). "+3.20u" means the
              model finished 3.20 stakes ahead. If your unit is ₦1,000, that's
              ₦3,200 profit.
            </div>
          </div>
          <div>
            <div className="font-semibold text-ink-primary mb-1">ROI per bet</div>
            <div className="text-ink-secondary leading-relaxed">
              Return on investment averaged across every pick. ROI of +5% means
              that on average, every 1u staked came back 1.05u. Even a small
              positive ROI is strong long-term — most punters are negative.
            </div>
          </div>
        </div>
      </details>

      {/* Historical performance charts */}
      <section>
        <h2 className="text-xl font-semibold mb-3">Historical performance</h2>
        <TrackRecordCharts points={series} />
      </section>

      {/* Monthly bar chart — reveals seasonality and consistency. */}
      {/* Monthly performance — two charts, never one.
          A percentage and a unit P&L were previously drawn as adjacent bars,
          each scaled to its own maximum, so equal heights meant "79%" and
          "-3.1u". Separate charts with their own axes remove the comparison
          the eye was being invited to make and cannot support. */}
      <section>
        <h2 className="text-xl font-semibold mb-1">Monthly performance</h2>
        <p className="text-caption text-ink-tertiary mb-4">
          Hit rate and returns per calendar month, from graded picks only.
          {firstGradedLabel && <> The live record starts {firstGradedLabel}, so months before
            that are absent rather than empty.</>}{" "}
          A rolling 12 months is shown; use the range filter above for older periods.
        </p>
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="card p-5"><HitRateChart data={monthly} /></div>
          <div className="card p-5"><ProfitLossChart data={monthly} /></div>
        </div>
        {monthly.length > 0 && (
          <div className="mt-5">
            <h3 className="text-body-sm font-semibold text-ink-primary mb-3">Month by month</h3>
            <MonthlySummaryCards data={monthly} />
          </div>
        )}
      </section>

      {/* Rolling windows */}
      <section>
        <h2 className="text-xl font-semibold mb-3">Rolling hit rate — time windows</h2>
        <div className="grid md:grid-cols-3 gap-4">
          <WindowCard label="Last 7 days"  m={last7} />
          <WindowCard label="Last 30 days" m={last30} />
          <WindowCard label="Last 90 days" m={last90} />
        </div>
      </section>

      {/* Guarantee */}
      <section className="bg-ng-green/10 border border-ng-green/40 rounded-lg p-6">
        <div className="flex items-center gap-2">
          <span className="text-2xl"><Shield size={16} strokeWidth={2} aria-hidden="true" /></span>
          <div className="font-bold text-ds-accent">Silver+ guarantee</div>
        </div>
        <p className="text-neutral-300 text-sm mt-2">
          If our verified hit rate drops below <b>55%</b> in any calendar month,
          all Silver, Gold and Diamond subscribers get the following week free —
          no ticket, no questions. This page is the source of truth for that number.
        </p>
      </section>

      {/* Commitment hash */}
      <section>
        <h2 className="text-xl font-semibold mb-1"><Lock size={16} strokeWidth={2} aria-hidden="true" /> Tomorrow&apos;s picks — published before kickoff</h2>
        <p className="text-ds-muted text-sm mb-4 max-w-3xl">
          Picks are written to the record before the matches kick off, and this site serves
          that stored slate rather than re-ranking on each visit. So a pick you see here is
          the same pick that gets graded afterwards — win or lose, it stays on the record.
        </p>
        <p className="text-ds-muted text-sm mb-4 max-w-3xl">
          The fingerprint below is a SHA-256 of the slate exactly as the API is serving it
          now. You can recompute it yourself and confirm this page is not showing you
          something different from the model&apos;s output.{" "}
          <b className="text-ds-fg">What it is not:</b> we do not yet store past
          fingerprints, so it cannot prove the slate is unchanged since yesterday.
          Retaining a daily hash is the next step, and until it ships we will not claim it.
        </p>
        <div className="card p-6 space-y-4">
          <div>
            <div className="text-xs text-ds-subtle uppercase tracking-widest mb-1">
              Computed at
            </div>
            <div className="font-mono text-sm">{commitmentTimeStr}</div>
          </div>
          <div>
            <div className="text-xs text-ds-subtle uppercase tracking-widest mb-1">
              Slate for {commitmentDateStr} + upcoming
            </div>
            <div className="font-mono text-xs break-all text-ds-accent">
              {commitmentHash || "computing…"}
            </div>
            <div className="text-ds-subtle text-xs mt-2">
              Covers {upcomingPicks.length} picks. Recompute it from the public
              API with the commands below — it should match exactly.
            </div>
          </div>
          <details className="text-ds-muted text-xs">
            <summary className="cursor-pointer hover:text-ds-fg">
              How to verify (click)
            </summary>
            <pre className="mt-3 p-3 bg-bg-dark rounded overflow-auto text-[11px] leading-relaxed">
{`# 1. Grab the same slate this page hashed, straight from the model
curl "https://bankerai-production.up.railway.app/picks?mode=upcoming&n=25" \\
  | python3 -c "import sys,json; json.dump(json.load(sys.stdin)['picks'], open('picks.json','w'))"

# 2. Recompute the commitment hash (Python)
python3 -c "
import hashlib, json
with open('picks.json') as f: picks = json.load(f)
rows = [f\\"{p['date']}|{p['league']}|{p['home']}|{p['away']}|{p['pick_team']}|{p['pick_prob']:.4f}|{p['fair_odds']:.2f}\\"
        for p in picks]
print(hashlib.sha256(('\\n'.join(rows)).encode()).hexdigest())
"

# 3. Compare with the fingerprint shown above ↑
#    Matching means this page is serving the model's real output, unedited.`}
            </pre>
          </details>
        </div>
      </section>

      {/* Full history */}
      <section>
        <div className="flex flex-wrap items-center justify-between mb-3 gap-3">
          <h2 className="text-xl font-semibold">Every pick in the current filter</h2>
          <div className="flex bg-surface-raised border border-outline-subtle rounded-lg overflow-hidden text-caption">
            {(["all", "wins", "losses"] as const).map((f) => (
              <button key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 capitalize ${
                  filter === f
                    ? "bg-ds-accent text-ds-accent-fg font-semibold"
                    : "text-ink-secondary hover:text-ink-primary"
                }`}>
                {f}
              </button>
            ))}
          </div>
        </div>

        {/* Why the table stops a few days short of today.
            The results feed we grade against (football-data.co.uk) publishes
            3-4 days after kickoff, so the newest picks are legitimately
            unsettled rather than missing or hidden. Without this the record
            just ends mid-week and the obvious read is that recent picks were
            quietly dropped. */}
        {newestGradedDate && (
          <p className="mb-3 text-caption text-ink-tertiary leading-relaxed">
            Graded up to <b className="text-ink-secondary">{newestGradedDate}</b>.
            {totalPending > 0 && <> {totalPending} newer pick{totalPending === 1 ? "" : "s"} {totalPending === 1 ? "is" : "are"} still awaiting results.</>}
            {" "}Outcomes come from the official results feed, which publishes a
            few days after kickoff — nothing is held back, and nothing is graded
            by hand.
          </p>
        )}

        <div
          className="card overflow-x-auto"
          // A horizontally scrolling region must be reachable by keyboard, or
          // its off-screen columns are unreachable without a mouse.
          tabIndex={0}
          role="region"
          aria-label="Every pick in the current filter"
        >
          <table className="w-full text-sm">
            <thead className="bg-surface-hover border-b border-outline-subtle">
              <tr className="text-left text-ink-tertiary text-caption uppercase tracking-widest">
                <th className="p-3">Date</th>
                <th className="p-3">Match</th>
                <th className="p-3">Pick</th>
                <th className="p-3">Confidence</th>
                {/* "Odds" implied a bookmaker price. For leagues whose feed
                    carries no market — Poland, Switzerland, Romania and the
                    other single-file sources — this column is the model's OWN
                    fair price, 1 / its probability. A reader would reasonably
                    assume they could get 2.35 on a pick showing 2.35; a real
                    bookmaker price carries margin and is always shorter. */}
                <th className="p-3 text-right">Fair odds</th>
                <th className="p-3">Actual</th>
                <th className="p-3 text-center">Result</th>
              </tr>
            </thead>
            <tbody>
              {(showAllRows ? displayed : displayed.slice(0, ROWS_PER_PAGE)).map((p, i) => {
                const band = confidenceBand(p.pick_prob);
                return (
                  <tr key={`${p.date}-${p.home}-${i}`} className="border-t border-outline-subtle">
                    <td className="p-3 text-ink-tertiary tabular-nums">
                      {p.date ? new Date(p.date).toISOString().slice(0, 10) : "—"}
                    </td>
                    <td className="p-3 text-ink-primary">{p.flag} {p.home} vs {p.away}</td>
                    {/* Selection AND market. Showing pick_team alone made a
                        Draw No Bet look like a straight win bet, which is
                        exactly why a grader marking those as losses survived
                        unnoticed — the market was never on screen. */}
                    <td className="p-3">
                      {(() => {
                        const d = describePick(p.selection || "", p.home, p.away);
                        return (
                          <>
                            <span className="font-semibold text-ink-primary">{d.selection}</span>
                            {d.market && (
                              <span className="block text-caption text-ink-tertiary">{d.market}</span>
                            )}
                          </>
                        );
                      })()}
                    </td>
                    <td className="p-3">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-caption font-semibold border ${band.fg} ${band.bg} ${band.border}`}>
                        <span className="tabular-nums">{Math.round(p.pick_prob * 100)}%</span>
                        <span className="opacity-75">·</span>
                        <span>{band.label}</span>
                      </span>
                    </td>
                    <td className="p-3 text-right tabular-nums text-ink-secondary">
                      {p.fair_odds}
                      {p.book_odds == null && (
                        <span
                          className="ml-1 text-ds-subtle"
                          title="Model's own fair price — this league's feed carries no bookmaker odds, so there was no market to price against."
                          aria-label="model estimate, not a bookmaker price"
                        >*</span>
                      )}
                    </td>
                    <td className="p-3 font-mono text-ink-tertiary">
                      {p.actual_score ? `${p.actual_score.home}–${p.actual_score.away}` : "—"}
                    </td>
                    {/* Three states, not two. `correct` is boolean | null and
                        null means not yet graded — rendering that as a loss
                        would understate the record. The emoji-to-SVG pass
                        stripped the glyphs out of these string literals and
                        left `? "" : ""`, so the column had been blank on the
                        one page whose whole purpose is showing wins and losses. */}
                    <td className="p-3 text-center">
                      {p.correct === true ? (
                        <span className="inline-flex items-center gap-1 text-ds-win font-semibold">
                          <CheckCircle2 size={16} strokeWidth={2.5} aria-hidden="true" />
                          <span className="sr-only">Won</span>
                        </span>
                      ) : p.correct === false ? (
                        <span className="inline-flex items-center gap-1 text-ds-loss font-semibold">
                          <XCircle size={16} strokeWidth={2.5} aria-hidden="true" />
                          <span className="sr-only">Lost</span>
                        </span>
                      ) : (
                        <span className="text-ds-subtle" title="Not yet graded">
                          &mdash;<span className="sr-only">Not yet graded</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {displayed.length === 0 && (
                <tr><td colSpan={7} className="p-6 text-center text-ink-tertiary">
                  {/* Three different reasons for an empty table, and they are
                      not interchangeable. "Nothing graded yet" must never look
                      like "no picks match your filter", or the page reads as
                      though results were removed. */}
                  {totalGraded === 0
                    ? <>
                        No predictions have been graded yet. Results will appear
                        automatically as official match data becomes available.
                        {pendingCount > 0 && <> {pendingCount} {pendingCount === 1 ? "prediction is" : "predictions are"} already stored and waiting.</>}
                      </>
                    : leagueFilter !== "all" && !leagueOptions.find((l) => l.code === leagueFilter)?.hasScored
                      ? <>No graded picks yet for this league — its results haven&apos;t been published yet. Nothing has been removed.</>
                      : <>No picks match this filter. Try widening the range above.</>}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {/* Explains the asterisk, and states the limitation once rather than
            leaving readers to infer it from a symbol. */}
        <p className="mt-2 text-caption text-ink-tertiary">
          <span aria-hidden="true">*</span> Fair odds are the model&apos;s own price
          (1 ÷ its probability), not a bookmaker quote. Leagues whose results feed
          carries no market — currently all of them — have no bookmaker price to
          compare against, so returns shown here are modelled, not achieved.
        </p>
        {/* Objective 2 — say plainly how grading works, so a gap in recent
            results can't be read as losing picks being buried. */}
        <div className="mt-6 rounded-ds-lg border border-ds-border bg-ds-raised p-4">
          <h3 className="text-body-sm font-semibold text-ink-primary flex items-center gap-2">
            <Info size={15} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />
            How grading works
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-caption text-ink-secondary leading-relaxed">
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ds-accent">&bull;</span>
              <span>Predictions are saved <b className="text-ink-primary">immediately</b>, before kickoff, and the site serves that stored slate — so the pick you saw is the pick that gets graded.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ds-accent">&bull;</span>
              <span>Win/loss grading happens <b className="text-ink-primary">only after</b> official match results become available from our data provider.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ds-accent">&bull;</span>
              <span>Different leagues publish at different times, so some settle days before others.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ds-accent">&bull;</span>
              <span>A missing recent result means the score isn&apos;t published yet — <b className="text-ink-primary">not</b> that a prediction was deleted or hidden. Losses are counted the same way wins are.</span>
            </li>
          </ul>
        </div>

        {displayed.length > ROWS_PER_PAGE && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-caption text-ink-tertiary">
              Showing{" "}
              <b className="text-ink-secondary">
                {showAllRows ? displayed.length : Math.min(ROWS_PER_PAGE, displayed.length)}
              </b>{" "}
              of {displayed.length} picks in this filter.
            </p>
            <button
              type="button"
              onClick={() => setShowAllRows((v) => !v)}
              className="min-h-[40px] rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-semibold text-ds-fg hover:bg-ds-hover transition-colors duration-ds"
            >
              {showAllRows
                ? `Show first ${ROWS_PER_PAGE}`
                : `Review all ${displayed.length} picks`}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function BigMetric({
  label, value, sub, highlight, negative,
}: { label: string; value: string; sub?: string; highlight?: boolean; negative?: boolean }) {
  // text-white is 1.02:1 on a light card — invisible. The theme token flips.
  const color = highlight ? "text-ds-warn"
    : negative ? "text-ds-loss"
    : "text-ds-fg";
  return (
    <div className="card p-4">
      <div className="text-ds-subtle text-xs uppercase tracking-wider">{label}</div>
      <div className={`text-3xl font-extrabold mt-1 ${color}`}>{value}</div>
      {sub && <div className="text-ds-subtle text-xs mt-1">{sub}</div>}
    </div>
  );
}

function WindowCard({ label, m }: { label: string; m: ReturnType<typeof computeMetrics> }) {
  const hitPct = (m.hit_rate * 100).toFixed(1);
  return (
    <div className="card p-4">
      <div className="text-ds-subtle text-xs uppercase tracking-wider">{label}</div>
      <div className="flex items-baseline gap-3 mt-1">
        <div className="text-2xl font-bold">{hitPct}%</div>
        <div className="text-ds-subtle text-sm">{m.hits}/{m.total}</div>
      </div>
      <div className="text-xs mt-2">
        <span className={m.total_units >= 0 ? "text-ds-accent" : "text-ds-loss"}>
          {m.total_units >= 0 ? "+" : ""}{m.total_units.toFixed(2)}u
        </span>
        <span className="text-ds-subtle"> · ROI {(m.roi_per_bet * 100).toFixed(1)}%</span>
      </div>
    </div>
  );
}

