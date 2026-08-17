/**
 * Tier catalog — mirrors nigeria/paystack.py::TIER_*. Keep these in sync
 * whenever prices change.
 */

export type Tier = "free" | "silver" | "gold" | "diamond";

export interface TierConfig {
  key: Tier;
  label: string;
  price_naira: number;
  price_display: string;
  picks_per_day: string;
  features: string[];
  featured?: boolean;
}

export const TIERS: TierConfig[] = [
  {
    key: "free",
    label: "Free",
    price_naira: 0,
    price_display: "₦0",
    picks_per_day: "3 picks/day",
    features: [
      "Community WhatsApp channel",
      "Basic dashboard",
    ],
  },
  {
    key: "silver",
    label: "Silver",
    price_naira: 1500,
    price_display: "₦1,500/mo",
    picks_per_day: "10 picks/day",
    features: [
      "WhatsApp VIP group",
      "All markets",
      "No ads",
    ],
  },
  {
    key: "gold",
    label: "Gold",
    price_naira: 3500,
    price_display: "₦3,500/mo",
    picks_per_day: "25 picks/day",
    features: [
      "Booking codes",
      "Accumulator tips",
      "Odds alerts",
      "Telegram VIP",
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
    features: [
      // "Everything above" was here. The pricing page states the inheritance
      // once per card ("Everything in Gold, plus:"), so listing it again as a
      // feature read as a duplicate. Emoji removed for the same reason the
      // nav icons were: it renders differently on every platform.
      "Dream Payout Builder (₦50k → ₦1M targets · auto leg count)",
      "Monthly 1-on-1",
      "Monthly review credit (below-benchmark months)",
    ],
  },
];

export function tierByKey(key: string): TierConfig | undefined {
  return TIERS.find((t) => t.key === key);
}
