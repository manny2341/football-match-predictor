"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A horizontal rail of chips — the same control language as FilterChips, for
 * sets too long to wrap.
 *
 * FilterChips wraps, which is right for five options and wrong for forty: a
 * league catalogue that wraps to six rows pushes the thing the reader came for
 * off the screen. This scrolls in its own track instead, so the page body
 * never moves sideways.
 *
 * Two affordances the hand-rolled version lacked. The rail fades at whichever
 * edge has more content, so a reader can see there is more rather than
 * discovering it by accident — the scrollbar is hidden, so without the fade
 * nothing says "scroll". And arrow keys move between chips with a roving
 * tabindex, so the rail is one tab stop rather than forty.
 */
export interface ScrollChipOption<T extends string = string> {
  value: T;
  label: string;
  /** Shown small and dimmed after the label — "no fixtures", a count. */
  note?: string;
  /** Sorts last and renders quieter, without being hidden. */
  deprioritised?: boolean;
}

export function ScrollChips<T extends string = string>({
  value, options, onChange, label, count, ariaLabel, className = "",
}: {
  value: T;
  options: ScrollChipOption<T>[];
  onChange: (v: T) => void;
  label?: string;
  /** Right-aligned total, e.g. "38 covered". */
  count?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = rail.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft < max - 4 });
  }, []);

  useEffect(() => {
    measure();
    const el = rail.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, options.length]);

  // Centre a chip by scrolling the rail itself, never the page.
  // scrollIntoView also scrolls every ancestor vertically, so on mount it
  // dragged the homepage ~990px down to the predictor's rail, past the
  // headline, before the reader had seen it.
  const centre = useCallback((chip: HTMLElement | null | undefined, smooth: boolean) => {
    const el = rail.current;
    if (!el || !chip) return;
    const offset = chip.getBoundingClientRect().left - el.getBoundingClientRect().left;
    el.scrollTo({
      left: el.scrollLeft + offset - (el.clientWidth - chip.offsetWidth) / 2,
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  // Keep the active chip in view when the value changes from elsewhere — a
  // dropdown, a deep link — so the rail never contradicts the form.
  useEffect(() => {
    centre(rail.current?.querySelector<HTMLElement>('[data-active="true"]'), true);
  }, [value, centre]);

  const ordered = [...options].sort(
    (a, b) => Number(!!a.deprioritised) - Number(!!b.deprioritised));

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const last = ordered.length - 1;
    const next =
      e.key === "Home" ? 0
      : e.key === "End" ? last
      : e.key === "ArrowRight" ? Math.min(last, index + 1)
      : Math.max(0, index - 1);
    const el = rail.current?.querySelectorAll<HTMLButtonElement>("button")[next];
    el?.focus({ preventScroll: true });
    centre(el, false);
  };

  if (!ordered.length) return null;

  return (
    <div className={className}>
      {(label || count) && (
        <div className="mb-2 flex items-baseline justify-between gap-3">
          {label && (
            <span className="text-[10px] font-bold uppercase tracking-widest text-ds-muted">
              {label}
            </span>
          )}
          {count && <span className="text-ds-xs text-ds-subtle tabular-nums">{count}</span>}
        </div>
      )}

      <div className="relative">
        {/* Edge fades. Pointer-events-none so they never eat a tap on a chip
            sitting underneath them. */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-ds-bg to-transparent transition-opacity duration-ds ${edges.left ? "opacity-100" : "opacity-0"}`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-ds-bg to-transparent transition-opacity duration-ds ${edges.right ? "opacity-100" : "opacity-0"}`}
        />

        <div
          ref={rail}
          onScroll={measure}
          role="radiogroup"
          aria-label={ariaLabel ?? label}
          className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {ordered.map((o, i) => {
            const active = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={o.note ? `${o.label} — ${o.note}` : o.label}
                data-active={active}
                tabIndex={active ? 0 : -1}
                onClick={() => onChange(o.value)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={[
                  // 44px, like every other control in the system. The rail used
                  // 40, which is below a comfortable touch target on the device
                  // most of this audience uses.
                  "shrink-0 min-h-[44px] whitespace-nowrap rounded-ds-md border px-3.5 text-ds-sm",
                  "transition-colors duration-ds focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60",
                  active
                    ? "border-ds-accent bg-ds-accent font-semibold text-ds-accent-fg"
                    : o.deprioritised
                      ? "border-ds-border bg-transparent text-ds-subtle hover:text-ds-fg"
                      : "border-ds-border bg-ds-raised text-ds-fg hover:border-ds-border-strong",
                ].join(" ")}
              >
                {o.label}
                {o.note && <span className="ml-1.5 text-ds-xs opacity-70">{o.note}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
