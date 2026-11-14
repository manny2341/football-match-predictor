/**
 * User preferences — AsyncStorage-backed for the Expo app.
 * Same shape as the web client so any personalization logic ports cleanly.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MARKET_LABELS } from "../../shared/markets";
import {
  DEFAULT_PREFERENCES,
  normaliseUserPreferences,
  RISK_BANDS,
  type PreferenceMarket,
  type RiskTolerance,
  type UserPreferences,
} from "../../shared/preferences";

export { MARKET_LABELS };
export { RISK_BANDS };
export type { RiskTolerance, UserPreferences };
export type Market = PreferenceMarket;
export const DEFAULT_PREFS = DEFAULT_PREFERENCES;

const KEY = "bankerai_preferences";

export async function loadPreferences(): Promise<UserPreferences> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    return normaliseUserPreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function savePreferences(prefs: Partial<UserPreferences>): Promise<UserPreferences> {
  const merged = normaliseUserPreferences({ ...(await loadPreferences()), ...prefs });
  await AsyncStorage.setItem(KEY, JSON.stringify(merged));
  return merged;
}

export async function hasPreferences(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY)) !== null;
}
