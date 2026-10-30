"use client";

import type { ReactNode } from "react";

/**
 * Stat — a single figure, presented so it can be trusted.
 *
 * Two rules are enforced here rather than left to each caller, because both
 * were violated across the current UI:
 *
 *  1. A PERCENTAGE CANNOT RENDER WITHOUT ITS SAMPLE SIZE. The type below makes
 *     `sample` required when `unit` is "%", so "64.7%" cannot reach a screen
 *     without "of 17". A rate without an n is the exact shape the UK ASA has
 *     ruled against for tipsters, and it's a compile error here.
 *
 *  2. Colour is never the only signal. `tone` always pairs with an explicit
 *     sign or label, so the win/loss distinction survives greyscale and
 *     colour-blindness.
 *
 * Numerals are tabular so figures align in a column and don't jitter when they
 * update — the Stripe treatment, and the reason `--num` exists as a token.
 */
type Tone = "neutral" | "win" | "loss";

const TONE_FG: Record<Tone, string> = {
  neutral: "text-ds-fg",
  win: "text-ds-win",
  loss: "text-ds-loss",
};

interface Base {
  label: string;
  /** Small clarifier under the label — e.g. "flat 1u stake, closing price". */
  hint?: ReactNode;
  tone?: Tone;
  size?: "md" | "lg";
  /** Renders a leading +/− . Use for anything that can go negative (ROI, P&L). */
  signed?: boolean;
}

type Props =
  | (Base & {
      /** Percentages MUST carry their denominator. */
      unit: "%";
      value: number;
      sample: number;
      sampleLabel?: string;
    })
  | (Base & {
      unit?: "u" | "×" | "" | undefined;
      value: number | string;
      sample?: number;
      sampleLabel?: string;
    });

export function Stat(props: Props) {
  const { label, hint, tone = "neutral", size = "md", signed, unit, value, sample } = props;
  const sampleLabel = props.sampleLabel ?? "of";

  const numeric = typeof value === "number";

  // A rate over an empty sample is not 0% — it is unknown. Rendering "0.0% of 0"
  // states a result we do not have, which is the same class of dishonesty this
  // component exists to prevent.
  // Applies to any unit, not just percentages: "+0.00u profit" over zero
  // settled bets is equally a claim about a result that doesn't exist.
  const noSample = sample === 0 || (unit === "%" && sample === undefined);

  const shown = !numeric
    ? value
    : unit === "%"
      ? (value as number).toFixed(1)
      // Counts are integers — "25.00 published" reads as a broken decimal.
      // Only fractional quantities (units, odds) get 2dp.
      : Number.isInteger(value as number)
        ? (value as number).toLocaleString()
        : (value as number).toFixed(2);

  const sign = signed && numeric && !noSample ? ((value as number) >= 0 ? "+" : "−") : "";
  const body = numeric && signed ? String(shown).replace("-", "") : shown;

  return (
    <div>
      <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
        {label}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span
          className={[
            size === "lg" ? "text-ds-xl" : "text-ds-lg",
            "font-bold tabular-nums leading-none",
            noSample ? "text-ds-subtle" : TONE_FG[tone],
          ].join(" ")}
        >
          {noSample ? "—" : <>{sign}{body}{unit === "%" ? "%" : ""}</>}
        </span>
        {unit && unit !== "%" && !noSample && (
          <span className="text-ds-xs text-ds-subtle">{unit}</span>
        )}
        {/* The denominator sits inline with the figure, not in a footnote —
            it has to be read at the same moment as the number itself. */}
        {noSample ? (
          <span className="text-ds-xs text-ds-subtle">no settled picks yet</span>
        ) : sample !== undefined ? (
          <span className="text-ds-xs text-ds-subtle tabular-nums">
            {sampleLabel} {sample.toLocaleString()}
          </span>
        ) : null}
      </div>
      {hint && <div className="mt-1 text-ds-xs text-ds-subtle">{hint}</div>}
    </div>
  );
}

/**
 * A row of Stats. Explicitly NOT an equal-weight grid of cards — that pattern
 * is a generated-UI tell and flattens hierarchy. This is a single bordered
 * band with hairline separators, so the group reads as one object.
 */
export function StatRow({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 | 5 }) {
  const grid =
    cols === 5 ? "md:grid-cols-5" : cols === 3 ? "md:grid-cols-3" : "md:grid-cols-4";
  return (
    <div
      // An odd count on the two-column phone grid left an empty, filled cell
      // beside the last stat (the Track Record's win rate). It spans both
      // columns there instead.
      className={`grid grid-cols-2 ${grid} gap-px bg-ds-border border border-ds-border rounded-ds-lg overflow-hidden [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1`}
    >
      {children}
    </div>
  );
}

/** Cell wrapper for use inside StatRow. */
export function StatCell({ children }: { children: ReactNode }) {
  return <div className="bg-ds-raised p-3 sm:p-4">{children}</div>;
}
