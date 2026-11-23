import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",  // opt-in for future :dark rules; theme uses CSS vars
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    // lib/ exports a few shared class strings (useTuckOnScroll).
    "./lib/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // ---- Phase 2 design tokens (app/tokens.css) ------------------
        // The `ds-` prefix keeps them unambiguous while the legacy palette
        // below is still in use. Legacy names stay so existing pages keep
        // rendering; they get migrated per-screen, not in one risky sweep.
        ds: {
          bg:       "var(--bg)",
          raised:   "var(--bg-raised)",
          inset:    "var(--bg-inset)",
          hover:    "var(--bg-hover)",
          border:   "var(--border)",
          "border-strong": "var(--border-strong)",
          fg:       "var(--fg)",
          muted:    "var(--fg-muted)",
          subtle:   "var(--fg-subtle)",
          accent:   "var(--accent)",
          "accent-fg": "var(--accent-fg)",
          win:      "var(--sem-win)",
          loss:     "var(--sem-loss)",
          push:     "var(--sem-neutral)",
          warn:     "var(--sem-warn)",
          info:     "var(--sem-info)",
        },
        // BankerAI mint. Brand colours stay stable across themes.
        ng: {
          green: "#00A19B",
          "green-light": "#2ABAB3",
          "green-dark": "#006B67",
        },
        // Surface layers — theme-varying via CSS vars so light/dark is a class flip.
        surface: {
          base:    "rgb(var(--surface-base-rgb) / <alpha-value>)",
          raised:  "rgb(var(--surface-raised-rgb) / <alpha-value>)",
          hover:   "rgb(var(--surface-hover-rgb) / <alpha-value>)",
          overlay: "rgba(17, 23, 22, 0.72)",
        },
        // Outlines — theme-varying
        outline: {
          subtle: "rgb(var(--outline-subtle-rgb) / <alpha-value>)",
          strong: "rgb(var(--outline-strong-rgb) / <alpha-value>)",
        },
        // Text scale — theme-varying
        ink: {
          primary:   "rgb(var(--ink-primary-rgb) / <alpha-value>)",
          secondary: "rgb(var(--ink-secondary-rgb) / <alpha-value>)",
          tertiary:  "rgb(var(--ink-tertiary-rgb) / <alpha-value>)",
          muted:     "rgb(var(--ink-muted-rgb) / <alpha-value>)",
        },
        // Semantic — theme-stable
        success: "#00A65F",
        warning: "#F0C34A",
        danger: "#EE5A60",   // was #E5484D — 4.27:1 worst case, failed AA
        info: "#4E9CFF",
        // Legacy aliases (theme-varying) — every old page inherits the theme.
        bg: {
          dark:   "rgb(var(--surface-base-rgb) / <alpha-value>)",
          card:   "rgb(var(--surface-raised-rgb) / <alpha-value>)",
          border: "rgb(var(--outline-subtle-rgb) / <alpha-value>)",
        },
        // Stock-Tailwind palette leaks from pages that predate the token
        // migration (predict, injuries, settings, tracker, leaderboard,
        // track-record, privacy, terms). `neutral-*` and `red-*` are fixed
        // colours that DON'T flip with the light/dark theme, so those pages
        // rendered muted grey off-palette text in light mode. Re-point the
        // handful of shades actually used onto the theme tokens so every legacy
        // page inherits correct contrast in both themes — no page edits needed.
        // (Tailwind deep-merges `extend`, so untouched neutral/red shades keep
        // their defaults.)
        neutral: {
          300: "rgb(var(--ink-secondary-rgb) / <alpha-value>)",
          400: "rgb(var(--ink-secondary-rgb) / <alpha-value>)",
          500: "rgb(var(--ink-tertiary-rgb) / <alpha-value>)",
        },
        red: {
          400: "#EE5A60",   // → danger (AA-corrected)
          500: "#EE5A60",
        },
        gold: "#F0C34A",
        // Confidence badge text, theme-aware (see globals.css --conf-*).
        conf: {
          "very-high": "rgb(var(--conf-very-high-rgb) / <alpha-value>)",
          high:        "rgb(var(--conf-high-rgb) / <alpha-value>)",
          strong:      "rgb(var(--conf-strong-rgb) / <alpha-value>)",
          moderate:    "rgb(var(--conf-moderate-rgb) / <alpha-value>)",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "Space Grotesk", "system-ui", "sans-serif"],
        serif:   ["var(--font-serif)", "Instrument Serif", "Georgia", "serif"],
        sans: ["var(--font-body)", "Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      fontSize: {
        // ---- Phase 2 scale: five sizes, deliberately ------------------
        // Hierarchy comes from weight/colour/space, not more sizes.
        "ds-xs":   ["var(--t-xs)",   { lineHeight: "var(--lh-xs)" }],
        "ds-sm":   ["var(--t-sm)",   { lineHeight: "var(--lh-sm)" }],
        "ds-base": ["var(--t-base)", { lineHeight: "var(--lh-base)" }],
        "ds-lg":   ["var(--t-lg)",   { lineHeight: "var(--lh-lg)", letterSpacing: "-0.01em" }],
        "ds-xl":   ["var(--t-xl)",   { lineHeight: "var(--lh-xl)", letterSpacing: "-0.02em" }],
        // Legacy scale — kept until each page is migrated.
        // Typography scale
        "caption": ["12px", { lineHeight: "16px", fontWeight: "500", letterSpacing: "0.02em" }],
        "body-sm": ["14px", { lineHeight: "20px" }],
        "body":    ["16px", { lineHeight: "24px" }],
        "body-lg": ["18px", { lineHeight: "28px" }],
        "h3":      ["18px", { lineHeight: "24px", fontWeight: "600" }],
        "h2":      ["22px", { lineHeight: "28px", fontWeight: "600" }],
        "h1":      ["32px", { lineHeight: "38px", fontWeight: "700", letterSpacing: "-0.01em" }],
        "hero":    ["44px", { lineHeight: "50px", fontWeight: "700", letterSpacing: "-0.02em" }],
        "hero-lg": ["64px", { lineHeight: "68px", fontWeight: "800", letterSpacing: "-0.03em" }],
      },
      backgroundImage: {
        "gradient-brand":   "linear-gradient(135deg, #00A19B 0%, #2ABAB3 100%)",
        "gradient-premium": "linear-gradient(135deg, #F0C34A 0%, #E5A929 100%)",
        "gradient-hero":    "linear-gradient(135deg, #E4DDD3 0%, #2ABAB3 60%, #00A19B 100%)",
        "gradient-surface": "linear-gradient(180deg, #111716 0%, #090C0C 100%)",
        "gradient-glow":    "radial-gradient(circle at 30% 20%, rgba(0, 161, 155, 0.18), transparent 55%)",
      },
      boxShadow: {
        "ds-1": "var(--e-1)",
        "ds-2": "var(--e-2)",
        "card":       "0 1px 2px rgba(0,0,0,0.35), 0 8px 24px rgba(0,0,0,0.25)",
        "card-hover": "0 2px 4px rgba(0,0,0,0.4), 0 16px 40px rgba(0,0,0,0.35)",
        "glow-brand": "0 0 32px rgba(0, 161, 155, 0.35)",
        "glow-gold":  "0 0 32px rgba(240, 195, 74, 0.32)",
        // Theme-aware, restrained. Prefer these over glow-brand/glow-gold,
        // which are fixed-colour holdovers that bloom on light surfaces.
        "ds-glow":      "var(--glow-accent)",
        "ds-glow-gold": "var(--glow-gold)",
      },
      spacing: {
        // 4-point grid — Tailwind already covers 1..96 in 4px steps; add safe-area helpers
        "safe-bottom": "env(safe-area-inset-bottom)",
        "safe-top":    "env(safe-area-inset-top)",
      },
      borderRadius: {
        "ds-sm":   "var(--r-sm)",
        "ds-md":   "var(--r-md)",
        "ds-lg":   "var(--r-lg)",
        "ds-full": "var(--r-full)",
        "xl2": "16px",
        "xl3": "20px",
      },
      transitionTimingFunction: { "ds": "var(--ease)" },
      transitionDuration: {
        "ds-fast": "var(--motion-fast)",
        "ds":      "var(--motion-base)",
        "ds-slow": "var(--motion-slow)",
      },
      animation: {
        "shimmer":     "shimmer 1.6s linear infinite",
        "fade-in":     "fadeIn 0.4s ease-out",
        "slide-up":    "slideUp 0.35s ease-out",
        "count-up":    "fadeIn 0.6s ease-out",
      },
      keyframes: {
        shimmer: {
          "0%":   { backgroundPosition: "-400px 0" },
          "100%": { backgroundPosition: "400px 0" },
        },
        fadeIn: {
          "0%":   { opacity: "0" },
          "100%": { opacity: "1" },
        },
        slideUp: {
          "0%":   { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
    },
  },
  plugins: [],
};
export default config;
