"use client";

import { MembershipStatus } from "./MembershipStatus";

interface Props {
  tierLabel: string;      // "Diamond"
  emoji: string;          // "💎"
  isActive: boolean;
  renewsOn?: string | null;
  billingCycle?: string;   // "Monthly"
  benefits: string[];
  usageLabel?: string;     // "25 / 25 Picks Today"
  usageValue?: number;     // 0..1 for progress bar
  premium?: boolean;       // adds gold/diamond flourishes
}

/**
 * Premium membership summary card — gradient surface, glass border, animated
 * active indicator, benefit bullets, current usage row.
 */
export function MembershipCard({
  tierLabel, emoji, isActive, renewsOn, billingCycle,
  benefits, usageLabel, usageValue, premium,
}: Props) {
  const gradient = premium
    ? "bg-gradient-to-br from-gold/12 via-surface-raised to-cyan-500/5"
    : "bg-gradient-to-br from-ng-green/12 via-surface-raised to-surface-hover";
  const accentText = premium ? "text-gold" : "text-ng-green-light";
  const ringGlow = premium ? "shadow-glow-gold" : "shadow-glow-brand";

  return (
    <div className={`relative overflow-hidden rounded-3xl border border-outline-subtle ${gradient} p-5 shadow-xl`}>
      <div className="absolute -top-20 -right-16 w-56 h-56 rounded-full bg-gradient-brand opacity-15 blur-3xl pointer-events-none" aria-hidden="true" />
      {premium && (
        <div className="absolute -bottom-24 -left-16 w-56 h-56 rounded-full bg-gold opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />
      )}

      <div className="relative">
        {/* Top row: tier badge + status */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className={`shrink-0 w-14 h-14 rounded-2xl bg-gradient-brand grid place-items-center text-white text-2xl font-bold ${ringGlow}`}>
              {emoji}
            </div>
            <div>
              <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">Current plan</div>
              <div className={`font-display text-2xl font-extrabold ${accentText}`}>{tierLabel}</div>
              {billingCycle && (
                <div className="text-caption text-ink-tertiary mt-0.5">{billingCycle} billing</div>
              )}
            </div>
          </div>
          <MembershipStatus active={isActive} />
        </div>

        {/* Renewal + usage strip */}
        {(renewsOn || usageLabel) && (
          <div className="mt-4 pt-4 border-t border-outline-subtle/70 grid gap-3 sm:grid-cols-2">
            {renewsOn && (
              <div>
                <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">Renewal date</div>
                <div className="text-ink-primary font-semibold mt-0.5">{renewsOn}</div>
              </div>
            )}
            {usageLabel && (
              <div>
                <div className="flex items-baseline justify-between">
                  <span className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">Today's usage</span>
                  <span className={`text-caption font-bold tabular-nums ${accentText}`}>{usageLabel}</span>
                </div>
                {usageValue != null && (
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-outline-subtle overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ease-out ${
                        premium ? "bg-gradient-to-r from-gold to-amber-300" : "bg-gradient-to-r from-ng-green to-ng-green-light"
                      }`}
                      style={{ width: `${Math.max(0, Math.min(1, usageValue)) * 100}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Benefits */}
        {benefits.length > 0 && (
          <div className="mt-4 pt-4 border-t border-outline-subtle/70">
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-2">
              Member benefits
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {benefits.map((b) => (
                <li key={b} className="flex items-start gap-2 text-body-sm text-ink-primary">
                  <span className={`shrink-0 leading-6 ${accentText}`} aria-hidden="true">✓</span>
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
