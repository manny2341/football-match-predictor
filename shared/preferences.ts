import type { MarketPreference } from "./markets";

export type RiskTolerance = "safe" | "balanced" | "aggressive";
export type PreferenceMarket = MarketPreference;

export interface UserPreferences {
  risk_tolerance: RiskTolerance;
  favourite_leagues: string[];
  favourite_teams: string[];
  preferred_markets: PreferenceMarket[];
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  risk_tolerance: "balanced",
  favourite_leagues: [],
  favourite_teams: [],
  preferred_markets: ["1x2", "double_chance", "btts", "over_under", "handicap"],
};

const RISK_VALUES: readonly RiskTolerance[] = ["safe", "balanced", "aggressive"];
const MARKET_VALUES: readonly PreferenceMarket[] = [
  "1x2",
  "double_chance",
  "btts",
  "over_under",
  "handicap",
  "correct_score",
  "accumulators",
];

function uniqueStrings(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean),
  )].slice(0, max);
}

/** One strict preference contract for every BankerAI client. */
export function normaliseUserPreferences(value: unknown): UserPreferences {
  const raw = value && typeof value === "object"
    ? value as Partial<UserPreferences>
    : {};
  const risk = RISK_VALUES.includes(raw.risk_tolerance as RiskTolerance)
    ? raw.risk_tolerance as RiskTolerance
    : DEFAULT_PREFERENCES.risk_tolerance;
  const marketsProvided = Array.isArray(raw.preferred_markets);
  const markets = uniqueStrings(raw.preferred_markets, MARKET_VALUES.length)
    .filter((item): item is PreferenceMarket => MARKET_VALUES.includes(item as PreferenceMarket));

  return {
    risk_tolerance: risk,
    favourite_leagues: uniqueStrings(raw.favourite_leagues, 50),
    favourite_teams: uniqueStrings(raw.favourite_teams, 100),
    preferred_markets: marketsProvided
      ? markets
      : [...DEFAULT_PREFERENCES.preferred_markets],
  };
}

export const RISK_BANDS: Record<
  RiskTolerance,
  { min: number; max: number; label: string; desc: string }
> = {
  safe: {
    min: 0.71,
    max: 1.00,
    label: "Safe",
    desc: "Odds 1.10–1.40 · high-probability bankers for accas",
  },
  balanced: {
    min: 0.45,
    max: 0.75,
    label: "Balanced",
    desc: "Odds 1.40–2.20 · solid winners + main-market picks",
  },
  aggressive: {
    min: 0.17,
    max: 0.50,
    label: "Aggressive",
    desc: "Odds 2.00–6.00 · correct scores, draws, long-shot value",
  },
};
