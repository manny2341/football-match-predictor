/**
 * Vercel Cron endpoint — daily renewal reminders for USDT tier users.
 *
 * Fires 08:00 UTC every day. Forwards to Railway's
 * /admin/send_renewal_reminders which emails users whose tier_expires_at
 * falls in 6-8 days from now. Paystack subs auto-renew so they're skipped.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/send_renewal_reminders" });
}
