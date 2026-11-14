export type PredictorAllowanceScope = "daily" | "per_league" | "unlimited";

export interface AccountEntitlements {
  version: 1;
  picks: {
    daily_limit: number;
    weekend_daily_limit: number;
  };
  predictor: {
    used_today: number | null;
    daily_limit: number | null;
    scope: PredictorAllowanceScope;
    per_league_limit: number | null;
    exempt_until: string | null;
  };
  coach: {
    used_today: number;
    daily_limit: number;
  };
}

/** Accept only the current server contract. A malformed entitlement response
 * is unknown access, never a reason to silently downgrade a paid member. */
export function accountEntitlements(value: unknown): AccountEntitlements | null {
  if (!value || typeof value !== "object") return null;
  const e = value as Partial<AccountEntitlements>;
  if (e.version !== 1 || !e.picks || !e.predictor || !e.coach) return null;
  if (!Number.isInteger(e.picks.daily_limit) || e.picks.daily_limit < 0) return null;
  if (!Number.isInteger(e.picks.weekend_daily_limit) || e.picks.weekend_daily_limit < 0) return null;
  if (!["daily", "per_league", "unlimited"].includes(e.predictor.scope)) return null;
  if (e.predictor.daily_limit !== null
    && (!Number.isInteger(e.predictor.daily_limit) || e.predictor.daily_limit < 0)) return null;
  if (e.predictor.per_league_limit !== null
    && (!Number.isInteger(e.predictor.per_league_limit) || e.predictor.per_league_limit < 0)) return null;
  if (e.predictor.used_today !== null
    && (!Number.isInteger(e.predictor.used_today) || e.predictor.used_today < 0)) return null;
  if (!Number.isInteger(e.coach.used_today) || e.coach.used_today < 0) return null;
  if (!Number.isInteger(e.coach.daily_limit) || e.coach.daily_limit < 0) return null;
  return e as AccountEntitlements;
}
