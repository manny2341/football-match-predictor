"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { CONTROL_SELECTED } from "./tokens";

/**
 * Numbered pagination.
 *
 * Replaces "show all" on long lists. A single toggle that renders two thousand
 * graded picks is fine for the reader who wants to scroll and useless for the
 * one asking "what did the model do in March" — and it makes the browser lay
 * out every row whether or not anyone looks at them.
 *
 * Numbers rather than infinite scroll because this is a ledger: a reader
 * checking a record needs to be able to say "page 4" and get back to the same
 * place, which infinite scroll cannot offer.
 */

/** Page numbers with gaps, never more than seven slots wide.
 *  e.g. 1 … 6 [7] 8 … 42 */
export function pageWindow(current: number, total: number): (number | "gap")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const out: (number | "gap")[] = [1];
  const from = Math.max(2, current - 1);
  const to = Math.min(total - 1, current + 1);
  if (from > 2) out.push("gap");
  for (let p = from; p <= to; p++) out.push(p);
  if (to < total - 1) out.push("gap");
  out.push(total);
  return out;
}

export function Pagination({
  page, totalPages, onChange, totalItems, pageSize, className = "", itemNoun = "picks",
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
  /** Shown as "26–50 of 1,946" so the reader knows where they are. */
  totalItems?: number;
  pageSize?: number;
  className?: string;
  itemNoun?: string;
}) {
  if (totalPages <= 1) return null;
  const go = (p: number) => onChange(Math.min(totalPages, Math.max(1, p)));

  const arrow =
    "grid h-10 w-10 place-items-center rounded-ds-md border border-ds-border text-ds-muted " +
    "hover:border-ds-border-strong hover:text-ds-fg disabled:opacity-35 disabled:cursor-not-allowed " +
    "disabled:hover:border-ds-border disabled:hover:text-ds-muted transition-colors duration-ds " +
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60";

  const first = totalItems != null && pageSize ? (page - 1) * pageSize + 1 : null;
  const last = totalItems != null && pageSize
    ? Math.min(totalItems, page * pageSize) : null;

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-col items-center gap-3 sm:flex-row sm:justify-between ${className}`}
    >
      {first != null && last != null && (
        <p className="text-ds-xs text-ds-muted tabular-nums order-2 sm:order-1">
          Showing {first.toLocaleString("en-NG")}–{last.toLocaleString("en-NG")} of{" "}
          {totalItems!.toLocaleString("en-NG")} {itemNoun}
        </p>
      )}

      <div className="flex items-center gap-1.5 order-1 sm:order-2">
        <button type="button" onClick={() => go(page - 1)} disabled={page <= 1}
                aria-label="Previous page" className={arrow}>
          <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
        </button>

        {pageWindow(page, totalPages).map((slot, i) =>
          slot === "gap" ? (
            <span key={`gap${i}`} aria-hidden="true"
                  className="grid h-10 w-6 place-items-center text-ds-muted">…</span>
          ) : (
            <button
              key={slot}
              type="button"
              onClick={() => go(slot)}
              aria-label={`Page ${slot}`}
              aria-current={slot === page ? "page" : undefined}
              className={[
                "grid h-10 min-w-[2.5rem] place-items-center rounded-ds-md px-2 text-ds-sm font-semibold tabular-nums",
                "transition-colors duration-ds focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60",
                slot === page
                  ? CONTROL_SELECTED
                  : "border border-ds-border text-ds-muted hover:border-ds-border-strong hover:text-ds-fg",
              ].join(" ")}
            >
              {slot}
            </button>
          ),
        )}

        <button type="button" onClick={() => go(page + 1)} disabled={page >= totalPages}
                aria-label="Next page" className={arrow}>
          <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
