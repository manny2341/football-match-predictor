"use client";

import { useId } from "react";
import type { MonthlyPoint } from "@/lib/trackRecord";

/**
 * Monthly performance — two independent charts plus per-month detail cards.
 *
 * Replaces a single chart that drew a hit-rate percentage bar beside a
 * profit-in-units bar, each normalised to its own maximum. Two bars of equal
 * height meant "79%" and "-3.1u", which is not a comparison a reader can make
 * and not one the chart should invite. Percentages and units do not share an
 * axis here; they do not share a chart.
 *
 * Everything is derived in lib/trackRecord.ts — these components take a
 * MonthlyPoint[] and render it. No fetching, no arithmetic beyond scaling to
 * pixels, so the numbers on screen are the numbers the record computed.
 */

const CHART_H = 180;          // plot area, px
const TARGET_HIT_RATE = 0.60; // reference line — the band the product treats as strong

/* Density thresholds. All four are functions of how many months exist, so the
 * charts stay readable as the record grows without the reader configuring
 * anything. The page already has league and date-range filters; a second,
 * chart-specific range control would just be two ranges that can disagree. */
const MAX_MONTHS   = 12;  // rolling year — the natural comparison, and it never grows past 12 bars
const LABEL_LIMIT  = 6;   // above this, the axis + tooltip carry the value instead of a label per bar
const TABLE_LIMIT  = 4;   // above this, cards become a table: 12 cards is a wall, 12 rows scans

/** Most recent MAX_MONTHS, oldest first. Older months stay reachable through
 *  the page's date filter and the pick table — they are not deleted, just not
 *  drawn. */
function windowed(data: MonthlyPoint[]): MonthlyPoint[] {
  return data.length <= MAX_MONTHS ? data : data.slice(-MAX_MONTHS);
}

/* ---------- shared primitives ------------------------------------------- */

function EmptyChart({ label }: { label: string }) {
  return (
    <div
      className="flex h-[180px] items-center justify-center rounded-ds-md border border-dashed border-ds-border px-4 text-center"
      role="status"
    >
      <p className="text-ds-sm text-ds-muted">
        No graded picks yet — {label} appears once results are in.
      </p>
    </div>
  );
}

/** Accessible description read instead of the visual bars. */
function ChartTable({ caption, rows }: { caption: string; rows: string[] }) {
  return (
    <p className="sr-only">
      {caption}: {rows.join(". ")}.
    </p>
  );
}

function monthShort(month: string, dense = false) {
  const [y, m] = month.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  // At twelve bars "Jul" no longer fits; the single initial still reads as a
  // month sequence and the year sits underneath.
  const name = dense
    ? d.toLocaleDateString("en-GB", { month: "narrow" })
    : d.toLocaleDateString("en-GB", { month: "short" });
  return { name, year: y.slice(2) };
}

/** Show the year on the first bar and whenever it changes, not on every one.
 *  With a record that starts in July 2026, repeating '26 under both bars adds
 *  no information and reads as though the two labels mean different things. */
function showYearAt(data: MonthlyPoint[], i: number): boolean {
  if (i === 0) return true;
  return data[i].month.slice(0, 4) !== data[i - 1].month.slice(0, 4);
}

/** Full detail for a month, shown natively on hover and focus. */
function tooltipFor(d: MonthlyPoint) {
  return [
    d.label,
    `${d.total} picks · ${d.hits}W / ${d.losses}L`,
    `Hit rate ${(d.hit_rate * 100).toFixed(1)}%`,
    `P&L ${d.profit_units >= 0 ? "+" : ""}${d.profit_units.toFixed(2)}u`,
    `ROI ${d.roi >= 0 ? "+" : ""}${(d.roi * 100).toFixed(1)}%`,
    `Avg odds ${d.avg_odds.toFixed(2)}`,
  ].join("\n");
}

/* ---------- hit rate ----------------------------------------------------- */

export function HitRateChart({ data: raw }: { data: MonthlyPoint[] }) {
  const labelId = useId();
  const data = windowed(raw);
  const showValues = data.length <= LABEL_LIMIT;
  if (data.length === 0) return <EmptyChart label="hit rate" />;

  return (
    <figure className="m-0">
      <figcaption id={labelId} className="mb-3 flex items-baseline justify-between gap-3">
        <span className="text-ds-sm font-semibold text-ds-fg">Hit rate by month</span>
        <span className="text-ds-xs text-ds-subtle">
          Dashed line = {Math.round(TARGET_HIT_RATE * 100)}% target
        </span>
      </figcaption>

      <div className="relative" style={{ paddingLeft: 34 }}>
        {/* Y axis — fixed 0-100%, so bar heights are comparable across months */}
        <div
          className="pointer-events-none absolute left-0 top-0 flex flex-col justify-between text-ds-xs tabular-nums text-ds-subtle"
          style={{ height: CHART_H }}
          aria-hidden="true"
        >
          {[100, 75, 50, 25, 0].map((v) => <span key={v}>{v}%</span>)}
        </div>

        <div className="relative" style={{ height: CHART_H }}>
          {[0, 25, 50, 75, 100].map((v) => (
            <div
              key={v}
              className="absolute inset-x-0 border-t border-ds-border/50"
              style={{ bottom: `${v}%` }}
              aria-hidden="true"
            />
          ))}
          {/* Reference line last so it sits above the gridlines */}
          <div
            className="absolute inset-x-0 border-t-2 border-dashed border-ds-accent/50"
            style={{ bottom: `${TARGET_HIT_RATE * 100}%` }}
            aria-hidden="true"
          />

          <div className="absolute inset-0 flex items-stretch gap-3 sm:gap-5">
            {data.map((d) => (
              <div key={d.month} className="relative flex-1" title={tooltipFor(d)} tabIndex={0}>
                <div
                  className="absolute inset-x-0 bottom-0 rounded-t-ds-sm bg-ds-win transition-[height] duration-ds-slow ease-ds motion-reduce:transition-none"
                  style={{ height: `${Math.max(d.hit_rate * 100, 1)}%` }}
                />
                {showValues && (
                  <div
                    className="absolute inset-x-0 text-center text-ds-xs font-bold tabular-nums text-ds-fg"
                    style={{ bottom: `calc(${Math.max(d.hit_rate * 100, 1)}% + 4px)` }}
                  >
                    {(d.hit_rate * 100).toFixed(1)}%
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-2 flex gap-3 sm:gap-5">
          {data.map((d, i) => {
            const { name, year } = monthShort(d.month, data.length > LABEL_LIMIT);
            return (
              <div key={d.month} className="flex-1 text-center">
                <div className="text-ds-xs font-medium text-ds-fg">{name}</div>
                <div className="text-ds-xs text-ds-subtle tabular-nums">
                  {showYearAt(data, i) ? `\u2019${year}` : "\u00a0"}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ChartTable
        caption="Hit rate by month"
        rows={data.map((d) => `${d.label}: ${(d.hit_rate * 100).toFixed(1)} percent from ${d.total} picks`)}
      />
    </figure>
  );
}

/* ---------- profit / loss ------------------------------------------------ */

export function ProfitLossChart({ data: raw }: { data: MonthlyPoint[] }) {
  const labelId = useId();
  const data = windowed(raw);
  const showValues = data.length <= LABEL_LIMIT;
  if (data.length === 0) return <EmptyChart label="profit and loss" />;

  // Symmetric scale around zero so a +2u month and a -2u month are drawn the
  // same size in opposite directions. Minimum of 1u stops a flat month
  // rendering as a full-height bar.
  const maxAbs = Math.max(1, ...data.map((d) => Math.abs(d.profit_units)));

  return (
    <figure className="m-0">
      <figcaption id={labelId} className="mb-3 flex items-baseline justify-between gap-3">
        <span className="text-ds-sm font-semibold text-ds-fg">Profit / loss by month</span>
        <span className="text-ds-xs text-ds-subtle">Units, 1u flat stake</span>
      </figcaption>

      <div className="relative" style={{ paddingLeft: 34 }}>
        <div
          className="pointer-events-none absolute left-0 top-0 flex flex-col justify-between text-ds-xs tabular-nums text-ds-subtle"
          style={{ height: CHART_H }}
          aria-hidden="true"
        >
          <span>+{maxAbs.toFixed(1)}</span>
          <span>0</span>
          <span>−{maxAbs.toFixed(1)}</span>
        </div>

        <div className="relative" style={{ height: CHART_H }}>
          {/* Zero baseline, visible and solid — the reference every bar reads against */}
          <div
            className="absolute inset-x-0 border-t-2 border-ds-border-strong"
            style={{ top: "50%" }}
            aria-hidden="true"
          />

          <div className="absolute inset-0 flex items-stretch gap-3 sm:gap-5">
            {data.map((d) => {
              const pos = d.profit_units >= 0;
              const pct = (Math.abs(d.profit_units) / maxAbs) * 50; // half-height each way
              return (
                <div key={d.month} className="relative flex-1" title={tooltipFor(d)} tabIndex={0}>
                  <div
                    className={`absolute inset-x-0 transition-[height] duration-ds-slow ease-ds motion-reduce:transition-none ${
                      pos ? "rounded-t-ds-sm bg-ds-win" : "rounded-b-ds-sm bg-ds-loss"
                    }`}
                    style={pos
                      ? { bottom: "50%", height: `${Math.max(pct, 0.5)}%` }
                      : { top: "50%", height: `${Math.max(pct, 0.5)}%` }}
                  />
                  {showValues && <div
                    className={`absolute inset-x-0 text-center text-ds-xs font-bold tabular-nums ${
                      pos ? "text-ds-win" : "text-ds-loss"
                    }`}
                    // Sits on the empty side of the zero line, not past the
                    // end of the bar: a full-height bar pushed its label out of
                    // the plot and onto the month label underneath. This half
                    // is always free, so the label can never collide and always
                    // reads against the card background.
                    style={pos ? { top: "calc(50% + 6px)" } : { bottom: "calc(50% + 6px)" }}
                  >
                    {pos ? "+" : "−"}{Math.abs(d.profit_units).toFixed(2)}u
                  </div>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-2 flex gap-3 sm:gap-5">
          {data.map((d, i) => {
            const { name, year } = monthShort(d.month, data.length > LABEL_LIMIT);
            return (
              <div key={d.month} className="flex-1 text-center">
                <div className="text-ds-xs font-medium text-ds-fg">{name}</div>
                <div className="text-ds-xs text-ds-subtle tabular-nums">
                  {showYearAt(data, i) ? `\u2019${year}` : "\u00a0"}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ChartTable
        caption="Profit and loss by month, in units"
        rows={data.map((d) => `${d.label}: ${d.profit_units >= 0 ? "plus" : "minus"} ${Math.abs(d.profit_units).toFixed(2)} units`)}
      />
    </figure>
  );
}

/* ---------- per-month detail -------------------------------------------- */

function Metric({ label, value, tone }: {
  label: string; value: string; tone?: "win" | "loss";
}) {
  const colour = tone === "win" ? "text-ds-win" : tone === "loss" ? "text-ds-loss" : "text-ds-fg";
  return (
    <div>
      <dt className="text-ds-xs text-ds-subtle">{label}</dt>
      <dd className={`text-ds-sm font-semibold tabular-nums ${colour}`}>{value}</dd>
    </div>
  );
}

export function MonthlySummaryCards({ data }: { data: MonthlyPoint[] }) {
  if (data.length === 0) return null;
  const rows = [...data].reverse();   // newest first

  // Cards read better at two or three months; at twelve they are a wall of
  // scrolling. A table scans vertically and aligns the numbers so months can
  // actually be compared, which is the whole point of the section.
  if (rows.length > TABLE_LIMIT) {
    return (
      <div className="overflow-x-auto rounded-ds-md border border-ds-border" tabIndex={0} role="region" aria-label="Monthly breakdown">
        <table className="w-full text-ds-sm">
          <thead className="bg-ds-hover text-ds-subtle">
            <tr>
              <th scope="col" className="p-2.5 text-left font-medium">Month</th>
              <th scope="col" className="p-2.5 text-right font-medium">Hit rate</th>
              <th scope="col" className="p-2.5 text-right font-medium">P&amp;L</th>
              <th scope="col" className="p-2.5 text-right font-medium">ROI</th>
              <th scope="col" className="p-2.5 text-right font-medium">Picks</th>
              <th scope="col" className="p-2.5 text-right font-medium">W</th>
              <th scope="col" className="p-2.5 text-right font-medium">L</th>
              <th scope="col" className="p-2.5 text-right font-medium">Avg odds</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const tone = d.profit_units >= 0 ? "text-ds-win" : "text-ds-loss";
              return (
                <tr key={d.month} className="border-t border-ds-border">
                  <td className="p-2.5 font-medium text-ds-fg whitespace-nowrap">{d.label}</td>
                  <td className="p-2.5 text-right tabular-nums text-ds-fg">{(d.hit_rate * 100).toFixed(1)}%</td>
                  <td className={`p-2.5 text-right tabular-nums font-semibold ${tone}`}>
                    {d.profit_units >= 0 ? "+" : "−"}{Math.abs(d.profit_units).toFixed(2)}u
                  </td>
                  <td className={`p-2.5 text-right tabular-nums ${tone}`}>
                    {d.roi >= 0 ? "+" : "−"}{Math.abs(d.roi * 100).toFixed(1)}%
                  </td>
                  <td className="p-2.5 text-right tabular-nums text-ds-fg">{d.total}</td>
                  <td className="p-2.5 text-right tabular-nums text-ds-win">{d.hits}</td>
                  <td className="p-2.5 text-right tabular-nums text-ds-loss">{d.losses}</td>
                  <td className="p-2.5 text-right tabular-nums text-ds-muted">{d.avg_odds.toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((d) => {
        const profitTone = d.profit_units >= 0 ? "win" : "loss";
        return (
          <div key={d.month} className="rounded-ds-md border border-ds-border bg-ds-raised p-4">
            <h4 className="text-ds-sm font-semibold text-ds-fg">{d.label}</h4>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
              <Metric label="Hit rate" value={`${(d.hit_rate * 100).toFixed(1)}%`} />
              <Metric
                label="Profit / loss"
                value={`${d.profit_units >= 0 ? "+" : "−"}${Math.abs(d.profit_units).toFixed(2)}u`}
                tone={profitTone}
              />
              <Metric
                label="ROI"
                value={`${d.roi >= 0 ? "+" : "−"}${Math.abs(d.roi * 100).toFixed(1)}%`}
                tone={profitTone}
              />
              <Metric label="Graded picks" value={String(d.total)} />
              <Metric label="Wins" value={String(d.hits)} tone="win" />
              <Metric label="Losses" value={String(d.losses)} tone="loss" />
              <Metric label="Avg odds" value={d.avg_odds.toFixed(2)} />
            </dl>
          </div>
        );
      })}
    </div>
  );
}
