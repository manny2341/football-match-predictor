"use client";

/**
 * Chip-row filter for narrowing the picks/accumulator pool to a specific
 * date window. Client-side only — the API always returns the full 14-day
 * pool and the page filters in-memory using matchesFixtureDateFilter().
 *
 * User's choice persists to localStorage so it survives navigation and
 * reloads without carrying between different browsers.
 */
import { useEffect, useState } from "react";
import type { FixtureDateFilter as FilterKey } from "@/lib/format";

const OPTIONS: { key: FilterKey; label: string }[] = [
  { key: "today",    label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "weekend",  label: "Weekend" },
  { key: "all",      label: "All (1 month)" },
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
  const setKey = (k: FilterKey) => {
    setKeyState(k);
    try { localStorage.setItem(STORAGE_KEY, k); } catch { /* ignore */ }
  };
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
    <div className={`flex flex-wrap gap-2 ${className || ""}`}>
      {OPTIONS.map((opt) => {
        const n = counts?.[opt.key];
        const disabled = n === 0;
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            onClick={() => onChange(opt.key)}
            disabled={disabled}
            className={
              "px-3 py-1.5 rounded-full text-caption font-semibold transition-colors " +
              (active
                ? "bg-gradient-brand text-white"
                : disabled
                  ? "bg-surface-base text-ink-tertiary/50 border border-outline-subtle cursor-not-allowed"
                  : "bg-surface-base text-ink-secondary border border-outline-subtle hover:border-outline-strong")
            }
          >
            {opt.label}
            {n != null && (
              <span className="ml-1.5 text-ink-tertiary tabular-nums">({n})</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
