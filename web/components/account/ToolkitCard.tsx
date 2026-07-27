"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export type ToolStatus = "available" | "booked" | "used" | "coming_soon" | "claim_now";

const STATUS_META: Record<ToolStatus, { label: string; cls: string }> = {
  available:   { label: "Available",   cls: "bg-ng-green/10 text-ng-green-light border-ng-green/40" },
  booked:      { label: "Booked",      cls: "bg-info/10 text-info border-info/40" },
  used:        { label: "Used",        cls: "bg-surface-hover text-ink-tertiary border-outline-subtle" },
  coming_soon: { label: "Coming soon", cls: "bg-gold/8 text-gold border-gold/40" },
  claim_now:   { label: "Claim now",   cls: "bg-danger/10 text-danger border-danger/40 animate-pulse" },
};

interface Props {
  icon: ReactNode;
  title: string;
  desc: string;
  status: ToolStatus;
  action: string;          // "Launch", "Book", "Claim", "Open"
  href?: string;
  onClick?: () => void;
  premium?: boolean;
}

/**
 * A premium feature card for the VIP toolkit grid. Large icon, feature title,
 * short description, coloured status badge, launch button.
 */
export function ToolkitCard({ icon, title, desc, status, action, href, onClick, premium }: Props) {
  const meta = STATUS_META[status];
  const surface = premium
    ? "bg-gradient-to-br from-gold/8 via-surface-raised to-surface-hover border-gold/30 hover:border-gold/50"
    : "bg-surface-raised/70 border-outline-subtle hover:border-ng-green/40";
  const btn = premium
    ? "bg-gradient-to-br from-gold via-amber-400 to-gold text-surface-base font-bold hover:brightness-105 shadow-glow-gold"
    : "bg-gradient-brand text-white font-semibold hover:brightness-110 shadow-glow-brand";

  const contents = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="shrink-0 w-12 h-12 rounded-2xl bg-surface-hover border border-outline-subtle grid place-items-center text-2xl">
          {icon}
        </div>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-widest ${meta.cls}`}>
          {meta.label}
        </span>
      </div>
      <div className="mt-3">
        <div className="font-display font-bold text-ink-primary text-body">{title}</div>
        <div className="text-body-sm text-ink-tertiary leading-relaxed mt-1">{desc}</div>
      </div>
      {status !== "used" && status !== "coming_soon" && (
        <div className={`mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-caption ${btn} active:scale-[0.97] transition-all duration-200`}>
          {action} <span aria-hidden="true">→</span>
        </div>
      )}
    </>
  );

  const wrapperCls = `group block rounded-2xl border p-4 shadow-md hover:shadow-lg active:scale-[0.99] transition-all duration-200 ${surface}`;

  if (href) {
    return <Link href={href} className={wrapperCls}>{contents}</Link>;
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${wrapperCls} text-left w-full`}>
        {contents}
      </button>
    );
  }
  return <div className={wrapperCls}>{contents}</div>;
}
