import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { NavBadge } from "@/lib/nav";

/* ------------------------------------------------------------------ Badge */

const BADGE_STYLE: Record<NavBadge, string> = {
  NEW:     "bg-ng-green/15 text-ng-green-light border-ng-green/40",
  LIVE:    "bg-danger/15 text-danger border-danger/40 animate-pulse",
  POPULAR: "bg-gold/15 text-gold border-gold/40",
  BETA:    "bg-info/15 text-info border-info/40",
};

export function Badge({ kind }: { kind: NavBadge }) {
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[9px] font-bold tracking-widest uppercase ${BADGE_STYLE[kind]}`}
    >
      {kind}
    </span>
  );
}

/* ---------------------------------------------------------- SectionHeader */

export function SectionHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between px-1 mb-2">
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold">
        {title}
      </div>
      {hint && <div className="text-[10px] text-ink-tertiary">{hint}</div>}
    </div>
  );
}

/* ---------------------------------------------------- IconTile (visual bg) */

const TILE_HUE: Record<"violet" | "cyan" | "gold" | "green", string> = {
  violet: "bg-info/12 border-info/25 group-hover:bg-info/20 group-hover:border-info/50",
  cyan:   "bg-ng-green-light/10 border-ng-green/25 group-hover:bg-ng-green/20 group-hover:border-ng-green/50",
  gold:   "bg-gold/10 border-gold/25 group-hover:bg-gold/20 group-hover:border-gold/50",
  green:  "bg-ng-green/12 border-ng-green/30 group-hover:bg-ng-green/20 group-hover:border-ng-green/50",
};

/** Icon tile. Takes a Lucide component, not an emoji: an SVG inherits
 *  currentColor so the tile's hue actually tints the glyph, and it renders
 *  identically on every platform. */
export function IconTile({
  icon: Icon, hue = "violet", size = 44,
}: { icon: LucideIcon; hue?: keyof typeof TILE_HUE; size?: number }) {
  return (
    <div
      className={`shrink-0 rounded-2xl border grid place-items-center transition-colors duration-200 ${TILE_HUE[hue]}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.42)} strokeWidth={2} />
    </div>
  );
}

/* -------------------------------------------------------------- MenuItem */

interface MenuItemProps {
  icon: ReactNode;
  title: string;
  desc?: string;
  badge?: NavBadge;
  onClick?: () => void;
  /** Fires alongside href navigation. Lets the parent sheet close even when
   *  Next Link skips the router push (same-path taps). */
  onNavigate?: () => void;
  href?: string;
  /** Static file / off-site link — plain <a> in a new tab, since next/link
   *  can't client-route to something that isn't a route. */
  external?: boolean;
  emphasise?: boolean;
}

/** A single tappable row in the sheet. 48px+ hit target, rounded 18px card,
 *  200ms transition, ripple-adjacent active state via active:scale. */
export function MenuItem({ icon, title, desc, badge, onClick, onNavigate, href, external, emphasise }: MenuItemProps) {
  const cls = [
    "group flex items-center gap-3.5 p-3.5 rounded-2xl border w-full text-left",
    "transition-all duration-200 ease-out",
    "min-h-[64px]",
    "active:scale-[0.985]",
    emphasise
      ? "bg-ng-green/8 border-ng-green/30 hover:bg-ng-green/12 hover:border-ng-green/50 hover:shadow-glow-brand"
      : "bg-surface-base/60 border-outline-subtle hover:bg-surface-hover hover:border-ng-green/40 hover:shadow-lg",
  ].join(" ");
  const content = (
    <>
      {icon}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`font-semibold text-body-sm ${emphasise ? "text-ng-green-light" : "text-ink-primary"}`}>
            {title}
          </span>
          {badge && <Badge kind={badge} />}
        </div>
        {desc && (
          <div className="text-ink-tertiary text-caption leading-snug mt-0.5 line-clamp-2">
            {desc}
          </div>
        )}
      </div>
      <span
        className={`shrink-0 transition-all duration-200 ease-out ${
          emphasise
            ? "text-ng-green-light group-hover:translate-x-1"
            : "text-ink-tertiary group-hover:text-ng-green-light group-hover:translate-x-1"
        }`}
        aria-hidden="true"
      >
        →
      </span>
    </>
  );

  if (href && external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onNavigate}
        className={cls}
      >
        {content}
      </a>
    );
  }
  if (href) {
    return (
      <Link href={href} onClick={onNavigate} className={cls}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cls}>
      {content}
    </button>
  );
}
