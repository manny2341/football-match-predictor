import Link from "next/link";
import { ArrowRight, Info } from "lucide-react";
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
 * Redesigned 27 Dec 2026: one panel instead of boxes inside a box, and each
 * figure said once. The win rate leads, a hundred seats show it as "so many
 * in every 100" (won filled, lost outlined, so it does not rest on colour),
 * and the latest matches read like a results page with the score in the
 * middle. Colours are the design-system tokens, so both themes keep working.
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
  // Whole picks in every 100, for the seats. Only 100% may fill every seat.
  const wonSeats = lost > 0 ? Math.min(99, Math.round(wonPct)) : 100;
  const settled = latestPerMatch(recent ?? []);
  const since = formatDay(all.first_graded);
  const latest = formatDay(history?.latest_graded_date ?? null);
  // Rows that can never be graded are not "pending": counting them showed 426
  // here and 236 on the Track Record page for the same ledger.
  const pending = Math.max(0, (history?.pending_count ?? 0) - (history?.unresolvable_count ?? 0));
  const n = (v: number) => v.toLocaleString("en-NG");

  return (
    <section aria-label="Live record" className="home-feature-panel rounded-ds-xl border p-5 sm:p-8">
      <h2 className="font-display text-[26px] font-bold leading-tight tracking-[-0.01em] text-ds-fg sm:text-[30px]">
        Every pick. Every result.
      </h2>
      <p className="mt-1.5 max-w-3xl text-ds-sm leading-relaxed text-ds-muted">
        Every published pick is recorded before kickoff and graded after the final result
        {since ? `, since ${since}` : ""}.
      </p>

      <div className={`mt-6 grid gap-8 sm:mt-8 ${settled.length ? "lg:grid-cols-[5fr_6fr] lg:gap-12" : ""}`}>
        <div className={settled.length ? "min-w-0" : "grid min-w-0 gap-5 md:grid-cols-2 md:items-end md:gap-12"}>
          <dl className="grid grid-cols-[auto_auto] justify-between gap-x-6 gap-y-4">
            <div className="col-span-2 flex flex-wrap items-end gap-x-4 gap-y-1">
              <dt className="order-2 pb-1 text-ds-sm leading-snug text-ds-muted">Win rate</dt>
              <dd data-figure="rate" className="order-1 font-display text-[60px] font-bold leading-[0.9] tracking-[-0.03em] tabular-nums text-ds-fg sm:text-[76px]">
                {wonPct.toFixed(1)}%
              </dd>
            </div>
            <Figure id="won" label="Won" value={n(all.hits)} mark="bg-ds-win" />
            <Figure id="lost" label="Lost" value={n(lost)} mark="border-[1.5px] border-ds-loss" />
            <Figure id="graded" label="Graded in total" value={n(all.graded)} />
            {pending > 0 && <Figure id="pending" label="Awaiting a result" value={n(pending)} />}
          </dl>
          <Seats won={wonSeats} className={settled.length ? "mt-6" : ""} />
        </div>

        {settled.length > 0 && <LatestResults picks={settled} />}
      </div>

      <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <Link
          href="/track-record"
          className="flex min-h-[48px] items-center justify-center gap-2 rounded-ds-md bg-ds-accent px-6 text-ds-sm font-semibold text-ds-accent-fg transition-[filter] hover:brightness-[1.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
        >
          Explore all results <ArrowRight size={16} aria-hidden="true" />
        </Link>
        {latest && <p className="text-center text-ds-xs text-ds-muted sm:text-right">Last graded {latest}</p>}
      </div>

      <div className="mt-5 border-t border-ds-border pt-3">
        <details className="text-ds-xs text-ds-muted">
          <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold text-ds-fg">
            <Info size={14} aria-hidden="true" /> How the win rate is counted
          </summary>
          <p className="mb-3 mt-1 max-w-2xl leading-relaxed">
            Picks won divided by picks graded. A pick still waiting for its result is not counted,
            and a postponed or abandoned match is void: neither a win nor a loss. Past results do not
            guarantee future ones.
          </p>
        </details>
        <p className="text-ds-xs leading-relaxed text-ds-muted">
          Football is uncertain. Every prediction can lose. 18+. BankerAI provides information only
          and does not accept bets.
        </p>
      </div>
    </section>
  );
}

/** One count. The mark is the same shape as its seats, so it is their key. */
function Figure({ id, label, value, mark }: { id: string; label: string; value: string; mark?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-ds-xs text-ds-muted">
        {mark && <span className={`h-2.5 w-2.5 rounded-[3px] ${mark}`} aria-hidden="true" />}
        {label}
      </dt>
      <dd data-figure={id} className="mt-0.5 text-ds-lg font-semibold tabular-nums text-ds-fg">{value}</dd>
    </div>
  );
}

/** The win rate as a stand of 100 seats: won filled, lost outlined. */
function Seats({ won, className = "" }: { won: number; className?: string }) {
  return (
    <figure className={className}>
      <div aria-hidden="true" className="grid grid-cols-[repeat(20,minmax(0,1fr))] gap-1">
        {Array.from({ length: 100 }, (_, i) => (
          <span
            key={i}
            className={`aspect-square rounded-[3px] ${i < won ? "bg-ds-win" : "border-[1.5px] border-ds-loss"}`}
          />
        ))}
      </div>
      <figcaption className="mt-2.5 text-ds-xs text-ds-muted">
        In every 100 graded picks, about {won} won and {100 - won} lost.
      </figcaption>
    </figure>
  );
}

function formatDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(String(iso).slice(0, 10) + "T12:00:00Z");
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** The newest graded pick from each of the four most recent matches. One per
 *  match because three markets on one fixture (three Leganés v Burgos rows,
 *  on 14 Nov) tell the reader about one game, not the record. Newest first
 *  and never filtered by result: a loss stays exactly where it fell. */
function latestPerMatch(picks: Pick[]): Pick[] {
  const seen = new Set<string>();
  return picks.filter((p) => {
    if (p.correct === null || p.correct === undefined) return false;
    const key = `${String(p.date ?? "").slice(0, 10)}|${p.home}|${p.away}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 4);
}

/** "Yes (GG)" needs its market beside it to mean anything; this row has no
 *  market column, so those two picks are named in full. */
function pickName(p: Pick): string {
  const { selection } = displayPickTerms(p);
  if (selection === "Yes (GG)") return "Both teams to score (GG)";
  if (selection === "No (NG)") return "Both teams not to score (NG)";
  return selection;
}

/** Laid out like a results page: home, score, away, then our pick and how it
 *  did. Team names wrap rather than being cut off. The fourth match is for
 *  the two-column layout only, where it fills the height beside the seats. */
function LatestResults({ picks }: { picks: Pick[] }) {
  return (
    <div className="min-w-0">
      <h3 className="text-ds-base font-semibold text-ds-fg">Latest results</h3>
      <ul className="mt-2 divide-y divide-ds-border border-y border-ds-border">
        {picks.map((p, i) => (
          <li key={`${p.date}-${p.home}-${p.away}-${i}`} className={`py-3.5 ${i === 3 ? "max-lg:hidden" : ""}`}>
            <div data-match className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-ds-sm font-semibold leading-snug text-ds-fg">
              <span className="min-w-0 break-words text-right">{p.home}</span>
              <span className="min-w-[52px] rounded-ds-sm bg-ds-raised px-2 py-1 text-center font-display font-bold tabular-nums">
                {p.actual_score ? `${p.actual_score.home}–${p.actual_score.away}` : "v"}
              </span>
              <span className="min-w-0 break-words">{p.away}</span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 text-ds-xs">
              <span className="min-w-0 text-ds-muted">
                Our pick: <span className="font-medium text-ds-fg">{pickName(p)}</span>
                {p.league_name && <span className="block sm:inline sm:before:content-[',_']">{p.league_name}</span>}
              </span>
              <span className={`inline-flex shrink-0 items-center gap-1.5 font-semibold ${p.correct ? "text-ds-win" : "text-ds-loss"}`}>
                <span
                  className={`h-2.5 w-2.5 rounded-[3px] ${p.correct ? "bg-ds-win" : "border-[1.5px] border-ds-loss"}`}
                  aria-hidden="true"
                />
                {p.correct ? "Won" : "Lost"}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
