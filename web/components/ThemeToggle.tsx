"use client";

import { useEffect, useState } from "react";
import { THEME_EVENT, getInitialTheme, switchTheme, type Theme } from "@/lib/theme";

/**
 * Sun/moon toggle button. Sits in the desktop Nav (see Nav.tsx) — visible
 * from any page. Hydration-safe: the initial <html> class is set by the
 * inline script in layout.tsx BEFORE React mounts, so we just mirror it.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(getInitialTheme());
    setMounted(true);
    // The command menu can switch the theme too; keep the icon in step.
    const onTheme = (event: Event) => setTheme((event as CustomEvent<Theme>).detail);
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, []);

  function toggle() {
    // Cross-fades the page where view transitions exist; swaps elsewhere.
    switchTheme(theme === "dark" ? "light" : "dark");
  }

  if (!mounted) {
    // Render an empty spacer to avoid layout shift + SSR mismatch.
    return <span className={`inline-block w-11 h-11 ${className}`} aria-hidden />;
  }

  const isLight = theme === "light";
  return (
    <button
      onClick={toggle}
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      aria-pressed={isLight}
      title={isLight ? "Switch to dark mode" : "Switch to light mode"}
      className={`w-11 h-11 grid place-items-center rounded-lg border border-outline-subtle bg-surface-raised text-ink-secondary hover:text-ink-primary hover:border-outline-strong transition-colors ${className}`}
    >
      {isLight ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

function MoonIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path
        d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}
function SunIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10 1.4 1.4M5.6 18.4 7 17m10-10 1.4-1.4"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"
      />
    </svg>
  );
}
