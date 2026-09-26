"use client";

import Link from "next/link";
import { type ReactNode } from "react";

/**
 * Empty-state block with a themed inline illustration, headline, sub, and CTA.
 * Kind selects which illustration to draw. All SVGs use brand tokens so they
 * follow theme changes.
 */
export function EmptyState({
  kind = "picks",
  title,
  subtitle,
  ctaHref,
  ctaLabel,
  ctaOnClick,
  children,
}: {
  kind?: "picks" | "bets" | "accumulator" | "injuries" | "predict" | "general";
  title: string;
  subtitle?: string;
  ctaHref?: string;
  ctaLabel?: string;
  ctaOnClick?: () => void;
  children?: ReactNode;
}) {
  const Illo = ILLOS[kind];
  return (
    <div className="card p-8 flex flex-col items-center text-center gap-4 animate-fade-in">
      <div className="w-32 h-32 flex items-center justify-center">
        <Illo />
      </div>
      <div className="max-w-md space-y-2">
        <h2 className="font-display font-bold text-h2 text-ink-primary">{title}</h2>
        {subtitle && <p className="text-ink-secondary text-body-sm leading-relaxed">{subtitle}</p>}
      </div>
      {ctaOnClick && ctaLabel ? (
        <button
          type="button"
          onClick={ctaOnClick}
          className="inline-flex min-h-11 items-center gap-1.5 bg-gradient-brand px-5 rounded-lg text-body-sm font-semibold text-white shadow-glow-brand hover:brightness-110 transition-all"
        >
          {ctaLabel} →
        </button>
      ) : ctaHref && ctaLabel ? (
        <Link
          href={ctaHref}
          className="inline-flex min-h-11 items-center gap-1.5 bg-gradient-brand px-5 rounded-lg text-body-sm font-semibold text-white shadow-glow-brand hover:brightness-110 transition-all"
        >
          {ctaLabel} →
        </Link>
      ) : null}
      {children}
    </div>
  );
}

const ILLOS = {
  picks:       PicksIllo,
  bets:        BetsIllo,
  accumulator: AccumulatorIllo,
  injuries:    InjuriesIllo,
  predict:     PredictIllo,
  general:     PredictIllo,
} as const;

function PicksIllo() {
  return (
    <svg viewBox="0 0 120 120" width="120" height="120" fill="none">
      <circle cx="60" cy="60" r="50" fill="url(#g1)" opacity="0.15" />
      <path d="M60 30l7 20h20l-16 12 6 22-17-12-17 12 6-22-16-12h20z"
        fill="#F0C34A" opacity="0.9" />
      <defs>
        <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2FCC7F" />
          <stop offset="1" stopColor="#00A65F" />
        </linearGradient>
      </defs>
    </svg>
  );
}
function BetsIllo() {
  return (
    <svg viewBox="0 0 120 120" width="120" height="120" fill="none">
      <rect x="20" y="30" width="80" height="60" rx="10" fill="#14161B" stroke="#303540" strokeWidth="2" />
      <rect x="30" y="42" width="40" height="6" rx="3" fill="#2FCC7F" />
      <rect x="30" y="54" width="60" height="4" rx="2" fill="#232830" />
      <rect x="30" y="64" width="50" height="4" rx="2" fill="#232830" />
      <rect x="30" y="74" width="30" height="4" rx="2" fill="#232830" />
      <circle cx="88" cy="72" r="10" fill="#F0C34A" />
      <text x="88" y="76" textAnchor="middle" fontSize="10" fontWeight="700" fill="#08090C">₦</text>
    </svg>
  );
}
function AccumulatorIllo() {
  return (
    <svg viewBox="0 0 120 120" width="120" height="120" fill="none">
      <rect x="15" y="20" width="90" height="20" rx="6" fill="#14161B" stroke="#303540" />
      <rect x="15" y="46" width="90" height="20" rx="6" fill="#14161B" stroke="#303540" />
      <rect x="15" y="72" width="90" height="20" rx="6" fill="#14161B" stroke="#2FCC7F" strokeWidth="2" />
      <circle cx="25" cy="30" r="3" fill="#2FCC7F" />
      <circle cx="25" cy="56" r="3" fill="#2FCC7F" />
      <circle cx="25" cy="82" r="3" fill="#F0C34A" />
      <path d="M85 30h10M85 56h10M85 82h10" stroke="#676C74" strokeWidth="2" />
    </svg>
  );
}
function InjuriesIllo() {
  return (
    <svg viewBox="0 0 120 120" width="120" height="120" fill="none">
      <circle cx="60" cy="60" r="46" fill="#14161B" stroke="#303540" strokeWidth="2" />
      <path d="M60 40v40M40 60h40" stroke="#E5484D" strokeWidth="8" strokeLinecap="round" />
    </svg>
  );
}
function PredictIllo() {
  return (
    <svg viewBox="0 0 120 120" width="120" height="120" fill="none">
      <circle cx="60" cy="60" r="46" fill="url(#g2)" opacity="0.2" />
      <circle cx="60" cy="60" r="36" fill="none" stroke="#2FCC7F" strokeWidth="2" />
      <circle cx="60" cy="60" r="24" fill="none" stroke="#F0C34A" strokeWidth="2" />
      <circle cx="60" cy="60" r="12" fill="none" stroke="#E5484D" strokeWidth="2" />
      <circle cx="60" cy="60" r="4"  fill="#F5F7FA" />
      <defs>
        <linearGradient id="g2" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2FCC7F" />
          <stop offset="1" stopColor="#00A65F" />
        </linearGradient>
      </defs>
    </svg>
  );
}
