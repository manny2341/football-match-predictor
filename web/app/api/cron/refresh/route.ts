/**
 * Vercel Cron endpoint — fires the daily picks refresh.
 *
 * Scheduled via vercel.json `crons` (03:00 UTC = 04:00 WAT). Also
 * hittable manually with the CRON_SECRET header for ad-hoc refreshes.
 *
 * Vercel guarantees that scheduled invocations include the
 * `Authorization: Bearer <CRON_SECRET>` header; we verify it here so nothing
 * else can accidentally trigger a heavy backend job.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;   // Vercel Hobby cap; refresh should finish well within this

export async function GET(request: Request) {
  const url = new URL(request.url);
  const only = url.searchParams.get("only") || "both";
  // 20 was below the 25 a Diamond user is shown, and it is 20 across ALL
  // future dates, not per day — so on a busy matchday the committed slate
  // was smaller than what the page displayed. /picks now SERVES this slate,
  // so anything not written here cannot be shown at all.
  const n = url.searchParams.get("n") || "80";
  const query = new URLSearchParams({ only, n, wait: "false" });

  return proxyCronRequest(request, {
    upstreamPath: "/admin/refresh",
    query,
    // Railway accepts the non-overlapping background job immediately. Keep a
    // timeout for cold starts and network failure, not the job runtime.
    timeoutMs: 55_000,
  });
}
