"use client";

import type { ReactNode } from "react";

interface ChipProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  count?: number;
}

export function FilterChip({ active, onClick, children, count }: ChipProps) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-body-sm font-semibold transition-colors duration-200 ${
        active
          ? "border-ds-accent bg-ds-accent text-ds-accent-fg"
          : "border-outline-subtle bg-surface-base/60 text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
      }`}
    >
      {children}
      {count != null && (
        <span className={`text-caption tabular-nums ${active ? "opacity-90" : "text-ink-tertiary"}`}>
          {count}
        </span>
      )}
    </button>
  );
}

interface ChipRowProps {
  label: string;
  children: ReactNode;
  onClear?: () => void;
  active?: boolean;
}

export function ChipRow({ label, children, onClear, active }: ChipRowProps) {
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <div className="flex items-center justify-between px-1">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">
          {label}
        </div>
        {active && onClear && (
          <button
            onClick={onClear}
            className="inline-flex min-h-11 items-center text-caption text-ink-tertiary hover:text-ink-primary underline underline-offset-2"
          >
            Reset
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {children}
      </div>
    </div>
  );
}
