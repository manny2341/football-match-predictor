"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

/**
 * The BankerAI month grid. Shared by DatePicker and anything showing a month.
 *
 * Dates are handled as plain YYYY-MM-DD strings throughout, never as Date
 * objects crossing a boundary. A Date is a timestamp in the reader's zone, and
 * this product has already shipped one bug where a fixture rendered on the
 * wrong day because a date became a timestamp and lost an hour. A calendar
 * day is a label, not an instant.
 */
export type ISODate = string; // YYYY-MM-DD

const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

export function toISODate(d: Date): ISODate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Monday-first offset. Nigeria, like most of the world, starts the week on
 *  Monday; JavaScript starts it on Sunday. */
function leadingBlanks(year: number, monthIndex: number): number {
  return (new Date(year, monthIndex, 1).getDay() + 6) % 7;
}

export function Calendar({
  value, onSelect, min, max, monthCursor, onMonthChange,
}: {
  value?: ISODate | null;
  onSelect: (d: ISODate) => void;
  min?: ISODate;
  max?: ISODate;
  monthCursor?: { year: number; month: number };
  onMonthChange?: (c: { year: number; month: number }) => void;
}) {
  const today = toISODate(new Date());
  const initial = value ?? today;
  const [internal, setInternal] = useState(() => ({
    year: Number(initial.slice(0, 4)),
    month: Number(initial.slice(5, 7)) - 1,
  }));
  const cursor = monthCursor ?? internal;
  const setCursor = onMonthChange ?? setInternal;

  const cells = useMemo(() => {
    const blanks = leadingBlanks(cursor.year, cursor.month);
    const total = daysInMonth(cursor.year, cursor.month);
    return [
      ...Array.from({ length: blanks }, () => null),
      ...Array.from({ length: total }, (_, i) => i + 1),
    ];
  }, [cursor]);

  const monthName = new Date(cursor.year, cursor.month, 1)
    .toLocaleDateString("en-NG", { month: "long", year: "numeric" });

  const shift = (delta: number) => {
    const m = cursor.month + delta;
    setCursor({ year: cursor.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 });
  };

  return (
    <div className="w-[17.5rem] p-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button" onClick={() => shift(-1)} aria-label="Previous month"
          className="grid h-8 w-8 place-items-center rounded-ds-sm text-ds-muted hover:bg-ds-hover hover:text-ds-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
        ><ChevronLeft size={16} strokeWidth={2} aria-hidden="true" /></button>
        <div aria-live="polite" className="text-ds-sm font-semibold text-ds-fg">{monthName}</div>
        <button
          type="button" onClick={() => shift(1)} aria-label="Next month"
          className="grid h-8 w-8 place-items-center rounded-ds-sm text-ds-muted hover:bg-ds-hover hover:text-ds-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
        ><ChevronRight size={16} strokeWidth={2} aria-hidden="true" /></button>
      </div>

      <div className="mb-1 grid grid-cols-7 gap-0.5">
        {DAY_LABELS.map((d, i) => (
          <div key={i} className="grid h-7 place-items-center text-[10px] font-bold uppercase tracking-wide text-ds-muted">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((day, i) => {
          if (day === null) return <div key={`b${i}`} className="h-9" />;
          const iso = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const disabled = (min && iso < min) || (max && iso > max);
          const selected = value === iso;
          const isToday = iso === today;
          return (
            <button
              key={iso}
              type="button"
              disabled={!!disabled}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={selected}
              onClick={() => onSelect(iso)}
              className={[
                "grid h-9 place-items-center rounded-ds-sm text-ds-sm tabular-nums transition-colors duration-ds",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60",
                disabled ? "cursor-not-allowed text-ds-muted/35" : "cursor-pointer",
                selected
                  ? "bg-ds-accent font-bold text-ds-accent-fg"
                  : !disabled ? "text-ds-fg hover:bg-ds-hover" : "",
                // Today is marked, but never so strongly that it competes with
                // the actual selection.
                isToday && !selected ? "ring-1 ring-inset ring-ds-border-strong font-semibold" : "",
              ].join(" ")}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
