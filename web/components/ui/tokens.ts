/**
 * BankerAI control tokens — the shared vocabulary every input speaks.
 *
 * These exist so a dropdown built next month looks like the one built today
 * without anyone remembering which shade of border was used. Import the
 * constant; do not retype the classes. If a control needs a value that is not
 * here, add it here rather than inlining it — an inline one-off is how a
 * design system stops being one.
 *
 * Every value resolves to a CSS variable defined in app/globals.css, so a
 * theme change moves all of them at once.
 */

/** The resting surface of any control the reader can operate. */
export const CONTROL_SURFACE =
  "bg-ds-raised border border-ds-border text-ds-fg";

/** Height and text size, one scale. `md` is the default for everything. */
export const CONTROL_SIZE = {
  sm: "min-h-[36px] px-3 text-ds-xs",
  md: "min-h-[44px] px-3.5 text-ds-sm",
  lg: "min-h-[52px] px-4 text-ds-base",
} as const;

export type ControlSize = keyof typeof CONTROL_SIZE;

/** 44px is the minimum comfortable touch target, and most of this audience is
 *  on a phone — so `md` is never smaller than that. */
export const CONTROL_RADIUS = "rounded-ds-md";

/** Focus is visible, always. A keyboard user must be able to see where they
 *  are without hunting. */
export const CONTROL_FOCUS =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 focus-visible:border-ds-accent";

export const CONTROL_HOVER =
  "hover:border-ds-border-strong transition-colors duration-ds";

export const CONTROL_DISABLED =
  "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-ds-border";

/** A control that is currently doing something. */
export const CONTROL_SELECTED =
  "bg-ds-accent text-ds-accent-fg border-ds-accent";

/** Floating surfaces: menus, calendars, popovers. Raised one step above the
 *  control that opened them, with a real shadow so they read as above rather
 *  than beside. */
export const POPOVER_SURFACE =
  "bg-ds-raised border border-ds-border-strong rounded-ds-md shadow-ds-2";

/** The small uppercase label above a control. */
export const CONTROL_LABEL =
  "block text-[10px] font-bold uppercase tracking-widest text-ds-muted mb-1.5";

/** One place to assemble the standard control className. */
export function controlClass(size: ControlSize = "md", extra = ""): string {
  return [
    CONTROL_SURFACE, CONTROL_SIZE[size], CONTROL_RADIUS,
    CONTROL_FOCUS, CONTROL_HOVER, CONTROL_DISABLED, extra,
  ].filter(Boolean).join(" ");
}
