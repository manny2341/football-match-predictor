"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Card — a bordered surface, not a floating panel.
 *
 * FotMob separates content with hairline borders and background steps, not
 * shadow. Shadow is opt-in (`elevated`) and reserved for things that genuinely
 * float — menus, sheets — never for a row in a list. A page of uniformly
 * shadowed, equally-weighted cards is one of the clearest generated-UI tells,
 * so `density` and the optional header exist to let a screen say which card
 * matters rather than shouting with all of them.
 */
export function Card({
  children,
  className = "",
  density = "comfortable",
  elevated = false,
  inset = false,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  /** `compact` for data rows and tables; `comfortable` for standalone panels. */
  density?: "compact" | "comfortable";
  elevated?: boolean;
  /** Recessed surface — use for a panel inside a panel. */
  inset?: boolean;
  as?: "div" | "section" | "article" | "li";
}) {
  const cls = [
    inset ? "bg-ds-inset" : "bg-ds-raised",
    "border border-ds-border rounded-ds-lg",
    density === "compact" ? "p-3" : "p-4 sm:p-5",
    elevated ? "shadow-ds-2" : "",
    className,
  ].join(" ");
  return <Tag className={cls}>{children}</Tag>;
}

/**
 * Section header for a Card. `meta` is the right-hand slot for a timestamp,
 * count or sample size — the thing that makes a number trustworthy and that
 * generic dashboards leave out.
 */
export function CardHeader({
  title,
  meta,
  icon: Icon,
  action,
  headingLevel = "h3",
}: {
  title: string;
  meta?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  return (
    <div className="flex items-start justify-between gap-3 mb-3">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <Icon size={16} strokeWidth={2} className="shrink-0 text-ds-subtle" aria-hidden="true" />}
        <Heading className="text-ds-sm font-semibold text-ds-fg truncate">{title}</Heading>
      </div>
      {meta && <span className="text-ds-xs text-ds-subtle shrink-0 tabular-nums">{meta}</span>}
      {action}
    </div>
  );
}

/** Hairline divider between rows inside a Card. */
export function CardDivider() {
  return <hr className="border-0 border-t border-ds-border my-3" />;
}
