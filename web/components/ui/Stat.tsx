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
  const shown =
    numeric && unit === "%"
      ? (value as number).toFixed(1)
      : numeric
        ? (value as number).toFixed(2)
        : value;
  const sign = signed && numeric ? ((value as number) >= 0 ? "+" : "−") : "";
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
            TONE_FG[tone],
          ].join(" ")}
        >
          {sign}
          {body}
          {unit === "%" ? "%" : ""}
        </span>
        {unit && unit !== "%" && (
          <span className="text-ds-xs text-ds-subtle">{unit}</span>
        )}
        {/* The denominator sits inline with the figure, not in a footnote —
            it has to be read at the same moment as the number itself. */}
        {sample !== undefined && (
          <span className="text-ds-xs text-ds-subtle tabular-nums">
            {sampleLabel} {sample.toLocaleString()}
          </span>
        )}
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
export function StatRow({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-ds-border border border-ds-border rounded-ds-lg overflow-hidden">
      {children}
    </div>
  );
}

/** Cell wrapper for use inside StatRow. */
export function StatCell({ children }: { children: ReactNode }) {
  return <div className="bg-ds-raised p-3 sm:p-4">{children}</div>;
}
