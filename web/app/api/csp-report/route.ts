/**
 * Collects Content-Security-Policy violation reports (csp.config.js).
 *
 * The policy ships report-only first; these lines in the Vercel logs are how
 * we learn whether anything legitimate would be blocked before enforcing it.
 * Search the logs for "[csp-report]".
 *
 * Unauthenticated by necessity (browsers send reports without credentials),
 * so the body is size-capped, parsed to a short fixed shape that drops query
 * strings and script samples (lib/cspReport.ts), and logging is throttled per
 * instance so a flood cannot bury the logs.
 */
import { parseCspReports } from "@/lib/cspReport";

export const dynamic = "force-dynamic";

const MAX_BODY_CHARS = 16_000;
const MAX_LINES_PER_MINUTE = 120;
let windowStart = 0;
let linesInWindow = 0;

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BODY_CHARS) return new Response(null, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY_CHARS) return new Response(null, { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }

  const now = Date.now();
  if (now - windowStart > 60_000) {
    windowStart = now;
    linesInWindow = 0;
  }
  for (const v of parseCspReports(body)) {
    if (linesInWindow >= MAX_LINES_PER_MINUTE) break;
    linesInWindow += 1;
    console.warn("[csp-report]", JSON.stringify(v));
  }
  return new Response(null, { status: 204 });
}
