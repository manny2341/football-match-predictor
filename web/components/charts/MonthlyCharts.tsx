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

function monthShort(month: string) {
  const [y, m] = month.split("-");
  const name = new Date(Number(y), Number(m) - 1, 1)
    .toLocaleDateString("en-GB", { month: "short" });
  return { name, year: y.slice(2) };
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

export function HitRateChart({ data }: { data: MonthlyPoint[] }) {
  const labelId = useId();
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
                  className="absolute inset-x-0 bottom-0 rounded-t-ds-sm bg-ds-win transition-[height] duration-500 ease-ds motion-reduce:transition-none"
                  style={{ height: `${Math.max(d.hit_rate * 100, 1)}%` }}
                />
                <div
                  className="absolute inset-x-0 text-center text-ds-xs font-bold tabular-nums text-ds-fg"
                  style={{ bottom: `calc(${Math.max(d.hit_rate * 100, 1)}% + 4px)` }}
                >
                  {(d.hit_rate * 100).toFixed(1)}%
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-2 flex gap-3 sm:gap-5">
          {data.map((d) => {
            const { name, year } = monthShort(d.month);
            return (
              <div key={d.month} className="flex-1 text-center">
                <div className="text-ds-xs font-medium text-ds-fg">{name}</div>
                <div className="text-ds-xs text-ds-subtle tabular-nums">&apos;{year}</div>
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

export function ProfitLossChart({ data }: { data: MonthlyPoint[] }) {
  const labelId = useId();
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
                    className={`absolute inset-x-0 transition-[height] duration-500 ease-ds motion-reduce:transition-none ${
                      pos ? "rounded-t-ds-sm bg-ds-win" : "rounded-b-ds-sm bg-ds-loss"
                    }`}
                    style={pos
                      ? { bottom: "50%", height: `${Math.max(pct, 0.5)}%` }
                      : { top: "50%", height: `${Math.max(pct, 0.5)}%` }}
                  />
                  <div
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
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-2 flex gap-3 sm:gap-5">
          {data.map((d) => {
            const { name, year } = monthShort(d.month);
            return (
              <div key={d.month} className="flex-1 text-center">
                <div className="text-ds-xs font-medium text-ds-fg">{name}</div>
                <div className="text-ds-xs text-ds-subtle tabular-nums">&apos;{year}</div>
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
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[...data].reverse().map((d) => {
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
