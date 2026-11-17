/**
 * Vercel Cron — daily IndexNow ping, 04:15 UTC, after the 03:00 refresh.
 *
 * Forwards to Railway, which tells Bing and the other IndexNow engines which
 * pages are new or changed (nigeria/indexnow.py).
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
// The first run sends and records the whole sitemap (~1,800 URLs).
export const maxDuration = 60;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/indexnow_ping", timeoutMs: 55_000 });
}
