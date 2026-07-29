"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Button — tokens only, no hardcoded values.
 *
 * Four variants, and the restraint is the point: one filled accent for the
 * single primary action on a screen, an outline for everything secondary, a
 * ghost for tertiary/toolbar, and a destructive. There is no gradient and no
 * glow — both read as generated, and a glow on every CTA destroys the very
 * hierarchy a primary button exists to create.
 *
 * Sizes are floored at 44px for `md`/`lg` so touch targets pass WCAG 2.5.5
 * without each caller remembering to. `sm` is for dense toolbars only and is
 * documented as desktop-pointer use.
 */
type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-ds-accent text-ds-accent-fg border border-transparent " +
    "hover:brightness-[1.08] active:brightness-95",
  secondary:
    "bg-transparent text-ds-fg border border-ds-border-strong " +
    "hover:bg-ds-hover hover:border-ds-accent",
  ghost:
    "bg-transparent text-ds-muted border border-transparent " +
    "hover:bg-ds-hover hover:text-ds-fg",
  danger:
    "bg-transparent text-ds-loss border border-ds-loss/40 " +
    "hover:bg-ds-loss/10 hover:border-ds-loss",
};

const SIZE: Record<Size, string> = {
  sm: "h-8 px-3 text-ds-xs gap-1.5 rounded-ds-sm",
  md: "min-h-[44px] px-4 text-ds-sm gap-2 rounded-ds-md",
  lg: "min-h-[48px] px-5 text-ds-base gap-2 rounded-ds-md",
};

const ICON_PX: Record<Size, number> = { sm: 14, md: 16, lg: 18 };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Lucide icon component — never an emoji. */
  icon?: LucideIcon;
  iconPosition?: "left" | "right";
  /** Icon-only: pass a label so the control is still announced. */
  "aria-label"?: string;
  fullWidth?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    icon: Icon,
    iconPosition = "left",
    fullWidth,
    className = "",
    children,
    disabled,
    ...rest
  },
  ref,
) {
  const cls = [
    "inline-flex items-center justify-center font-medium select-none",
    "transition-[background-color,border-color,filter] duration-ds ease-ds",
    "disabled:opacity-45 disabled:pointer-events-none",
    VARIANT[variant],
    SIZE[size],
    fullWidth ? "w-full" : "",
    className,
  ].join(" ");

  const glyph = Icon ? (
    <Icon size={ICON_PX[size]} strokeWidth={2} aria-hidden="true" className="shrink-0" />
  ) : null;

  return (
    <button ref={ref} className={cls} disabled={disabled} {...rest}>
      {iconPosition === "left" && glyph}
      {children}
      {iconPosition === "right" && glyph}
    </button>
  );
});
