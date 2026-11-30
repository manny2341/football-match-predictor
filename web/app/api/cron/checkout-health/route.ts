/**
 * Vercel Cron — hourly payments health check (nigeria/checkout_health.py).
 *
 * Forwards to Railway, which checks the checkout path the way a customer's
 * browser meets it and emails the owner if a customer could not pay.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/checkout_health" });
}
