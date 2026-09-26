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
  error?: "login_required" | "identity_mismatch" | "quota_unavailable";
}

/**
 * Check + optionally increment usage. The access token is forwarded to the
 * API so the account whose allowance is consumed is proven, not claimed.
 * This is deliberately fail-closed: an unavailable entitlement service must
 * never turn a paid AI endpoint into anonymous, unmetered access.
 */
export async function checkAndIncrementQuota(
  email: string,
  eventType: "coach_call" | "audit_call" | "transcribe_call",
  accessToken: string,
  increment = true,
): Promise<QuotaResult> {
  if (!accessToken) {
    return { ok: false, used: 0, limit: 0, tier: "unknown", error: "login_required" };
  }
  try {
    const r = await fetch(`${API_BASE}/quota/check`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ email, event_type: eventType, increment }),
      // A short timeout prevents a hung entitlement lookup from pinning the
      // serverless function. The caller surfaces a retryable 503.
      signal: AbortSignal.timeout(4000),
    });
    if (r.status === 401) {
      return { ok: false, used: 0, limit: 0, tier: "unknown", error: "login_required" };
    }
    if (r.status === 403) {
      return { ok: false, used: 0, limit: 0, tier: "unknown", error: "identity_mismatch" };
    }
    if (!r.ok) {
      return { ok: false, used: 0, limit: 0, tier: "unknown", error: "quota_unavailable" };
    }
    return await r.json();
  } catch {
    return { ok: false, used: 0, limit: 0, tier: "unknown", error: "quota_unavailable" };
  }
}
