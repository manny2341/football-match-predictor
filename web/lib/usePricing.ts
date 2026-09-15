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
  FALLBACK_SNAPSHOT, API_BASE, formatMonthly, planFrom,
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
        _cache = FALLBACK_SNAPSHOT;
      } finally {
        _inflight = null;
      }
      return _cache!;
    })();
  }
  return _inflight;
}

/**
 * Returns the founding-window fallback on the first render rather than null,
 * so a button reads "Upgrade to Silver · ₦1,500/mo" immediately instead of
 * flashing an empty price and reflowing. While the window is open that
 * fallback is also the correct answer; once it closes the real snapshot
 * arrives a moment later and corrects it.
 */
export function usePricing(): PricingSnapshot {
  const [snap, setSnap] = useState<PricingSnapshot>(_cache ?? FALLBACK_SNAPSHOT);
  useEffect(() => {
    let cancelled = false;
    loadPricing().then((s) => { if (!cancelled) setSnap(s); });
    return () => { cancelled = true; };
  }, []);
  return snap;
}

/** Monthly price for one plan, live. The common case in upsell copy. */
export function usePlanPrice(id: PlanId): string {
  return formatMonthly(planFrom(usePricing(), id).price);
}
