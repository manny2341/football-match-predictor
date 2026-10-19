/**
 * User preferences. localStorage is the immediate/offline cache; signed-in
 * accounts reconcile this same shape through usePreferences so choices follow
 * the user across devices. Signed-out preferences never leave the device.
 */

export type RiskTolerance = "safe" | "balanced" | "aggressive";
export type Market = "1x2" | "double_chance" | "btts" | "over_under" | "handicap" | "correct_score" | "accumulators";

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
  preferred_markets: ["1x2", "double_chance", "btts", "over_under", "handicap"],
};

const STORAGE_KEY = "bankerai_preferences";

const RISK_VALUES: RiskTolerance[] = ["safe", "balanced", "aggressive"];
const MARKET_VALUES: Market[] = ["1x2", "double_chance", "btts", "over_under", "handicap", "correct_score", "accumulators"];

function strings(value: unknown, max = 100): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string")
    .map((item) => item.trim()).filter(Boolean))].slice(0, max);
}

export function normalisePreferences(value: unknown): UserPreferences {
  const raw = value && typeof value === "object" ? value as Partial<UserPreferences> : {};
  const risk = RISK_VALUES.includes(raw.risk_tolerance as RiskTolerance)
    ? raw.risk_tolerance as RiskTolerance
    : DEFAULT_PREFS.risk_tolerance;
  const marketsProvided = Array.isArray(raw.preferred_markets);
  const markets = strings(raw.preferred_markets, MARKET_VALUES.length)
    .filter((item): item is Market => MARKET_VALUES.includes(item as Market));
  return {
    risk_tolerance: risk,
    favourite_leagues: strings(raw.favourite_leagues, 50),
    favourite_teams: strings(raw.favourite_teams, 100),
    preferred_markets: marketsProvided ? markets : [...DEFAULT_PREFS.preferred_markets],
  };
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
  "1x2":            "Full-time result (1X2)",
  "double_chance":  "Double chance (1X / X2 / 12)",
  "btts":           "Both teams to score (BTTS / GG–NG)",
  "over_under":     "Total goals (Over/Under)",
  "handicap":       "Handicap",
  "correct_score":  "Correct score",
  "accumulators":   "Accumulator suggestions",
};

/** Map the engine's market labels to the preference keys shared by Picks and Accumulator. */
export function preferenceMarket(market: string | undefined): Market | null {
  if (!market) return "1x2";
  const value = market.toLowerCase();
  if (value.includes("1x2")) return "1x2";
  if (value.includes("double chance")) return "double_chance";
  if (value.includes("btts") || value.includes("both teams")) return "btts";
  if (value.includes("over/under") || value.includes("over") || value.includes("under")) return "over_under";
  if (value.includes("handicap") || value.includes("asian")) return "handicap";
  if (value.includes("correct score")) return "correct_score";
  if (value.includes("clean sheet")) return "1x2";
  return null;
}
