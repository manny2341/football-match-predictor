/**
 * Tiny theme helper. Light is the default for everyone; dark is only ever the
 * reader's own choice, made with the toggle and kept in localStorage.
 *
 * The OS setting is deliberately not consulted. It used to be, which meant a
 * phone in dark mode got the dark site without anyone choosing it, and the
 * owner decided the product's primary face is light.
 */

export type Theme = "dark" | "light";

const STORAGE_KEY = "bankerai_theme";

export function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    if (localStorage.getItem(STORAGE_KEY) === "dark") return "dark";
  } catch { /* ignore */ }
  return "light";
}

/** Apply a theme to <html> and remember it, since only the toggle calls this. */
export function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const html = document.documentElement;
  if (theme === "light") html.classList.add("light");
  else                   html.classList.remove("light");
  try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* ignore */ }
}

/**
 * Inline script that runs before first paint. The server already renders
 * <html class="light">, so this only has to remove it for a saved dark choice,
 * which keeps dark readers from seeing a light flash.
 */
export const THEME_INIT_SCRIPT = `
(function () {
  try {
    if (localStorage.getItem("${STORAGE_KEY}") === "dark") document.documentElement.classList.remove("light");
  } catch (e) {}
})();
`.trim();
