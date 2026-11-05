"use client";
/**
 * Live prices for client components.
 *
 * Split from lib/pricing.ts because that module is imported by server
 * components (the pricing page renders on the server), and a file containing
 * useEffect cannot be: Next refuses the import for the whole module, not just
 * the hook. Types and formatters stay shared; only the React surface lives
 * here.
 */
import {
  UNAVAILABLE_SNAPSHOT, API_BASE, formatMonthly, planFrom,
  type PlanId, type PricingSnapshot,
} from "@/lib/pricing";
import { useSWR } from "@/lib/useSWR";

async function fetchPricing(): Promise<PricingSnapshot> {
  const r = await fetch(`${API_BASE}/pricing`, { cache: "no-store" });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as PricingSnapshot;
}

/**
 * Returns a shape-preserving unavailable state until the first snapshot
 * arrives. Consumers must not display its placeholder amounts until
 * `available !== false`.
 *
 * Stale-while-revalidate (lib/useSWR): every upsell on the page shares one
 * request and one cached snapshot, refreshed after five minutes or when the
 * tab comes back into focus. It used to cache the first answer for the life
 * of the tab, including a failure, so one dropped request left every price
 * reading "See current price" until a reload.
 */
export function usePricing(initial?: PricingSnapshot | null): PricingSnapshot {
  const { data } = useSWR("pricing", fetchPricing, { maxAge: 5 * 60_000 });
  // A server-fetched snapshot (the homepage seeds one) is shown until the
  // live read lands, so the first paint carries real prices instead of
  // "Price unavailable". An unavailable seed is no better than none.
  if (data) return data;
  return initial && initial.available !== false ? initial : UNAVAILABLE_SNAPSHOT;
}

/** Monthly price for one plan, live. The common case in upsell copy. */
export function usePlanPrice(id: PlanId): string {
  const pricing = usePricing();
  return pricing.available === false
    ? "See current price"
    : formatMonthly(planFrom(pricing, id).price);
}
