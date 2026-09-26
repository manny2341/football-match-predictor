"use client";

import { User } from "lucide-react";
import type { ReactNode } from "react";

interface Props {
  rows: { label: string; value: ReactNode; mono?: boolean }[];
}

/**
 * Modern expandable account details card — replaces the collapsed grey box.
 * Uses <details> for accessibility (keyboard toggle, screen readers).
 */
export function AccountDetails({ rows }: Props) {
  return (
    <details className="group rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4 open:bg-surface-hover transition-colors">
      <summary className="cursor-pointer min-h-11 flex items-center gap-2 font-semibold text-ink-primary text-body-sm marker:content-none">
        <span aria-hidden="true"><User size={16} strokeWidth={2} aria-hidden="true" /></span>
        <span>Account details</span>
        <span className="ml-auto text-ink-tertiary group-open:rotate-180 transition-transform duration-200" aria-hidden="true">▾</span>
      </summary>
      <div className="mt-4 pt-4 border-t border-outline-subtle grid gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label}>
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-1">
              {r.label}
            </div>
            <div className={`text-body-sm text-ink-primary break-words ${r.mono ? "font-mono text-caption" : ""}`}>
              {r.value}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
