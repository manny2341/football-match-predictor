/**
 * Tier catalog — labels, allowances and feature copy.
 *
 * price_naira / price_display are NOT the authority and must not be used to
 * decide what anyone pays. Prices now depend on the live paid-subscriber
 * count (founding-member pricing closes at 500), which only the server can
 * know, so the real numbers come from GET /pricing via lib/pricing.ts. The
 * values here are the founding-window fallback used before that request
 * resolves — correct while the window is open, and replaced the moment the
 * snapshot arrives.
 *
 * nigeria/pricing.py is the source of truth for every amount that is charged.
 */

export type Tier = "free" | "silver" | "gold" | "diamond";
export type PredictorAllowanceScope = "daily" | "per_league" | "unlimited";

export interface TierConfig {
  key: Tier;
  label: string;
  price_naira: number;
  price_display: string;
  picks_per_day: string;
  /** Saturday and Sunday allowance, per match day. Mirrors
   *  weekend_picks_per_day in nigeria/config.py; absent = same as weekdays. */
  weekend_picks_per_day?: number;
  /** Predictions a day on the interactive predictor. Deliberately separate
   *  from picks_per_day: /picks and /predict are different products with
   *  different allowances.
   *  Mirrors predicts_per_day in nigeria/config.py. */
  predicts_per_day: number | null;
  predicts_scope: PredictorAllowanceScope;
  features: string[];
  featured?: boolean;
}

/**
 * Predictions a day before an account exists.
 *
 * Mirrors ANONYMOUS_PREDICTS_PER_DAY in nigeria/config.py. The server is the
 * authority — it enforces the limit and reports the real figure back on every
 * /predict response — so this exists only for copy rendered BEFORE any call is
 * made, such as the predictor's "2 free, no account needed" line. Keep the two
 * in step; where they disagree, the server wins.
 */
export const ANONYMOUS_PREDICTS_PER_DAY = 2;

export const TIERS: TierConfig[] = [
  {
    key: "free",
    label: "Free",
    price_naira: 0,
    price_display: "₦0",
    picks_per_day: "3 picks/day",
    predicts_per_day: 5,
    predicts_scope: "daily",
    // "3 daily picks" repeated the badge above the list on every Free card,
    // and "Basic dashboard" said nothing. Same shape as the paid cards now.
    features: [
      "5 Match Predictor analyses/day",
      "Full public track record",
      "Bet Tracker — log your own bets, settled for you",
      "Save picks to your account",
    ],
  },
  {
    key: "silver",
    label: "Silver",
    price_naira: 1500,
    price_display: "₦1,500/mo",
    picks_per_day: "10 picks/day",
    weekend_picks_per_day: 20,
    predicts_per_day: 20,
    predicts_scope: "daily",
    features: [
      "20 picks a day on Saturdays and Sundays",
      "Quick Build + Build Your Own accumulators (up to 10 legs)",
      "20 Match Predictor analyses/day",
      // Combos are the markets Nigerian punters play most and are paid-only
      // (COMBO_MARKET_KEYS in api/main.py), so they are named, not implied.
      "All markets, including combos: 1 & GG, double chance & goals, team goals",
      "AI Coach — 10 questions/day, typed or spoken",
      "Match audit — 5/day",
      "Weekly review email: your saved picks and logged bets, graded",
      "No ads",
    ],
  },
  {
    key: "gold",
    label: "Gold",
    price_naira: 3500,
    price_display: "₦3,500/mo",
    picks_per_day: "25 picks/day",
    weekend_picks_per_day: 50,
    predicts_per_day: 60,
    predicts_scope: "daily",
    features: [
      "50 picks a day on Saturdays and Sundays",
      "AI Coach — 30 questions/day, typed or spoken",
      "60 Match Predictor analyses/day",
      "Match audit — 20/day",
      "Early pick alert by email, about 06:30 Lagos time",
      "Prediction history",
      "Correlation-adjusted hit chance",
    ],
    featured: true,
  },
  {
    key: "diamond",
    label: "Diamond",
    price_naira: 10000,
    price_display: "₦10,000/mo",
    // Must match TIER_PICK_LIMIT["diamond"] in api/main.py — limitForTier()
    // parses this string, so it is what the whole UI believes.
    picks_per_day: "40 picks/day",
    weekend_picks_per_day: 80,
    predicts_per_day: null,
    predicts_scope: "unlimited",
    features: [
      // "Everything above" was here. The pricing page states the inheritance
      // once per card ("Everything in Gold, plus:"), so listing it again as a
      // feature read as a duplicate. Emoji removed for the same reason the
      // nav icons were: it renders differently on every platform.
      "80 picks a day on Saturdays and Sundays",
      "Diamond Accumulator Lab — compare and adjust advanced slips",
      "Unlimited Match Predictor analyses",
      "Top 5 daily report",
      "Correct-score breakdown: every score to 5–5, top 10 with fair odds, exact total goals",
      "AI Coach — 110 questions/day, typed or spoken",
      "Match audit — 100/day",
    ],
  },
];

/** Free-account predictor allowance, for copy rendered before the server has
 *  reported its own figure. Derived, so raising it in one place moves the UI. */
export const FREE_PREDICTS_PER_DAY =
  TIERS.find((t) => t.key === "free")!.predicts_per_day ?? 0;

/** Public AI-pick allowance. The commitment proxy uses this same value as a
 * fail-closed guard so a malformed backend response cannot expose a paid
 * slate through the anonymous proof. */
export const FREE_PICKS_PER_DAY = Number.parseInt(
  TIERS.find((t) => t.key === "free")!.picks_per_day,
  10,
);

/** Each paid tier includes everything below it. Said once per card, on
 *  /pricing and the homepage alike, so the two cannot drift. */
export const TIER_INCLUDES: Record<Tier, string | null> = {
  free: null,
  silver: "Everything in Free, plus:",
  gold: "Everything in Silver, plus:",
  diamond: "Everything in Gold, plus:",
};

export function tierByKey(key: string): TierConfig | undefined {
  return TIERS.find((t) => t.key === key);
}

/** The picks allowance as one phrase, weekend included: "40 picks/day · 80
 *  on Sat & Sun". Use this wherever a plan's allowance is stated; the bare
 *  picks_per_day string left the account card, checkout and Help saying
 *  "40 picks/day" after weekends were doubled. */
export function formatPickAllowance(tier: TierConfig): string {
  return tier.weekend_picks_per_day && tier.weekend_picks_per_day > parseInt(tier.picks_per_day, 10)
    ? `${tier.picks_per_day} · ${tier.weekend_picks_per_day} on Sat & Sun`
    : tier.picks_per_day;
}

export function formatPredictorAllowance(tier: TierConfig): string {
  if (tier.predicts_scope === "unlimited" || tier.predicts_per_day == null) {
    return "unlimited Match Predictor analyses";
  }
  return tier.predicts_scope === "per_league"
    ? `${tier.predicts_per_day} Match Predictor analyses per league/day`
    : `${tier.predicts_per_day} Match Predictor analyses/day`;
}
