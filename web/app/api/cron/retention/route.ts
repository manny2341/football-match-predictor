/** Daily bounded opt-in customer notification job. */
import { proxyCronRequest } from "@/lib/cronProxy";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  return proxyCronRequest(request, { upstreamPath: "/admin/send_retention_emails" });
}
