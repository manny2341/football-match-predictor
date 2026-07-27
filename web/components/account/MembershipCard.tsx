"use client";

import { MembershipStatus } from "./MembershipStatus";

export type TierVariant = "free" | "silver" | "gold" | "diamond";

interface Props {
  tierLabel: string;      // "Diamond"
  emoji: string;          // "💎"
  isActive: boolean;
  renewsOn?: string | null;
  billingCycle?: string;   // "Monthly"
  benefits: string[];
  usageLabel?: string;     // "25 / 25 Picks Today"
  usageValue?: number;     // 0..1 for progress bar
  variant?: TierVariant;
}

/** Per-tier visual identity so Free / Silver / Gold / Diamond dashboards are
 *  genuinely distinct — not just accent-color swaps. Each variant declares
 *  its surface gradient, glow, avatar treatment, and check-mark colour. */
const TIER_STYLE: Record<TierVariant, {
  surface: string;
  accentText: string;
  ringGlow: string;
  avatarBg: string;
  progressBar: string;
  edgeGlow: string;   // second decorative blob colour class
}> = {
  free: {
    surface: "bg-gradient-to-br from-ng-green/8 via-surface-raised to-surface-hover",
    accentText: "text-ng-green-light",
    ringGlow: "shadow-glow-brand",
    avatarBg: "bg-gradient-brand",
    progressBar: "bg-gradient-to-r from-ng-green to-ng-green-light",
    edgeGlow: "bg-ng-green",
  },
  silver: {
    surface: "bg-gradient-to-br from-slate-500/15 via-surface-raised to-slate-700/10",
    accentText: "text-slate-200",
    ringGlow: "shadow-lg",
    avatarBg: "bg-gradient-to-br from-slate-300 via-slate-400 to-slate-600",
    progressBar: "bg-gradient-to-r from-slate-200 to-slate-400",
    edgeGlow: "bg-slate-400",
  },
  gold: {
    surface: "bg-gradient-to-br from-gold/18 via-surface-raised to-amber-900/10",
    accentText: "text-gold",
    ringGlow: "shadow-glow-gold",
    avatarBg: "bg-gradient-to-br from-amber-300 via-gold to-amber-500",
    progressBar: "bg-gradient-to-r from-gold to-amber-300",
    edgeGlow: "bg-gold",
  },
  diamond: {
    surface: "bg-gradient-to-br from-cyan-400/12 via-surface-raised via-60% to-gold/10",
    accentText: "text-cyan-200",
    ringGlow: "shadow-[0_0_28px_-4px_rgba(103,232,249,0.35)]",
    avatarBg: "bg-gradient-to-br from-cyan-200 via-cyan-300 to-cyan-500",
    progressBar: "bg-gradient-to-r from-cyan-300 via-cyan-200 to-gold",
    edgeGlow: "bg-cyan-400",
  },
};

/**
 * Premium membership summary card — surface + accent driven by tier variant
 * so each plan feels distinct. Silver = brushed-steel, Gold = warm champagne,
 * Diamond = cyan aqua with a gold sunset, Free = classic BankerAI green.
 */
export function MembershipCard({
  tierLabel, emoji, isActive, renewsOn, billingCycle,
  benefits, usageLabel, usageValue, variant = "free",
}: Props) {
  const style = TIER_STYLE[variant];
  const gradient = style.surface;
  const accentText = style.accentText;
  const ringGlow = style.ringGlow;

  return (
    <div className={`relative overflow-hidden rounded-3xl border border-outline-subtle ${gradient} p-5 shadow-xl`}>
      <div className={`absolute -top-20 -right-16 w-56 h-56 rounded-full ${style.edgeGlow} opacity-15 blur-3xl pointer-events-none`} aria-hidden="true" />
      {(variant === "gold" || variant === "diamond") && (
        <div className={`absolute -bottom-24 -left-16 w-56 h-56 rounded-full ${variant === "diamond" ? "bg-gold" : "bg-amber-400"} opacity-10 blur-3xl pointer-events-none`} aria-hidden="true" />
      )}

      <div className="relative">
        {/* Top row: tier badge + status */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className={`shrink-0 w-14 h-14 rounded-2xl ${style.avatarBg} grid place-items-center text-white text-2xl font-bold ${ringGlow}`}>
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
                      className={`h-full rounded-full transition-all duration-700 ease-out ${style.progressBar}`}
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
