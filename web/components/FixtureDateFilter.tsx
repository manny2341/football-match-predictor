"use client";

/**
 * Chip-row filter for narrowing the picks/accumulator pool to a specific
 * date window. Client-side only — the API always returns the full 14-day
 * pool and the page filters in-memory using matchesFixtureDateFilter().
 *
 * User's choice persists to localStorage so it survives navigation and
 * reloads without carrying between different browsers.
 */
import { useCallback, useEffect, useState } from "react";
import type { FixtureDateFilter as FilterKey } from "@/lib/format";

const OPTIONS: { key: FilterKey; label: string }[] = [
  { key: "today",    label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "weekend",  label: "Weekend" },
  { key: "all",      label: "All" },
];

const STORAGE_KEY = "bankerai.fixtureDateFilter";

export function useFixtureDateFilter(defaultKey: FilterKey = "all"): [FilterKey, (k: FilterKey) => void] {
  const [key, setKeyState] = useState<FilterKey>(defaultKey);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) as FilterKey | null;
      if (stored && OPTIONS.some((o) => o.key === stored)) setKeyState(stored);
    } catch { /* ignore */ }
  }, []);
  const setKey = useCallback((k: FilterKey) => {
    setKeyState(k);
    try { localStorage.setItem(STORAGE_KEY, k); } catch { /* ignore */ }
  }, []);
  return [key, setKey];
}

interface Props {
  value: FilterKey;
  onChange: (key: FilterKey) => void;
  /** Optional match-counts per filter, so we can grey out empty buckets. */
  counts?: Partial<Record<FilterKey, number>>;
  className?: string;
}

export function FixtureDateFilter({ value, onChange, counts, className }: Props) {
  return (
    // One scrolling row: wrapped, the four chips took two rows of a phone screen.
    <div className={`flex gap-2 overflow-x-auto pb-0.5 ${className || ""}`} role="group" aria-label="Fixture date">
      {OPTIONS.map((opt) => {
        const n = counts?.[opt.key];
        const disabled = n === 0;
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            onClick={() => onChange(opt.key)}
            disabled={disabled}
            aria-pressed={active}
            className={
              "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-caption font-semibold transition-colors " +
              (active
                ? "bg-ds-accent text-ds-accent-fg"
                : disabled
                  ? "bg-surface-base text-ink-tertiary/50 border border-outline-subtle cursor-not-allowed"
                  : "bg-surface-base text-ink-secondary border border-outline-subtle hover:border-outline-strong")
            }
          >
            {opt.label}
            {n != null && (
              // Screen readers and hover get the unit. The bare number reads as
              // a match count, which it isn't — it counts picks, and several
              // picks can sit on one fixture.
              <span
                // Must follow the chip, not sit at a fixed grey: on the active
                // accent fill that measured 1.4:1. Full inherit rather than a
                // dimmed variant — opacity-80 only reached 4.3:1 in light mode.
                className={`ml-1.5 tabular-nums ${active ? "" : "text-ink-tertiary"}`}
                title={`${n} pick${n === 1 ? "" : "s"}`}
              >
                ({n})<span className="sr-only"> pick{n === 1 ? "" : "s"}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
