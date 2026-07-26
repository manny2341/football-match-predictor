/**
 * User preferences — localStorage-backed so the prototype works without an API,
 * and so anonymous testers can experience personalization immediately.
 *
 * When the FastAPI backend is deployed later, the server persists the same
 * shape into the `users` table (see nigeria/db.py) — nothing else changes.
 */

export type RiskTolerance = "safe" | "balanced" | "aggressive";
export type Market = "1x2" | "btts" | "over_under" | "correct_score" | "accumulators";

export interface UserPreferences {
  risk_tolerance: RiskTolerance;
  favourite_leagues: string[];       // league codes: ["E0", "SP1", …]
  favourite_teams: string[];          // team names
  preferred_markets: Market[];
}

export const DEFAULT_PREFS: UserPreferences = {
  risk_tolerance: "balanced",
  favourite_leagues: [],
  favourite_teams: [],
  preferred_markets: ["1x2", "btts", "over_under"],
};

const STORAGE_KEY = "bankerai_preferences";

export function loadPreferences(): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: Partial<UserPreferences>): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  const merged = { ...loadPreferences(), ...prefs };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  return merged;
}

export function hasPreferences(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(STORAGE_KEY) !== null;
}

// Risk-tolerance → allowed probability band. Odds bands are the inverse:
//   safe        → ~1.10–1.40 odds  (probability 71–91%)   banker legs for accas
//   balanced    → ~1.40–2.20 odds  (probability 45–71%)   main-tier winners
//   aggressive  → ~2.00–6.00 odds  (probability 17–50%)   long-shot value + correct scores
export const RISK_BANDS: Record<RiskTolerance, { min: number; max: number; label: string; desc: string }> = {
  safe:       { min: 0.71, max: 1.00, label: "Safe",       desc: "Odds 1.10–1.40 · high-probability bankers for accas" },
  balanced:   { min: 0.45, max: 0.75, label: "Balanced",   desc: "Odds 1.40–2.20 · solid winners + main-market picks" },
  aggressive: { min: 0.17, max: 0.50, label: "Aggressive", desc: "Odds 2.00–6.00 · correct scores, draws, long-shot value" },
};

// Preferred-markets → human labels
export const MARKET_LABELS: Record<Market, string> = {
  "1x2":            "Match result (1X2)",
  "btts":           "Both teams to score",
  "over_under":     "Over / Under goals",
  "correct_score":  "Correct score",
  "accumulators":   "Accumulator suggestions",
};
