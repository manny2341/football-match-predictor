/**
 * User preferences. localStorage is the immediate/offline cache; signed-in
 * accounts reconcile this same shape through usePreferences so choices follow
 * the user across devices. Signed-out preferences never leave the device.
 */
import {
  MARKET_LABELS,
  preferenceMarket,
} from "../../shared/markets";
import {
  DEFAULT_PREFERENCES,
  normaliseUserPreferences,
  RISK_BANDS,
  type PreferenceMarket,
  type RiskTolerance,
  type UserPreferences,
} from "../../shared/preferences";

export { MARKET_LABELS, preferenceMarket };
export { RISK_BANDS };
export type { RiskTolerance, UserPreferences };
export type Market = PreferenceMarket;
export const DEFAULT_PREFS = DEFAULT_PREFERENCES;

const STORAGE_KEY = "bankerai_preferences";

export function normalisePreferences(value: unknown): UserPreferences {
  return normaliseUserPreferences(value);
}

export function loadPreferences(): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return normalisePreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: Partial<UserPreferences>): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  const merged = normalisePreferences({ ...loadPreferences(), ...prefs });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  return merged;
}

export function hasPreferences(): boolean {
  if (typeof window === "undefined") return false;
  try { return localStorage.getItem(STORAGE_KEY) !== null; } catch { return false; }
}
