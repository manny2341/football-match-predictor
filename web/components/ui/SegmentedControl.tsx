"use client";

import { useId } from "react";
import { GLASS_GLIDE, SEGMENT_THUMB, SEGMENT_TRACK } from "./tokens";

export interface SegmentOption<T extends string = string> {
  value: T;
  label: string;
  /** A second, smaller line: a date, a count. */
  sublabel?: string;
  /** Full spoken name when label + sublabel would read badly aloud. */
  ariaLabel?: string;
  /** Shown, dimmed and unselectable: an empty day stays visible so the
   *  reader learns it is empty rather than wondering where it went. */
  disabled?: boolean;
}

/**
 * Segmented control: one choice from two to five views of the same list,
 * every option visible at once, with an accent pill that slides to the
 * selection.
 *
 * Replaces a row of chips that scrolled sideways on a phone. With four chips
 * the default ("All") sat past the right edge, so the visible chips looked
 * as if nothing was selected. Equal-width segments always fit, which is why
 * Apple's guidelines ask for them.
 *
 * Built on visually hidden radio inputs, like GlassRadioGroup: one tab stop,
 * arrow keys to move, Space to select, announced as a radio group. The slide
 * stops under prefers-reduced-motion.
 */
export function SegmentedControl<T extends string>({
  options, value, onChange, label, className = "",
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name for the group. */
  label: string;
  className?: string;
}) {
  const name = useId();
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`relative grid w-full ${SEGMENT_TRACK} ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-1 left-1 z-0 ${SEGMENT_THUMB} ${GLASS_GLIDE}`}
        style={{
          width: `calc((100% - 0.5rem) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <label
            key={o.value}
            className={[
              "relative z-10 flex min-h-11 min-w-0 flex-col items-center justify-center rounded-ds-full px-1 py-1 text-center leading-tight transition-colors duration-300",
              "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ds-accent",
              o.disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer",
              checked
                ? "text-ds-accent-fg"
                : o.disabled ? "text-ds-subtle" : "text-ds-muted hover:text-ds-fg",
            ].join(" ")}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={checked}
              disabled={o.disabled}
              aria-label={o.ariaLabel}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {/* 12px below 380px: at 360px a segment is ~59px of text and
                "Tomorrow" at 13px clipped. */}
            <span className="block max-w-full truncate text-[12px] font-semibold tracking-[-0.01em] min-[380px]:text-[13px] min-[380px]:tracking-normal">{o.label}</span>
            {o.sublabel && (
              <span className={`block max-w-full truncate text-[11px] tabular-nums ${checked ? "" : "text-ds-subtle"}`}>
                {o.sublabel}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
