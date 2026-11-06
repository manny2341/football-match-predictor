"use client";

import { useId } from "react";
import { GLASS_GLIDE, GLASS_TONES, GLASS_TRACK, type GlassTone } from "./tokens";

export interface GlassRadioOption<T extends string = string> {
  value: T;
  label: string;
  /** Colour of the sliding highlight when this option is chosen. */
  tone?: GlassTone;
}

interface GlassRadioGroupProps<T extends string> {
  options: GlassRadioOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name for the group; required unless labelledBy is given. */
  label?: string;
  labelledBy?: string;
  className?: string;
}

/**
 * Glass segmented control: one choice from a few, with a highlight that
 * slides to the selection.
 *
 * Built on real radio inputs, visually hidden but focusable, so the browser
 * supplies everything a radio group must do: one tab stop, arrow keys to
 * move, Space to select, and the right announcement for screen readers. The
 * design this came from hid its inputs with display:none, which removes
 * them from the keyboard entirely; CLAUDE.md does not ship a control that
 * cannot be driven without a mouse.
 *
 * Every segment is the same width, so the highlight can move by whole
 * multiples of its own width. The slide stops for prefers-reduced-motion.
 */
export function GlassRadioGroup<T extends string>({
  options, value, onChange, label, labelledBy, className = "",
}: GlassRadioGroupProps<T>) {
  const name = useId();
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const tone = options[index]?.tone ?? "accent";
  return (
    <div
      role="radiogroup"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      className={`relative grid w-fit overflow-hidden rounded-2xl ${GLASS_TRACK} ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(5rem, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 z-0 rounded-2xl ${GLASS_TONES[tone]} ${GLASS_GLIDE}`}
        style={{ width: `${100 / options.length}%`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <label
            key={o.value}
            className={[
              "relative z-10 flex min-h-11 cursor-pointer items-center justify-center px-5 text-ds-sm font-semibold tracking-[0.02em] transition-colors duration-300",
              "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ds-accent rounded-2xl",
              checked
                ? tone === "accent" ? "text-ds-accent-fg" : "text-[#14110a]"
                : "text-ink-secondary hover:text-ink-primary",
            ].join(" ")}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={checked}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        );
      })}
    </div>
  );
}
