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
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-body-sm font-semibold transition-all duration-200 active:scale-[0.96] min-h-[36px] ${
        active
          ? "bg-ng-green text-white border-ng-green shadow-glow-brand"
          : "bg-surface-base/60 text-ink-secondary border-outline-subtle hover:border-ng-green/40 hover:text-ink-primary"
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
    <div className="space-y-1.5">
      <div className="flex items-center justify-between px-1">
        <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">
          {label}
        </div>
        {active && onClear && (
          <button
            onClick={onClear}
            className="text-caption text-ink-tertiary hover:text-ink-primary underline underline-offset-2"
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
