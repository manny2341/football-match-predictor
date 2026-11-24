/**
 * Daily data-retention schedule (nigeria/data_retention.py): clears legacy
 * contact fields, strips emails from analytics older than 13 months, deletes
 * feedback older than 24 months and payment records older than 7 years, and
 * warns then deletes unpaid accounts unused for 24 months. The API defaults
 * to a dry run, so this route says dry_run=false explicitly.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  return proxyCronRequest(request, {
    upstreamPath: "/admin/run_data_retention",
    query: new URLSearchParams({ dry_run: "false" }),
  });
}
