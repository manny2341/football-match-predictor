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
import { useEffect, useState } from "react";
import {
  UNAVAILABLE_SNAPSHOT, API_BASE, formatMonthly, planFrom,
  type PlanId, type PricingSnapshot,
} from "@/lib/pricing";

/** One in-flight request and one cached snapshot for the whole tab. Several
 *  upsell components mount at once; they should not each hit the API. */
let _cache: PricingSnapshot | null = null;
let _inflight: Promise<PricingSnapshot> | null = null;

async function loadPricing(): Promise<PricingSnapshot> {
  if (_cache) return _cache;
  if (!_inflight) {
    _inflight = (async () => {
      try {
        const r = await fetch(`${API_BASE}/pricing`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        _cache = (await r.json()) as PricingSnapshot;
      } catch {
        _cache = UNAVAILABLE_SNAPSHOT;
      } finally {
        _inflight = null;
      }
      return _cache!;
    })();
  }
  return _inflight;
}

/**
 * Returns a shape-preserving unavailable state on first render. Consumers
 * must not display its placeholder amounts until `available !== false`.
 */
export function usePricing(): PricingSnapshot {
  const [snap, setSnap] = useState<PricingSnapshot>(_cache ?? UNAVAILABLE_SNAPSHOT);
  useEffect(() => {
    let cancelled = false;
    loadPricing().then((s) => { if (!cancelled) setSnap(s); });
    return () => { cancelled = true; };
  }, []);
  return snap;
}

/** Monthly price for one plan, live. The common case in upsell copy. */
export function usePlanPrice(id: PlanId): string {
  const pricing = usePricing();
  return pricing.available === false
    ? "See current price"
    : formatMonthly(planFrom(pricing, id).price);
}
