/**
 * Tiny theme helper — persists the user's dark/light choice in localStorage
 * and applies the corresponding class to <html>. Falls back to the OS
 * preference on first load.
 */

export type Theme = "dark" | "light";

const STORAGE_KEY = "bankerai_theme";

export function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch { /* ignore */ }
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

/** True only when the user has explicitly chosen — not merely followed the OS. */
export function hasManualOverride(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === "dark" || v === "light";
  } catch {
    return false;
  }
}

/**
 * `persist` defaults to true because the only caller is the toggle, and a
 * manual choice must stick. Applying the OS preference must pass
 * `persist: false` — writing it would record a preference the user never
 * expressed and permanently detach them from their system setting.
 */
export function applyTheme(theme: Theme, opts: { persist?: boolean } = {}) {
  if (typeof document === "undefined") return;
  const html = document.documentElement;
  if (theme === "light") html.classList.add("light");
  else                   html.classList.remove("light");
  if (opts.persist ?? true) {
    try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* ignore */ }
  }
}

/** Drop the manual override and fall back to following the OS. */
export function clearOverride() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}

/**
 * Follow the OS while no manual override exists. Without this the app only
 * read prefers-color-scheme once at boot, so switching your Mac to light at
 * sunset did nothing until a reload.
 *
 * Returns an unsubscribe function.
 */
export function watchSystemTheme(onChange: (t: Theme) => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  const handler = (e: MediaQueryListEvent) => {
    if (hasManualOverride()) return;      // user's choice wins
    const next: Theme = e.matches ? "light" : "dark";
    applyTheme(next, { persist: false });
    onChange(next);
  };
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener("change", handler);
}

/** Inline script that runs before hydration to avoid a dark→light flash. */
export const THEME_INIT_SCRIPT = `
(function () {
  try {
    var saved = localStorage.getItem("${STORAGE_KEY}");
    var prefLight = window.matchMedia("(prefers-color-scheme: light)").matches;
    var theme = saved === "light" || saved === "dark" ? saved : (prefLight ? "light" : "dark");
    if (theme === "light") document.documentElement.classList.add("light");
  } catch (e) {}
})();
`.trim();
