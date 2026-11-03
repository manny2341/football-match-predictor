/**
 * Pricing for the browser — display only.
 *
 * There is deliberately no price table in this file. The prices live in
 * nigeria/pricing.py because that is the module that decides what Paystack is
 * told to charge, and a second copy here would be free to drift from it: the
 * page would advertise one number while checkout billed another, and the
 * mismatch would surface as a customer complaint rather than a failing build.
 *
 * So the server sends a snapshot and this renders it. `formatNaira` and the
 * types are the only things that live on this side.
 */

export type PlanId = "free" | "silver" | "gold" | "diamond";

export interface PricedPlan {
  id: PlanId;
  name: string;
  list_price: number;
  founding_price: number;
  picks_per_day: number;
  /** What a NEW subscriber pays right now — founding while the window is
   *  open, list afterwards. Never a specific member's grandfathered rate:
   *  this snapshot is public and cached across callers. */
  price: number;
  discounted: boolean;
  discount_pct: number;
  /** Week Pass price right now, or null when this plan has none on sale
   *  (Diamond, Free, or no approved price for the current window). Absent
   *  from the offline fallback on purpose: a pass is never advertised from a
   *  number the server has not just confirmed. */
  week_price?: number | null;
}

/**
 * What GET /pricing returns. Note what is NOT here: the paid-subscriber count
 * and the spots-left figure. The endpoint is unauthenticated and cached, so
 * every field in it is published, and the count is the business's own number —
 * it is served behind the admin token instead.
 */
export interface PricingSnapshot {
  cap: number;
  founding_open: boolean;
  /** How long one Week Pass lasts, from the server. */
  week_pass_days?: number;
  plans: PricedPlan[];
  /** Client-only availability marker. The API omits it, which means live. */
  available?: boolean;
}

export const formatNaira = (n: number) =>
  "₦" + n.toLocaleString("en-NG", { maximumFractionDigits: 0 });

/** The Week Pass offer for a plan, or null when none is on sale or the live
 *  snapshot has not arrived. Every surface asks this one function, so none of
 *  them can show a pass the server would refuse to sell. */
export function weekPassFrom(
  snap: PricingSnapshot, id: PlanId,
): { price: number; days: number } | null {
  if (snap.available === false) return null;
  const plan = snap.plans.find((p) => p.id === id);
  if (!plan || typeof plan.week_price !== "number" || plan.week_price <= 0) return null;
  if (typeof snap.week_pass_days !== "number") return null;
  return { price: plan.week_price, days: snap.week_pass_days };
}

/** Price with the /mo suffix the cards and upsells use. Free has no period. */
export const formatMonthly = (n: number) =>
  n <= 0 ? formatNaira(0) : `${formatNaira(n)}/mo`;

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL
  || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

/**
 * The live snapshot, for server components.
 *
 * Falls back to the founding window rather than throwing. A pricing page that
 * 500s because the API blinked is worse than one showing the prices that are
 * true today — and while the window is open, the fallback IS today's truth.
 * The fallback deliberately cannot invent a spot count, so it reports the cap
 * as fully open and the banner simply shows the cap.
 */
export async function fetchPricing(): Promise<PricingSnapshot> {
  try {
    const r = await fetch(`${API_BASE}/pricing`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) throw new Error(String(r.status));
    return { ...(await r.json()) as PricingSnapshot, available: true };
  } catch {
    return UNAVAILABLE_SNAPSHOT;
  }
}

/** Mirrors nigeria/pricing.py at the founding window. Used only when the API
 *  is unreachable; tests/test_founding_pricing.py owns the real numbers. */
export const FALLBACK_SNAPSHOT: PricingSnapshot = {
  cap: 500,
  founding_open: true,
  plans: [
    { id: "free",    name: "Free",    list_price: 0,     founding_price: 0,     picks_per_day: 3,  price: 0,     discounted: false, discount_pct: 0 },
    { id: "silver",  name: "Silver",  list_price: 3000,  founding_price: 1500,  picks_per_day: 10, price: 1500,  discounted: true,  discount_pct: 50 },
    { id: "gold",    name: "Gold",    list_price: 7000,  founding_price: 3500,  picks_per_day: 25, price: 3500,  discounted: true,  discount_pct: 50 },
    { id: "diamond", name: "Diamond", list_price: 15000, founding_price: 10000, picks_per_day: 40, price: 10000, discounted: true,  discount_pct: 33 },
  ],
};

/** Shape-preserving placeholder for components that render before the live
 * price arrives. Its numbers must never be shown as a current quote. */
export const UNAVAILABLE_SNAPSHOT: PricingSnapshot = {
  ...FALLBACK_SNAPSHOT,
  available: false,
};

export function planFrom(snap: PricingSnapshot, id: PlanId): PricedPlan {
  return snap.plans.find((p) => p.id === id) ?? FALLBACK_SNAPSHOT.plans.find((p) => p.id === id)!;
}

/** USDT pricing and the networks we collect on, for international buyers. */
export type UsdtPricing = {
  networks: string[];
  amounts: Record<string, number>;
};

/**
 * International pricing, read from the API.
 *
 * Deliberately has NO fallback table. A stale copy of a price or a chain in
 * the client is the bug this codebase keeps rediscovering — the pay button,
 * the payment page, the terms and the receipt all carried one. When the API
 * cannot be reached the pricing page simply omits the USDT line rather than
 * quoting a figure or a network it cannot confirm.
 */
export async function fetchUsdtPricing(): Promise<UsdtPricing | null> {
  try {
    const r = await fetch(`${API_BASE}/subscribe/crypto/limits`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    const chains: { coin: string; label?: string; tiers?: Record<string, { amount_usdt?: number; payable?: boolean }> }[] =
      d?.chains ?? [];
    if (!chains.length) return null;
    const amounts: Record<string, number> = {};
    for (const [tier, row] of Object.entries(chains[0].tiers ?? {})) {
      if (typeof row?.amount_usdt === "number") amounts[tier] = row.amount_usdt;
    }
    if (!Object.keys(amounts).length) return null;
    return {
      networks: chains.map((c) => (c.label || c.coin).replace(/^USDT on /, "")),
      amounts,
    };
  } catch {
    return null;
  }
}
