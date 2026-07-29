"use client";

import { Check } from "lucide-react";
/**
 * Animated Active indicator — replaces the flat yellow ACTIVE badge.
 * Green pulse dot + verified checkmark + explicit "Membership Active" text.
 */
export function MembershipStatus({ active }: { active: boolean }) {
  if (!active) {
    return (
      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-hover border border-outline-strong text-caption font-bold text-ink-tertiary uppercase tracking-widest">
        Inactive
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-ng-green/10 border border-ng-green/40 text-ng-green-light">
      <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
        <span className="absolute inline-flex h-full w-full rounded-full bg-ng-green-light opacity-50 animate-ping" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-ng-green-light" />
      </span>
      <span className="text-caption font-bold uppercase tracking-widest">Membership Active</span>
      <span className="text-body-sm" aria-hidden="true"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
    </span>
  );
}
