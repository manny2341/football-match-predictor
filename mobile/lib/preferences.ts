/**
 * User preferences — AsyncStorage-backed for the Expo app.
 * Same shape as the web client so any personalization logic ports cleanly.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

export type RiskTolerance = "safe" | "balanced" | "aggressive";
export type Market = "1x2" | "double_chance" | "btts" | "over_under" | "handicap" | "correct_score" | "accumulators";

export interface UserPreferences {
  risk_tolerance: RiskTolerance;
  favourite_leagues: string[];
  favourite_teams: string[];
  preferred_markets: Market[];
}

export const DEFAULT_PREFS: UserPreferences = {
  risk_tolerance: "balanced",
  favourite_leagues: [],
  favourite_teams: [],
  preferred_markets: ["1x2", "double_chance", "btts", "over_under", "handicap"],
};

const KEY = "bankerai_preferences";

export async function loadPreferences(): Promise<UserPreferences> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function savePreferences(prefs: Partial<UserPreferences>): Promise<UserPreferences> {
  const merged = { ...(await loadPreferences()), ...prefs };
  await AsyncStorage.setItem(KEY, JSON.stringify(merged));
  return merged;
}

export async function hasPreferences(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY)) !== null;
}

// Odds bands are the inverse of probability:
//   safe        → 1.10–1.40 odds (prob 71–91%)  banker legs for accas
//   balanced    → 1.40–2.20 odds (prob 45–71%)  main-tier winners
//   aggressive  → 2.00–6.00 odds (prob 17–50%)  correct scores + long shots
export const RISK_BANDS: Record<RiskTolerance, { min: number; max: number; label: string; desc: string }> = {
  safe:       { min: 0.71, max: 1.00, label: "Safe",       desc: "Odds 1.10–1.40 · banker legs for accas" },
  balanced:   { min: 0.45, max: 0.75, label: "Balanced",   desc: "Odds 1.40–2.20 · main-tier winners" },
  aggressive: { min: 0.17, max: 0.50, label: "Aggressive", desc: "Odds 2.00–6.00 · correct scores + long shots" },
};

export const MARKET_LABELS: Record<Market, string> = {
  "1x2":            "Full-time result (1X2)",
  "double_chance":  "Double chance (1X / X2 / 12)",
  "btts":           "Both teams to score (BTTS / GG–NG)",
  "over_under":     "Total goals (Over/Under)",
  "handicap":       "Handicap",
  "correct_score":  "Correct score",
  "accumulators":   "Accumulator suggestions",
};
