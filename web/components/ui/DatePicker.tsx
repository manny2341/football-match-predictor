"use client";

import { CalendarDays, Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Calendar, toISODate, type ISODate } from "./Calendar";
import { CONTROL_LABEL, POPOVER_SURFACE, controlClass, type ControlSize } from "./tokens";

/**
 * Date picker — a trigger that reads like a sentence, over the shared grid.
 *
 * Never a native <input type="date">: every browser draws a different control,
 * Safari's is unstyleable, and on Android it opens a full-screen dialog in the
 * system theme. A product whose whole surface is one dark ledger cannot hand
 * a third of its inputs to the operating system.
 */
export function DatePicker({
  value, onChange, label, min, max, placeholder = "Pick a date",
  size = "md", ariaLabel, className = "", clearable = false,
}: {
  value: ISODate | null;
  onChange: (d: ISODate | null) => void;
  label?: string;
  min?: ISODate;
  max?: ISODate;
  placeholder?: string;
  size?: ControlSize;
  ariaLabel?: string;
  className?: string;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pretty = value
    ? new Date(`${value}T12:00:00`).toLocaleDateString("en-NG",
        { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    : placeholder;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && <span className={CONTROL_LABEL}>{label}</span>}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={!label ? (ariaLabel ?? placeholder) : undefined}
        onClick={() => setOpen((o) => !o)}
        className={controlClass(size, "w-full flex items-center justify-between gap-2 text-left font-medium")}
      >
        <span className={value ? "truncate" : "truncate text-ds-muted"}>{pretty}</span>
        <CalendarDays size={16} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ds-muted" />
      </button>

      {open && (
        <div role="dialog" aria-label="Choose a date" className={`${POPOVER_SURFACE} absolute z-50 mt-1.5`}>
          <Calendar
            value={value}
            min={min}
            max={max}
            onSelect={(d) => { onChange(d); setOpen(false); }}
          />
          <div className="flex items-center justify-between gap-2 border-t border-ds-border px-3 py-2">
            <button
              type="button"
              onClick={() => { onChange(toISODate(new Date())); setOpen(false); }}
              className="rounded-ds-sm px-2 py-1 text-ds-xs font-semibold text-ds-accent hover:bg-ds-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
            >
              Today
            </button>
            {clearable && value && (
              <button
                type="button"
                onClick={() => { onChange(null); setOpen(false); }}
                className="rounded-ds-sm px-2 py-1 text-ds-xs text-ds-muted hover:bg-ds-hover hover:text-ds-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Time picker — a list of slots, not a free-text field.
 *
 * Typing a time invites every format a person can imagine ("7pm", "19.00",
 * "1900") and then needs a parser and an error state for each. A fixed list of
 * slots removes the whole class of problem, and kickoff times are never
 * arbitrary anyway.
 */
export function TimePicker({
  value, onChange, label, stepMinutes = 15, from = "00:00", to = "23:45",
  size = "md", ariaLabel, className = "", placeholder = "Pick a time",
}: {
  value: string | null;                 // HH:MM, 24-hour
  onChange: (t: string) => void;
  label?: string;
  stepMinutes?: number;
  from?: string;
  to?: string;
  size?: ControlSize;
  ariaLabel?: string;
  className?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Open scrolled to the current value rather than to midnight.
  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: "center" });
  }, [open]);

  const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const slots: string[] = [];
  for (let m = toMinutes(from); m <= toMinutes(to); m += stepMinutes) {
    slots.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && <span className={CONTROL_LABEL}>{label}</span>}
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={!label ? (ariaLabel ?? placeholder) : undefined}
        onClick={() => setOpen((o) => !o)}
        className={controlClass(size, "w-full flex items-center justify-between gap-2 text-left font-medium")}
      >
        <span className={value ? "tabular-nums truncate" : "truncate text-ds-muted"}>
          {value ?? placeholder}
        </span>
        <Clock size={16} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ds-muted" />
      </button>

      {open && (
        <div
          ref={listRef}
          role="listbox"
          aria-label="Choose a time"
          className={`${POPOVER_SURFACE} absolute z-50 mt-1.5 max-h-56 w-full overflow-auto overscroll-contain p-1`}
        >
          {slots.map((t) => (
            <button
              key={t}
              type="button"
              role="option"
              aria-selected={t === value}
              onClick={() => { onChange(t); setOpen(false); }}
              className={[
                "block w-full rounded-ds-sm px-3 py-2 text-left text-ds-sm tabular-nums",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60",
                t === value ? "bg-ds-accent font-bold text-ds-accent-fg" : "text-ds-muted hover:bg-ds-hover hover:text-ds-fg",
              ].join(" ")}
            >
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
