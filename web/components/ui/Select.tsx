"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  CONTROL_LABEL, CONTROL_SELECTED, POPOVER_SURFACE, controlClass,
  type ControlSize,
} from "./tokens";

/**
 * The BankerAI dropdown. Use this, never a native <select>.
 *
 * A native select cannot be styled on iOS or Android — the browser draws its
 * own sheet — so half the audience saw a system-grey list in the middle of a
 * dark ledger. It also cannot show a check against the current value, which
 * is what makes a filter readable at a glance.
 *
 * Accessibility is the reason to be careful rather than clever: this
 * implements the listbox pattern properly — roving focus, type-to-jump,
 * Home/End, Escape to close, and the trigger keeps focus when the menu shuts.
 * A custom control that cannot be driven from a keyboard is worse than the
 * native one it replaced.
 */
export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Optional right-aligned detail — a count, a date, a flag. */
  hint?: string;
  disabled?: boolean;
}

interface SelectProps<T extends string = string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  label?: string;
  placeholder?: string;
  size?: ControlSize;
  /** Accessible name when no visible label is rendered. */
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

export function Select<T extends string = string>({
  value, options, onChange, label, placeholder = "Select…",
  size = "md", ariaLabel, className = "", disabled = false,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ buffer: "", at: 0 });
  const id = useId();

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  // Open at the current value, not at the top — a filter with twenty leagues
  // should not make the reader scroll back to where they already were.
  useEffect(() => {
    if (open) setActive(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const commit = (i: number) => {
    const opt = options[i];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
  };

  const step = (delta: number) => {
    if (!options.length) return;
    let i = active;
    for (let n = 0; n < options.length; n++) {
      i = (i + delta + options.length) % options.length;
      if (!options[i].disabled) break;
    }
    setActive(i);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && ["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault(); setOpen(true); return;
    }
    if (!open) return;
    switch (e.key) {
      case "Escape":    e.preventDefault(); setOpen(false); break;
      case "Tab":       setOpen(false); break;
      case "ArrowDown": e.preventDefault(); step(1); break;
      case "ArrowUp":   e.preventDefault(); step(-1); break;
      case "Home":      e.preventDefault(); setActive(0); break;
      case "End":       e.preventDefault(); setActive(options.length - 1); break;
      case "Enter":
      case " ":         e.preventDefault(); commit(active); break;
      default: {
        // Type-to-jump. Twenty leagues is a lot to arrow through.
        if (e.key.length !== 1) return;
        const now = Date.now();
        typed.current.buffer = now - typed.current.at > 700
          ? e.key.toLowerCase() : typed.current.buffer + e.key.toLowerCase();
        typed.current.at = now;
        const hit = options.findIndex(
          (o) => !o.disabled && o.label.toLowerCase().startsWith(typed.current.buffer));
        if (hit >= 0) setActive(hit);
      }
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && <label id={`${id}-label`} className={CONTROL_LABEL}>{label}</label>}
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-labelledby={label ? `${id}-label` : undefined}
        aria-label={!label ? (ariaLabel ?? placeholder) : undefined}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        className={controlClass(size, "w-full flex items-center justify-between gap-2 text-left font-medium")}
      >
        <span className={selected ? "truncate" : "truncate text-ds-muted"}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          size={16} strokeWidth={2} aria-hidden="true"
          className={`shrink-0 text-ds-muted transition-transform duration-ds ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <ul
          ref={listRef}
          role="listbox"
          aria-labelledby={label ? `${id}-label` : undefined}
          tabIndex={-1}
          className={`${POPOVER_SURFACE} absolute z-50 mt-1.5 max-h-64 w-full overflow-auto overscroll-contain p-1`}
        >
          {options.map((o, i) => {
            const isSelected = o.value === value;
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-active={i === active}
                  disabled={o.disabled}
                  onClick={() => commit(i)}
                  onMouseEnter={() => setActive(i)}
                  className={[
                    "flex min-h-11 w-full items-center justify-between gap-3 rounded-ds-sm px-3 py-2 text-left text-ds-sm",
                    o.disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer",
                    i === active && !o.disabled ? "bg-ds-hover" : "",
                    isSelected ? "font-semibold text-ds-fg" : "text-ds-muted",
                  ].join(" ")}
                >
                  <span className="truncate">{o.label}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {o.hint && <span className="text-ds-xs text-ds-muted tabular-nums">{o.hint}</span>}
                    {isSelected && <Check size={14} strokeWidth={2.5} className="text-ds-accent" aria-hidden="true" />}
                  </span>
                </button>
              </li>
            );
          })}
          {options.length === 0 && (
            <li className="px-3 py-2 text-ds-sm text-ds-muted">Nothing to choose from.</li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * Segmented filter — a small, fixed set of mutually exclusive choices.
 *
 * Use this instead of Select when there are five or fewer options and they fit
 * on one line: a visible row of choices is faster to read and one tap to
 * change, where a dropdown costs two.
 */
export function FilterChips<T extends string = string>({
  value, options, onChange, label, ariaLabel, className = "",
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      {label && <span className={CONTROL_LABEL}>{label}</span>}
      <div
        role="radiogroup"
        aria-label={ariaLabel ?? label}
        className="inline-flex flex-wrap gap-1.5 rounded-ds-md border border-ds-border bg-ds-raised p-1"
      >
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={[
                "min-h-11 rounded-ds-sm px-3 text-ds-xs font-semibold transition-colors duration-ds",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60",
                on ? CONTROL_SELECTED : "text-ds-muted hover:bg-ds-hover hover:text-ds-fg",
              ].join(" ")}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
