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
import { SegmentedControl } from "@/components/ui";
import { fixtureDateFilterLabel, type FixtureDateFilter as FilterKey } from "@/lib/format";

// "All" first: it is the default, and the old order put it last, past the
// right edge of a phone, so the visible chips looked as if none was chosen.
const OPTIONS: { key: FilterKey; label: string }[] = [
  { key: "all",      label: "All" },
  { key: "today",    label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "weekend",  label: "Weekend" },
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

const plural = (n: number) => `${n} pick${n === 1 ? "" : "s"}`;

/**
 * Segmented control (components/ui/SegmentedControl): all four options always
 * visible, each day with its date ("Fri 13", "14–15") and pick count under
 * it. Empty days stay visible but cannot be chosen.
 *
 * Dates are read after mount, from the reader's own clock. Rendered on the
 * server (UTC) they would disagree with a Lagos browser for the hour around
 * midnight; the second line keeps its height meanwhile, so nothing jumps.
 */
export function FixtureDateFilter({ value, onChange, counts, className }: Props) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); }, []);

  const options = OPTIONS.map((opt) => {
    const n = counts?.[opt.key];
    const date = opt.key !== "all" && now ? fixtureDateFilterLabel(opt.key, now) : null;
    const countText = n != null ? (opt.key === "all" ? plural(n) : String(n)) : null;
    const sublabel = [date, countText].filter(Boolean).join(" · ") || "\u00a0";
    return {
      value: opt.key,
      label: opt.label,
      sublabel,
      ariaLabel: [opt.label, date, n != null ? plural(n) : null].filter(Boolean).join(", "),
      disabled: n === 0 && opt.key !== value,
    };
  });

  return (
    <SegmentedControl
      label="Fixture date"
      options={options}
      value={value}
      onChange={onChange}
      // Full width on a phone; on wider screens it sits in the filter row
      // beside the heading and the filters button, at its natural width.
      className={`sm:w-auto sm:min-w-[26rem] ${className ?? ""}`}
    />
  );
}
