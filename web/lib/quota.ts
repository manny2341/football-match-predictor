/**
 * Per-user daily quota enforcement for LLM-backed endpoints.
 *
 * All AI-facing routes (/api/coach, /api/audit, /api/transcribe) share the
 * same check: does this user still have quota left today for their tier?
 * If not, we return 402 BEFORE calling the AI Gateway — saves tokens on
 * abuse and prevents runaway bills.
 *
 * The actual counter lives in Railway's `analytics_events` table so it
 * survives Vercel serverless cold-starts and works across the fleet.
 */

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

export interface QuotaResult {
  ok: boolean;
  used: number;
  limit: number;
  tier: string;
}

/**
 * Check + optionally increment usage. Returns quota status. Non-throwing —
 * on network failure returns `{ok:true}` conservatively so a Railway blip
 * doesn't lock users out (fail-open on infra, fail-closed on real quota).
 */
export async function checkAndIncrementQuota(
  email: string,
  eventType: "coach_call" | "audit_call" | "transcribe_call",
  increment = true,
): Promise<QuotaResult> {
  try {
    const r = await fetch(`${API_BASE}/quota/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, event_type: eventType, increment }),
      // Short timeout — if Railway is down we fail open (don't block users)
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return { ok: true, used: 0, limit: 0, tier: "unknown" };
    return await r.json();
  } catch {
    return { ok: true, used: 0, limit: 0, tier: "unknown" };
  }
}
