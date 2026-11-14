/**
 * Vercel Cron — Silver+ weekly review, Mondays 07:00 UTC (08:00 Lagos).
 *
 * Forwards to Railway, which emails each opted-in member a graded summary of
 * the picks they saved and the bets they logged over the past Mon–Sun week.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/send_weekly_reviews" });
}
