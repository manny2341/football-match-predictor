/**
 * Vercel Cron endpoint — hourly sweep of expired subscriptions.
 *
 * Downgrades any user whose `tier_expires_at` has passed to waitlist tier.
 * Scheduled via vercel.json `crons` (every hour on the hour). Idempotent —
 * safe to invoke repeatedly.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/sweep_expired_subs" });
}
