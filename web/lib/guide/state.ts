/**
 * Guide dismissal + first-visit state.
 *
 * Deliberately localStorage, not a cookie and not the database: the Guide's
 * whole point is serving people who have no account yet, and nothing here is
 * worth a network round trip or a row in a table.
 *
 * Two separate keys, because "I closed the panel" and "stop offering this"
 * are different intentions and collapsing them is how a helpful thing turns
 * into an annoying one.
 */

const SEEN_KEY = "bankerai_guide_seen";
const DISMISSED_KEY = "bankerai_guide_dismissed_until";
const RATE_KEY = "bankerai_guide_calls";

/** Skipping hides the invite for a fortnight rather than forever — long
 *  enough to respect the no, short enough that a returning visitor who
 *  actually wants help can find it again without clearing storage. */
const DISMISS_DAYS = 14;

function ls(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // Private mode / storage disabled — degrade, never throw.
  }
}

export function hasSeenGuide(): boolean {
  return ls()?.getItem(SEEN_KEY) === "1";
}

export function markGuideSeen(): void {
  ls()?.setItem(SEEN_KEY, "1");
}

export function isDismissed(): boolean {
  const until = Number(ls()?.getItem(DISMISSED_KEY) || 0);
  return Date.now() < until;
}

export function dismissGuide(): void {
  ls()?.setItem(DISMISSED_KEY, String(Date.now() + DISMISS_DAYS * 86_400_000));
}

/* ------------------------------------------------------------------ *
 * Client-side call counter.
 *
 * NOT a security control — the real per-IP limit is enforced server-side in
 * /api/guide, because anything in the browser can be edited. This exists only
 * so an honest user sees "you've reached today's questions" immediately
 * instead of firing a request that comes back 429.
 * ------------------------------------------------------------------ */

export function localCallsToday(): number {
  try {
    const raw = ls()?.getItem(RATE_KEY);
    if (!raw) return 0;
    const { day, n } = JSON.parse(raw) as { day: string; n: number };
    return day === new Date().toISOString().slice(0, 10) ? n : 0;
  } catch {
    return 0;
  }
}

export function noteCall(): void {
  const day = new Date().toISOString().slice(0, 10);
  try {
    ls()?.setItem(RATE_KEY, JSON.stringify({ day, n: localCallsToday() + 1 }));
  } catch {
    /* storage full or blocked — the server limit still holds */
  }
}
