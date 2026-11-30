/**
 * Vercel Cron — results of followed matches, daily 07:30 UTC (08:30 Lagos).
 *
 * Forwards to Railway, which emails each member who pressed "Email me the
 * result" (or switched on every match they check) the score of each followed
 * match now played, beside the model's chances when they checked it.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/send_match_results" });
}
