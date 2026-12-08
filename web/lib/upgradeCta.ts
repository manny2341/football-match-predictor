/**
 * The free-to-paid pitch, in one place.
 *
 * 8 Dec 2026: 369 free accounts, 10 paying. In the 30 days before, 62 free
 * readers ran out of Match Predictor analyses and 26 opened the Silver
 * checkout, but only 11 checkouts were started. Every upgrade prompt that
 * existed sat behind a limit: a reader saw one only after running out, and
 * it said "Upgrade" without saying what they were missing.
 *
 * Every line here is a plan fact read from the live /pricing snapshot or
 * from TIERS: allowances, the founding discount, the Week Pass. Nothing here
 * is a hit rate, a win count or a promise about results (see the no
 * unverified performance claims rule): the Track Record carries those.
 */
import { api } from "@/lib/api";
import { formatNaira, planFrom, weekPassFrom, type PricingSnapshot } from "@/lib/pricing";
import { TIERS } from "@/lib/tiers";

export type UpgradePlacement =
  | "upgrade_bar"
  | "picks_locked"
  | "account_upgrade"
  | "predict_limit";

export interface UpgradePitch {
  /** Which line was shown, for click tracking. */
  id: "weekend" | "founding" | "silver";
  text: string;
  cta: string;
  href: string;
  plan: "week" | "month";
}

const SILVER_WEEKEND = TIERS.find((t) => t.key === "silver")?.weekend_picks_per_day;

/** The day of the week in Lagos, 0 = Sunday. */
export function lagosWeekday(now: Date = new Date()): number {
  const name = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Africa/Lagos" }).format(now);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

/** The calendar date in Lagos, YYYY-MM-DD. Dismissals last until it changes. */
export function lagosDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(now);
}

/**
 * One line for a free reader, or null when the live prices have not arrived.
 * A price is never shown from the offline placeholder.
 *
 * Friday to Sunday it leads with the weekend allowance (the gap is widest
 * then: 20 a day against 3). Midweek it alternates between the founding
 * discount, while that window is open, and what Silver includes.
 */
export function freeUpgradePitch(snap: PricingSnapshot, weekday: number, dayNumber: number): UpgradePitch | null {
  if (snap.available === false) return null;
  const silver = planFrom(snap, "silver");
  const free = planFrom(snap, "free");
  if (!silver || silver.price <= 0) return null;
  const week = weekPassFrom(snap, "silver");
  const monthly = { cta: `Get Silver · ${formatNaira(silver.price)}/mo`, href: "/subscribe/silver", plan: "month" as const };
  const trial = week
    ? { cta: `Try ${week.days} days · ${formatNaira(week.price)}`, href: "/subscribe/silver?plan=week", plan: "week" as const }
    : monthly;

  const weekend = weekday === 5 || weekday === 6 || weekday === 0;
  if (weekend && SILVER_WEEKEND && SILVER_WEEKEND > free.picks_per_day) {
    return {
      id: "weekend",
      text: `This weekend Silver gets ${SILVER_WEEKEND} picks a day. Free gets ${free.picks_per_day}.`,
      ...trial,
    };
  }
  if (snap.founding_open && silver.discounted && silver.list_price > silver.price && dayNumber % 2 === 0) {
    return {
      id: "founding",
      text: `Founding price: Silver at ${formatNaira(silver.price)}/mo, ${silver.discount_pct}% off the ${formatNaira(silver.list_price)} list price, and it stays yours while you stay subscribed.`,
      ...monthly,
    };
  }
  return {
    id: "silver",
    text: `Silver: ${silver.picks_per_day} picks a day, every market including combos, and both acca builders. Free gets ${free.picks_per_day}.`,
    ...trial,
  };
}

/**
 * Records an upgrade click two ways: Vercel Analytics for the funnel chart,
 * and a first-party cta_click row so a placement can be joined to the
 * checkout it led to (paystack_checkout_initiated) for the same account.
 */
export function trackUpgradeClick(args: {
  placement: UpgradePlacement;
  plan: "week" | "month";
  tier?: string;
  pitch?: string;
  email?: string | null;
}): void {
  const data = { action: "upgrade", placement: args.placement, plan: args.plan, tier: args.tier ?? "silver", pitch: args.pitch ?? null };
  void import("@vercel/analytics").then((m) => m.track("upgrade_cta_click", {
    placement: data.placement, plan: data.plan, tier: data.tier, pitch: data.pitch ?? "",
  })).catch(() => {});
  void api.event({
    ...(args.email ? { email: args.email } : {}),
    event_type: "cta_click",
    event_data: JSON.stringify(data),
  });
}
