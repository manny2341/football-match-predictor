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

export function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const html = document.documentElement;
  if (theme === "light") html.classList.add("light");
  else                   html.classList.remove("light");
  try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* ignore */ }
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
