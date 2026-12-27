"use client";

import { BookOpen, CheckCircle2, Info, Lock, Search, XCircle } from "lucide-react";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Pick, type League } from "@/lib/api";
import { Stat, StatRow, StatCell } from "@/components/ui/Stat";
import { TRACK_RECORD_ROWS,
  computeMetrics, computeSeries, filterByWindow,
  computeMonthlySeries, confidenceBand,
} from "@/lib/trackRecord";
import { isPublicCommitment, type PublicCommitment } from "@/lib/publicCommitment";
import { TrackRecordCharts } from "@/components/TrackRecordCharts";
import { describePick } from "@/lib/pickLabel";
import { Button, Pagination, Select } from "@/components/ui";
import { HitRateChart } from "@/components/charts/MonthlyCharts";
import { CalibrationChart } from "@/components/charts/CalibrationChart";
import { computeCalibration } from "@/lib/calibration";

type DateRangeKey = "all" | "7" | "30" | "90" | "365";
/** Rows per page. 25 fits a laptop screen without scrolling the header away. */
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
    /** Whole-table settled record (see PicksHistoryResponse.all_time). */
    overall?: { graded: number; hits: number; first_graded: string | null } | null;
  } | null;
}

/** Stands in for the record while there is none to show. Never a zero: this
 *  page exists to be checked, and "0 published" is a claim. */
function RecordMissing({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) {
    return (
      <div role="status" className="card p-6 text-body-sm text-ink-secondary">
        Loading the record…
      </div>
    );
  }
  return (
    <div role="alert" className="card space-y-4 p-6">
      <div className="space-y-1">
        <p className="font-semibold text-ink-primary">We couldn&apos;t load the record just now</p>
        <p className="text-body-sm text-ink-secondary">
          The published picks and their results are still stored. Wait a minute, then try again.
        </p>
      </div>
      <Button variant="secondary" onClick={onRetry}>Try again</Button>
    </div>
  );
}

export default function TrackRecordClient({ seed }: { seed?: TrackRecordSeed | null }) {
  // Seeded from the server render. The record, the headline counts and the
  // league filter are all in the HTML, so a phone sees the table immediately
  // instead of ~2s after the shell. The effects below still run and replace
  // this with a live read.
  const [scoredPicks, setScoredPicks] = useState<Pick[]>(seed?.picks ?? []);
  const [commitment, setCommitment] = useState<PublicCommitment | null>(null);
  const [commitmentError, setCommitmentError] = useState(false);
  const [filter, setFilter] = useState<"won" | "lost">("won");
  // The table rendered up to 100 rows, which is a long scroll before anything
  // else on the page is reachable. Show a readable slice and let the reader
  // ask for the rest — the full record is still one tap away, so nothing is
  // hidden, just not forced.
  // Numbered pages rather than a show-all toggle. "Review all 1,946 picks"
  // laid out two thousand rows the reader never looked at, and gave no way to
  // return to a particular stretch of the record — which is the one thing
  // somebody auditing a ledger actually wants.
  const [page, setPage] = useState(1);
  const [leagueFilter, setLeagueFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");

  // Any filter change puts the reader back on page 1. Without this, someone
  // on page 40 who narrows to one league lands on a page that no longer
  // exists and sees an empty table — which reads as "no picks", not "wrong
  // page".
  useEffect(() => { setPage(1); }, [leagueFilter, dateRange, filter]);
  const [allLeagues, setAllLeagues] = useState<League[]>(seed?.leagues ?? []);
  // Grading state as reported by the API. Null latestGraded means nothing has
  // been graded yet, which the empty state has to say out loud.
  const [grading, setGrading] = useState<{
    latestGraded: string | null; pending: number; stored: number;
    unresolvable?: number;
    /** Whole-table settled record (see PicksHistoryResponse.all_time). */
    overall?: { graded: number; hits: number; first_graded: string | null } | null;
  } | null>(seed?.grading ?? null);
  const [recordFailed, setRecordFailed] = useState(false);

  const loadRecord = useCallback(() => {
    setRecordFailed(false);
    // Prefer the real published record; fall back to the backtest only when we
    // haven't graded any live picks yet. Previously this page read the backtest
    // unconditionally, so real results could never appear here no matter how
    // many picks had settled.
    // The hit rate is computed over whatever this returns, so a cap here
    // silently judges the model on a subset. At n=500 the page was rating
    // itself on 500 of 956 settled picks. Ask for the lot.
    api.picksHistory({ n: TRACK_RECORD_ROWS }).then((live) => {
      // A refused or timed-out read is not an empty record. Writing it here
      // replaced the server-rendered record with "0 published, nothing graded
      // yet". Keep whatever is already on screen; with nothing, say so.
      if (live.unavailable) { setRecordFailed(true); return; }
      // Grading state comes from the server, computed over the whole table.
      // Deriving it from the returned rows would silently under-report as soon
      // as `n` truncates, and the banner has to be exact.
      setGrading({
        latestGraded: live.latest_graded_date ?? null,
        pending: live.pending_count ?? 0,
        stored: live.stored_total ?? 0,
        unresolvable: live.unresolvable_count ?? 0,
        overall: live.all_time ?? null,
      });
      // Published picks only. This page is the product's credibility claim,
      // so substituting re-scored history when the live record is thin
      // inflates it with matches that were never published. The banner and
      // empty state already explain a sparse record honestly.
      setScoredPicks(live.picks);
    }).catch(() => setRecordFailed(true));
  }, []);

  useEffect(() => {
    loadRecord();
    // Same-origin and deliberately anonymous. The server fixes the proof at
    // the free-tier slate, so a signed-in Diamond reader sees the same
    // commitment without leaking subscription-only selections.
    fetch("/api/commitment", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("commitment unavailable");
        const payload: unknown = await response.json();
        if (!isPublicCommitment(payload)) throw new Error("invalid commitment");
        setCommitment(payload);
        setCommitmentError(false);
      })
      .catch(() => setCommitmentError(true));
    // Fetch the FULL supported-league list so the dropdown shows every league
    // the model covers, not just the summer in-season ones with scored picks.
    api.leagues().then(setAllLeagues).catch(() => {});
  }, [loadRecord]);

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
  const calibration = useMemo(() => computeCalibration(filteredScoped), [filteredScoped]);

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
    // The server's answer covers the whole table. The returned rows are only
    // the latest 500, so their oldest date said "since 24 October" about a
    // record that goes back much further.
    if (grading?.overall?.first_graded) return String(grading.overall.first_graded).slice(0, 10);
    const dates = scoredPicks
      .filter((p) => p.correct !== null && p.date)
      .map((p) => String(p.date).slice(0, 10))
      .sort();
    return dates.length ? dates[0] : null;
  }, [scoredPicks, grading]);
  const firstGradedLabel = fmtDate(firstGradedDate);
  const overall = grading?.overall && grading.overall.graded > 0 ? grading.overall : null;
  // Rows below the headline (charts, breakdowns, the table) come from the
  // capped /picks/history read. Say so when that is less than the record.
  const sampleIsPartial = overall != null && scoredPicks.length < overall.graded;
  const settledCount = overall ? overall.graded : allTime.total;
  const excludedCount = overall ? Math.max(0, totalGraded - overall.graded) : 0;
  const pendingCount = grading?.pending ?? totalPending;
  // Pending splits two ways: genuinely awaiting a result, and never going to
  // get one. Only the first is a promise we can keep.
  const unresolvableCount = grading?.unresolvable ?? 0;
  const awaitingCount = Math.max(0, pendingCount - unresolvableCount);
  // Everything finished that is neither a win nor a loss: voided picks plus
  // the pending ones that can never be scored. The banner and the Settled
  // card both quote this one number, so Published = settled + awaiting +
  // not counted on every surface of the page. They used to quote different
  // halves of it (118 in the banner, 354 on the card) beside an "awaiting"
  // figure that still included the 118.
  const notCountedCount = excludedCount + unresolvableCount;

  // Compared with true and false, not truthiness: a pick without a result is
  // neither, and must not be listed as lost.
  const byResult = {
    won: filteredScoped.filter((p) => p.correct === true),
    lost: filteredScoped.filter((p) => p.correct === false),
  };
  const displayed = [...byResult[filter]]
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const commitmentTimeStr = commitment?.computed_at
    .replace("T", " ").replace("+00:00", " UTC") ?? "computing…";
  const commitmentDateStr = commitment?.slate_for ?? "—";

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-10">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold"><span className="inline-flex items-center gap-2.5"><Search size={26} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />Track record — nothing hidden</span></h1>
        <p className="text-ds-muted mt-2 max-w-3xl">
          Every settled pick we published before kickoff, with its actual outcome. Wins <b>and</b> losses.
          Numbers refresh as new matches finish. Below you can recompute the current upcoming-slate fingerprint.
        </p>
      </div>

      {/* Grading status banner. Below the title, not above it: on a phone
          it filled the first screen before the reader knew what page this was.

          Users read a record that stops several days short of today as picks
          being hidden. It isn't: predictions are stored the moment they're
          made, but a win or loss can only be written once the results provider
          publishes the final score, and that lags by a few days and varies by
          league. Every figure here is computed server-side from the whole
          picks table — no dates or counts are hardcoded. */}
      {!grading && <RecordMissing failed={recordFailed} onRetry={loadRecord} />}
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
                {notCountedCount > 0 && (
                  <>
                    {notCountedCount.toLocaleString()} {notCountedCount === 1 ? "is" : "are"} void, a
                    push or cannot be scored, so {notCountedCount === 1 ? "it is" : "they are"}{" "}
                    left out of the record rather than counted either way.{" "}
                  </>
                )}
                Results are graded automatically when our football results data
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
      {grading && <>
      <section aria-labelledby="aggregate-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="aggregate-heading" className="text-ds-lg font-semibold text-ds-fg">
            Overall record
          </h2>
          <span className="text-ds-xs text-ds-subtle">
            All published predictions. Not filtered.
          </span>
        </div>

        <StatRow cols={3}>
          <StatCell>
            <Stat label="Published" value={totalPublished} size="lg"
                  hint={awaitingCount > 0 ? `${awaitingCount.toLocaleString()} awaiting result` : "all finished"} />
          </StatCell>
          <StatCell>
            {/* Won or lost only, so it is the same count the win rate divides
                by. Voided and unscorable picks finish without a result and
                are named in the hint rather than folded into the number. */}
            <Stat label="Settled" value={settledCount} size="lg"
                  hint={notCountedCount > 0
                    ? `won or lost · ${notCountedCount.toLocaleString()} void or unscorable, not counted`
                    : "won or lost"} />
          </StatCell>
          <StatCell>
            {/* Whole table when the server can say; otherwise labelled as the
                recent window it is, never passed off as the overall record. */}
            {overall ? (
              <Stat label="Win rate" unit="%" value={(overall.hits / overall.graded) * 100}
                    sample={overall.graded} sampleLabel="of" size="lg" />
            ) : (
              <Stat label={allTime.total > 0 ? `Win rate · latest ${allTime.total.toLocaleString()}` : "Win rate"} unit="%"
                    value={allTime.hit_rate * 100}
                    sample={allTime.total} sampleLabel="of" size="lg" />
            )}
          </StatCell>
        </StatRow>

        <p className="text-ds-xs text-ds-subtle">
          Past performance does not predict future results. Figures are statistical model
          outputs, not advice or a guarantee of any outcome.
        </p>
      </section>

      {sampleIsPartial && overall && (
        <p className="-mt-6 text-ds-xs text-ds-subtle">
          The charts, breakdowns and table below cover the latest{" "}
          {scoredPicks.length.toLocaleString()} of {overall.graded.toLocaleString()} settled picks.
        </p>
      )}

      {/* Filter bar — controls all downstream sections (except since-launch above
          record). Two dropdowns, sticky feel via card style.
          relative z-20: a frosted .card is its own stacking context, so the
          open Competition list could not rise above the stat cards that
          follow it and opened underneath them, unreadable. */}
      <section className="card relative z-20 p-4 flex flex-wrap items-center gap-3">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mr-1">
          Filter
        </div>
        <Select
          label="Competition"
          value={leagueFilter}
          onChange={setLeagueFilter}
          size="md"
          className="min-w-[13rem]"
          options={[
            // "Competitions", not "leagues". This list is every code that can
            // appear in the record, and three of them are the UEFA
            // competitions — with the international codes joining them as soon
            // as those grade. Calling the total "38 leagues" contradicted the
            // homepage, which counts 35, and would have drifted further every
            // time a competition was added.
            { value: "all", label: `All competitions (${leagueOptions.length})` },
            // Leagues with a scored history first; the rest are listed but
            // marked, so a reader choosing one is not surprised by an empty
            // table. The old <optgroup> said the same thing and was invisible
            // on iOS, which draws its own picker.
            ...leagueOptions.filter((l) => l.hasScored)
              .map((l) => ({ value: l.code, label: `${l.flag} ${l.name}` })),
            ...leagueOptions.filter((l) => !l.hasScored)
              .map((l) => ({ value: l.code, label: `${l.flag} ${l.name}`, hint: "no picks yet" })),
          ]}
        />
        <Select
          label="Range"
          value={dateRange}
          onChange={(v) => setDateRange(v as DateRangeKey)}
          size="md"
          className="min-w-[10rem]"
          options={DATE_RANGE_OPTIONS.map((o) => ({ value: o.key, label: o.label }))}
        />
        {(leagueFilter !== "all" || dateRange !== "all") && (
          <button
            type="button"
            onClick={() => { setLeagueFilter("all"); setDateRange("all"); }}
            className="ml-auto min-h-11 px-2 text-caption text-ink-tertiary hover:text-ink-primary underline underline-offset-4"
          >
            Clear filters
          </button>
        )}
      </section>

      {/* Headline metric — scoped to filter selection. "Wins / losses" repeated
          the hit rate's own count, and a current streak picks out a run rather
          than the record. */}
      <section className="grid grid-cols-2 gap-3 md:gap-4" aria-label="Filtered settled record">
        <BigMetric
          label={dateRange !== "all"
            ? `Hit rate (${DATE_RANGE_OPTIONS.find((o) => o.key === dateRange)?.label.toLowerCase()})`
            : leagueFilter !== "all" ? "Hit rate (this competition)" : "Hit rate (all settled)"}
          value={`${(scoped.hit_rate * 100).toFixed(1)}%`}
          sub={`${scoped.hits} won · ${Math.max(0, scoped.total - scoped.hits)} lost`}
          highlight
        />
        <BigMetric
          label="Average fair odds"
          value={scoped.avg_odds ? scoped.avg_odds.toFixed(2) : "—"}
          sub="model price, not a bookmaker quote"
        />
      </section>

      {/* Glossary — helps new users interpret the numbers above without
          leaving the page. Collapsed by default; opens with a click. */}
      <details className="card p-5 group">
        <summary className="cursor-pointer flex items-center gap-2 font-semibold text-ink-primary marker:content-none">
          <span className="text-lg"><BookOpen size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>How should I read this record?</span>
          <span className="ml-auto text-ink-tertiary group-open:rotate-180 transition-transform">▾</span>
        </summary>
        <div className="mt-4 pt-4 border-t border-outline-subtle grid md:grid-cols-2 gap-5 text-body-sm">
          <div>
            <div className="font-semibold text-ink-primary mb-1">Hit rate</div>
            <div className="text-ink-secondary leading-relaxed">
              What % of our published picks won. A hit rate of 65% means 65 out
              of every 100 picks turned out to be correct. Sanity check: for a
              typical 1X2 pick a coin-flip baseline is ~33% (three outcomes).
            </div>
          </div>
          <div>
            <div className="font-semibold text-ink-primary mb-1">Fair odds</div>
            <div className="text-ink-secondary leading-relaxed">
              Fair odds are 1 ÷ the model probability. They describe the model&apos;s
              price, not a quote a bookmaker offered. We do not publish ROI or profit
              from them because historical bookmaker-price coverage is incomplete.
            </div>
          </div>
        </div>
      </details>

      {/* Historical performance charts */}
      <section>
        <h2 className="text-xl font-semibold mb-3">Historical performance</h2>
        <TrackRecordCharts points={series} />
      </section>

      {/* Stated chance against what happened. The plainest proof of what a
          percentage on this site means, and whether ours hold up. Follows
          the filters above like every figure below the headline. */}
      <section aria-labelledby="calibration-heading">
        <h2 id="calibration-heading" className="text-xl font-semibold mb-1">Did our percentages hold up?</h2>
        <p className="text-caption text-ink-tertiary mb-4 leading-relaxed">
          Settled picks grouped by the chance the model gave them. If the percentages are honest,
          picks rated 70–80% should win about 70–80% of the time. Won or lost picks only; void and
          pending picks are left out.
          {sampleIsPartial && <> Computed from the {scoredPicks.length.toLocaleString()} most recent settled picks.</>}
        </p>
        <div className="card p-5"><CalibrationChart bands={calibration} /></div>
      </section>

      {/* Monthly hit rate from the published settled ledger. */}
      <section>
        <h2 className="text-xl font-semibold mb-1">Monthly performance</h2>
        <p className="text-caption text-ink-tertiary mb-4">
          Hit rate per calendar month, from graded picks only.
          {firstGradedLabel && <> The live record starts {firstGradedLabel}, so months before
            that are absent rather than empty.</>}{" "}
          A rolling 12 months is shown; use the range filter above for older periods.
        </p>
        <div className="card p-5"><HitRateChart data={monthly} /></div>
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

      </>}

      {/* Commitment hash */}
      <section>
        <h2 className="text-xl font-semibold mb-1"><Lock size={16} strokeWidth={2} aria-hidden="true" /> Upcoming picks — published before kickoff</h2>
        <p className="text-ds-muted text-sm mb-4 max-w-3xl">
          Picks are written to the record before the matches kick off, and this site serves
          that stored slate rather than re-ranking on each visit. So a pick you see here is
          the same pick that gets graded afterwards — win or lose, it stays on the record.
        </p>
        <p className="text-ds-muted text-sm mb-4 max-w-3xl">
          The SHA-256 fingerprint below lets anyone check that this page shows the same free picks the
          site is serving now. It cannot prove they are unchanged since yesterday, because we do
          not store past fingerprints yet.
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
              {commitment?.commitment
                || (commitmentError ? "temporarily unavailable" : "computing…")}
            </div>
            <div className="text-ds-subtle text-xs mt-2">
              {commitment
                ? `Covers ${commitment.pick_count} public picks. Recompute it with the commands below — it should match exactly.`
                : commitmentError
                  ? "The public proof could not be loaded. No substitute or cached hash is shown."
                  : "Loading the public proof…"}
            </div>
          </div>
          <details className="text-ds-muted text-xs">
            <summary className="flex min-h-11 cursor-pointer items-center hover:text-ds-fg">
              How to verify
            </summary>
            <p className="max-w-3xl leading-relaxed">
              It covers the three-pick anonymous slate exactly as BankerAI is serving it
              now, and never includes subscriber-only selections. Recompute it through
              BankerAI&apos;s public domain to confirm this page is not showing something different
              from the public model output. Retaining a daily hash is the next step, and until it
              ships we will not claim it.
            </p>
            <pre className="mt-3 p-3 bg-bg-dark rounded overflow-auto text-[11px] leading-relaxed max-md:whitespace-pre-wrap max-md:break-all">
{`# 1. Grab the same slate this page hashed, straight from the model
curl "https://bankerai.ng/api/commitment" \\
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
      {grading && <section>
        <div className="flex flex-wrap items-center justify-between mb-3 gap-3">
          <h2 className="text-xl font-semibold">Every pick in the current filter</h2>
          {/* Both totals stay in view, so opening on the wins never hides
              how many losses there are. */}
          <div role="group" aria-label="Filter results" className="flex w-full bg-surface-raised border border-outline-subtle rounded-lg overflow-hidden text-body-sm sm:w-auto">
            {(["won", "lost"] as const).map((f) => (
              <button key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`min-h-11 flex-1 px-5 tabular-nums sm:flex-none ${
                  filter === f
                    ? "bg-ds-accent text-ds-accent-fg font-semibold"
                    : "text-ink-secondary hover:text-ink-primary"
                }`}>
                {f === "won" ? "Won" : "Lost"} ({byResult[f].length.toLocaleString("en-GB")})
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
            {awaitingCount > 0 && <> {awaitingCount} newer pick{awaitingCount === 1 ? "" : "s"} {awaitingCount === 1 ? "is" : "are"} still awaiting results.</>}
            {" "}Outcomes come from our results data feed, which publishes a
            few days after kickoff — nothing is held back, and nothing is graded
            by hand.
          </p>
        )}

        {/* Phones get one card per pick instead of the table. The table is
            669px wide, so on a phone it sat in a sideways-scrolling box over
            2,000px tall: most of the screen, and any slightly diagonal swipe
            on it moved the table sideways instead of scrolling the page
            (owner, 23 Nov 2026: "a bug while scrolling on mobile"). */}
        <ul className="card divide-y divide-outline-subtle md:hidden" aria-label="Every pick in the current filter">
          {displayed
            .slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE)
            .map((p, i) => {
              const band = confidenceBand(p.pick_prob);
              const d = describePick(p.selection || "", p.home, p.away);
              return (
                <li key={`m-${p.date}-${p.home}-${i}`} className="flex items-start gap-3 p-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-caption text-ink-tertiary tabular-nums">
                      {p.date ? new Date(p.date).toISOString().slice(0, 10) : "—"}
                      {p.actual_score && (
                        <span className="font-mono"> · FT {p.actual_score.home}–{p.actual_score.away}</span>
                      )}
                    </div>
                    <div className="text-body-sm text-ink-primary">{p.flag} {p.home} vs {p.away}</div>
                    <div className="text-body-sm">
                      <span className="font-semibold text-ink-primary">{d.selection}</span>
                      {d.market && <span className="text-caption text-ink-tertiary"> · {d.market}</span>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-caption font-semibold border ${band.fg} ${band.bg} ${band.border}`}>
                        <span className="tabular-nums">{Math.round(p.pick_prob * 100)}%</span>
                        <span className="opacity-75">·</span>
                        <span>{band.label}</span>
                      </span>
                      <span className="text-caption tabular-nums text-ink-secondary">
                        Fair odds {p.fair_odds}{p.book_odds == null && <span className="ml-0.5 text-ds-subtle" aria-label="model estimate, not a bookmaker price">*</span>}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 pt-0.5">
                    {p.correct === true ? (
                      <span className="inline-flex items-center gap-1 text-caption font-semibold text-ds-win">
                        <CheckCircle2 size={18} strokeWidth={2.5} aria-hidden="true" />Won
                      </span>
                    ) : p.correct === false ? (
                      <span className="inline-flex items-center gap-1 text-caption font-semibold text-ds-loss">
                        <XCircle size={18} strokeWidth={2.5} aria-hidden="true" />Lost
                      </span>
                    ) : (
                      <span className="text-caption text-ds-subtle">Not graded</span>
                    )}
                  </div>
                </li>
              );
            })}
          {displayed.length === 0 && (
            <li className="p-6 text-center text-ink-tertiary">
              {totalGraded === 0
                ? <>
                    No predictions have been graded yet. Results will appear
                    automatically as match data becomes available.
                    {pendingCount > 0 && <> {pendingCount} {pendingCount === 1 ? "prediction is" : "predictions are"} already stored and waiting.</>}
                  </>
                : leagueFilter !== "all" && !leagueOptions.find((l) => l.code === leagueFilter)?.hasScored
                  ? <>No graded picks yet for this league — its results haven&apos;t been published yet. Nothing has been removed.</>
                  : <>No {filter} picks for the competition and dates chosen above.</>}
            </li>
          )}
        </ul>

        <div
          className="card overflow-x-auto max-md:hidden"
          // A horizontally scrolling region must be reachable by keyboard, or
          // its off-screen columns are unreachable without a mouse.
          tabIndex={0}
          role="region"
          aria-label="Every pick in the current filter"
        >
          <table className="w-full text-sm">
            <thead className="bg-surface-hover border-b border-outline-subtle">
              <tr className="text-left text-ink-tertiary text-caption uppercase tracking-widest">
                <th scope="col" className="p-3">Date</th>
                <th scope="col" className="p-3">Match</th>
                <th scope="col" className="p-3">Pick</th>
                <th scope="col" className="p-3">Estimated chance</th>
                {/* "Odds" implied a bookmaker price. For leagues whose feed
                    carries no market — Poland, Switzerland, Romania and the
                    other single-file sources — this column is the model's OWN
                    fair price, 1 / its probability. A reader would reasonably
                    assume they could get 2.35 on a pick showing 2.35; a real
                    bookmaker price carries margin and is always shorter. */}
                <th scope="col" className="p-3 text-right">Fair odds</th>
                <th scope="col" className="p-3">Actual</th>
                <th scope="col" className="p-3 text-center">Result</th>
              </tr>
            </thead>
            <tbody>
              {displayed
                .slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE)
                .map((p, i) => {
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
                        automatically as match data becomes available.
                        {pendingCount > 0 && <> {pendingCount} {pendingCount === 1 ? "prediction is" : "predictions are"} already stored and waiting.</>}
                      </>
                    : leagueFilter !== "all" && !leagueOptions.find((l) => l.code === leagueFilter)?.hasScored
                      ? <>No graded picks yet for this league — its results haven&apos;t been published yet. Nothing has been removed.</>
                      : <>No {filter} picks for the competition and dates chosen above.</>}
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
          compare against. ROI and profit are therefore not published here.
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
              <span>Win/loss grading happens <b className="text-ink-primary">only after</b> match results become available from our data provider.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ds-accent">&bull;</span>
              <span>Different competitions publish at different times, so some settle days before others.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ds-accent">&bull;</span>
              <span>A missing recent result means the score isn&apos;t published yet — <b className="text-ink-primary">not</b> that a prediction was deleted or hidden. Losses are counted the same way wins are.</span>
            </li>
          </ul>
        </div>

        <Pagination
          className="mt-4"
          page={page}
          totalPages={Math.max(1, Math.ceil(displayed.length / ROWS_PER_PAGE))}
          onChange={setPage}
          totalItems={displayed.length}
          pageSize={ROWS_PER_PAGE}
          itemNoun="picks in this filter"
        />
      </section>}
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
      <div className="text-xs text-ds-subtle mt-2">
        {m.hits} wins · {Math.max(0, m.total - m.hits)} losses
      </div>
    </div>
  );
}
