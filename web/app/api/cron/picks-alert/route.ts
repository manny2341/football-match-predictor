/**
 * Vercel Cron — Gold+ early pick alert, 05:30 UTC (06:30 Lagos).
 *
 * After the 03:00 refresh commits the slate and the 03:30 expiry sweep, and
 * before the 09:05 free WhatsApp drop. Forwards to Railway, which emails
 * opted-in Gold and Diamond members the top of their own picks list.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/send_picks_alerts" });
}
