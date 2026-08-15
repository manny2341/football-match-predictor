"use client";

import { useEffect, useState } from "react";
import { TIERS } from "@/lib/tiers";
import { authHeader } from "@/lib/supabase";

/**
 * The signed-in reader's plan, resolved from /me.
 *
 * This exists because establishing the tier is the single most repeated piece
 * of logic in the app — ten call sites were each doing their own bare `fetch`
 * with their own error handling — and because getting it wrong has a
 * consistent, expensive failure mode.
 *
 * Railway cold-starts take 10-15s. A single un-retried request times out, the
 * caller falls back to whatever default it has, and every such default is
 * "waitlist". The result is that a Diamond member who pays ₦10,000/mo is shown
 * the free tier: three picks a day and an upgrade prompt for the plan they
 * already own. That has now happened on /picks, on /me's own consumers, and
 * on the landing page hero stat.
 *
 * So the contract here is deliberately narrow:
 *   - retry once on a shorter budget before giving up (15s, then 8s)
 *   - a failed lookup reports `failed`, it NEVER reports a tier
 *   - callers must treat `tier === null` as "unknown", not as "free"
 *
 * A request that fails must not cost the user something they paid for.
 */

const VALID_TIERS = ["waitlist", "free", "silver", "gold", "diamond"] as const;

export interface TierState {
  /** null while loading, or when the lookup could not be completed. */
  tier: string | null;
  label: string | null;
  /** Picks/day this tier is entitled to. null when the tier is unknown. */
  limit: number | null;
  /** True once both attempts failed. Show "couldn't confirm", not "free". */
  failed: boolean;
  loading: boolean;
}

/** Entitlement for a tier, read off the pricing catalog so the hero stat and
 *  the pricing card can never disagree. Waitlist gets the free allowance. */
export function limitForTier(tier: string): number | null {
  const key = tier === "waitlist" ? "free" : tier;
  const t = TIERS.find((x) => x.key === key);
  if (!t) return null;
  const n = parseInt(t.picks_per_day, 10);
  return Number.isFinite(n) ? n : null;
}

export function labelForTier(tier: string): string {
  // "waitlist" is not in TIERS, so it fell through to the capitalise fallback
  // and rendered as "Waitlist" — a queue that no longer exists. It grants the
  // free allowance, so it is shown as Free.
  if (tier === "waitlist") return "Free";
  return TIERS.find((t) => t.key === tier)?.label ?? tier.charAt(0).toUpperCase() + tier.slice(1);
}

export function useTier(email: string | undefined): TierState {
  const [state, setState] = useState<TierState>({
    tier: null, label: null, limit: null, failed: false, loading: !!email,
  });

  useEffect(() => {
    if (!email) {
      setState({ tier: null, label: null, limit: null, failed: false, loading: false });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, failed: false }));

    const base = (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app")
      .replace(/\/$/, "");
    const url = `${base}/me?email=${encodeURIComponent(email)}`;

    (async () => {
      // Deliberately a direct fetch, not the shared api helper: that helper
      // short-circuits on an isApiUp() probe and falls back to a bundled file
      // that hardcodes "waitlist". For entitlement, a slow API must mean
      // "wait", never "downgrade them".
      const budgets = [15_000, 8_000, 8_000];
      for (let i = 0; i < budgets.length; i++) {
        // Same backoff as api.ts: the first request from a fresh page load
        // fails on a dropped connection, and an instant retry repeats it.
        if (i > 0) await new Promise((r) => setTimeout(r, 500 * i));
        const ms = budgets[i];
        try {
          const r = await fetch(url, {
            cache: "no-store",
            headers: await authHeader(),
            signal: AbortSignal.timeout(ms),
          });
          if (!r.ok) continue;
          const d = await r.json();
          if (cancelled) return;
          if (!d) continue;
          const raw = (d.tier || "").toString().trim().toLowerCase();
          if (!(VALID_TIERS as readonly string[]).includes(raw)) continue;
          setState({
            tier: raw,
            label: d.tier_label || labelForTier(raw),
            limit: limitForTier(raw),
            failed: false,
            loading: false,
          });
          return;
        } catch { /* retry on the shorter budget */ }
      }
      if (!cancelled) {
        setState({ tier: null, label: null, limit: null, failed: true, loading: false });
      }
    })();

    return () => { cancelled = true; };
  }, [email]);

  return state;
}
