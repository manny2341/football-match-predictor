/**
 * Daily day-one "finish signing up" reminder (nigeria/finish_signup.py): one
 * email, ever, to someone who asked for a sign-in code 24 to 72 hours ago and
 * never entered it. The API defaults to a dry run, so this route says
 * dry_run=false explicitly.
 */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  return proxyCronRequest(request, {
    upstreamPath: "/admin/send_finish_signup_reminders",
    query: new URLSearchParams({ dry_run: "false" }),
  });
}
