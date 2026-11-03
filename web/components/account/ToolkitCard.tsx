"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export type ToolStatus = "available" | "booked" | "used" | "coming_soon" | "claim_now";

const STATUS_META: Record<ToolStatus, { label: string; cls: string }> = {
  available:   { label: "Available",   cls: "bg-ng-green/10 text-ds-accent border-ng-green/40" },
  booked:      { label: "Booked",      cls: "bg-info/10 text-info border-info/40" },
  used:        { label: "Used",        cls: "bg-surface-hover text-ink-tertiary border-outline-subtle" },
  coming_soon: { label: "Coming soon", cls: "bg-gold/8 text-ds-warn border-gold/40" },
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
 * One tool on the member's plan, as a row: icon, name, what it does, and an
 * action. These were tall cards, each with an "Available" badge (every tool
 * on a plan is available, so the badge said nothing) and gold or teal
 * buttons in no pattern a reader could learn. Badges now appear only for a
 * state worth knowing: booked, used, coming soon, claim now.
 */
export function ToolkitCard({ icon, title, desc, status, action, href, onClick }: Props) {
  const meta = STATUS_META[status];
  const actionable = status !== "used" && status !== "coming_soon";

  const contents = (
    <>
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-outline-subtle bg-surface-hover text-ds-accent">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-body-sm text-ink-primary">{title}</span>
          {status !== "available" && (
            <span className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${meta.cls}`}>
              {meta.label}
            </span>
          )}
        </div>
        <div className="mt-0.5 text-caption leading-snug text-ink-tertiary">{desc}</div>
      </div>
      {actionable && (
        <span className="shrink-0 text-caption font-semibold text-ds-accent">
          {action} <span aria-hidden="true">→</span>
        </span>
      )}
    </>
  );

  const wrapperCls = "group flex min-h-[64px] items-center gap-3 rounded-2xl border border-outline-subtle bg-surface-raised/70 p-3.5 transition-colors duration-200 hover:border-ng-green/40";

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
