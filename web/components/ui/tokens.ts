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
  md: "min-h-[44px] px-3 text-ds-sm",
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
  "block text-[10px] font-bold uppercase tracking-widest text-ds-muted mb-2";

/** One place to assemble the standard control className. */
export function controlClass(size: ControlSize = "md", extra = ""): string {
  return [
    CONTROL_SURFACE, CONTROL_SIZE[size], CONTROL_RADIUS,
    CONTROL_FOCUS, CONTROL_HOVER, CONTROL_DISABLED, extra,
  ].filter(Boolean).join(" ");
}

/** Glass segmented control (GlassRadioGroup). The track is frosted glass; the
 *  sliding highlight takes the selected option's tone. The tier tones are the
 *  plan names' own metals, used only behind dark ink so text stays readable
 *  in both themes. `accent` is the default for options with no tier. */
export const GLASS_TRACK =
  "bg-white/10 backdrop-blur-md border border-white/25 shadow-[inset_1px_1px_4px_rgba(255,255,255,0.2),inset_-1px_-1px_6px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.12)]";

export const GLASS_TONES = {
  silver:  "bg-[linear-gradient(135deg,#c0c0c0aa,#ececec)] shadow-[0_0_18px_rgba(192,192,192,0.5),inset_0_0_10px_rgba(255,255,255,0.45)]",
  gold:    "bg-[linear-gradient(135deg,#ffd700aa,#ffcc00)] shadow-[0_0_18px_rgba(255,215,0,0.45),inset_0_0_10px_rgba(255,235,150,0.45)]",
  diamond: "bg-[linear-gradient(135deg,#d0e7ffaa,#a0d8ff)] shadow-[0_0_18px_rgba(160,216,255,0.5),inset_0_0_10px_rgba(200,240,255,0.45)]",
  accent:  "bg-ds-accent shadow-ds-glow",
} as const;

export type GlassTone = keyof typeof GLASS_TONES;

/** The highlight's slide: a short overshoot, so the choice feels physical. */
export const GLASS_GLIDE =
  "transition-[transform,background-color,box-shadow] duration-500 ease-[cubic-bezier(0.37,1.6,0.66,0.86)] motion-reduce:transition-none";

/** Solid segmented control (SegmentedControl). A quiet inset track with an
 *  accent pill that slides to the selection: the pattern Apple Sports and the
 *  segmented controls on 21st.dev use for switching views of one list. Solid
 *  rather than glass so it reads on the light picks card as well as the dark
 *  theme. Shares GLASS_GLIDE's timing so every sliding control moves alike. */
export const SEGMENT_TRACK =
  "bg-ds-inset border border-ds-border rounded-ds-full p-1";
export const SEGMENT_THUMB =
  "bg-ds-accent shadow-ds-glow rounded-ds-full";


/**
 * Continue with Google. Google's sign-in branding guidelines fix the white
 * surface, the #dadce0 outline and the #1f1f1f label in both themes, so these
 * are the one place a control does not follow the BankerAI palette.
 */
export const GOOGLE_BUTTON =
  "min-h-[48px] w-full inline-flex items-center justify-center gap-3 rounded-ds-md " +
  "border border-[#dadce0] bg-white px-4 py-3 font-semibold text-[#1f1f1f] " +
  "hover:bg-[#f8f9fa] transition-colors duration-ds " + CONTROL_FOCUS + " " +
  "disabled:opacity-60 disabled:cursor-not-allowed";
