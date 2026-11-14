/**
 * Vercel Cron endpoint — the daily WhatsApp Community drop.
 *
 * Fires 08:05 UTC (09:05 Lagos), after the 03:00 refresh has committed the
 * day's slate. Forwards to Railway's /admin/whatsapp_drop, which emails the
 * owner today's free picks and yesterday's results with a one-tap WhatsApp
 * share link. WhatsApp's API cannot post into a Community itself.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/whatsapp_drop" });
}
