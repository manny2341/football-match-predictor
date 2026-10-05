/**
 * Vercel Cron endpoint — fires the daily picks refresh.
 *
 * Scheduled via vercel.json `crons` (03:00 UTC = 04:00 WAT). Also
 * hittable manually with the CRON_SECRET header for ad-hoc refreshes.
 *
 * Vercel guarantees that scheduled invocations include the
 * `Authorization: Bearer <CRON_SECRET>` header; we verify it here so nothing
 * else can accidentally trigger a heavy backend job.
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;   // Vercel Hobby cap; refresh should finish well within this

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET || "";
  const adminToken = process.env.ADMIN_TOKEN || "";
  const apiUrl     = process.env.NEXT_PUBLIC_API_URL || "";

  if (!cronSecret || !adminToken || !apiUrl) {
    return NextResponse.json(
      { ok: false, error: "cron env vars missing (CRON_SECRET / ADMIN_TOKEN / NEXT_PUBLIC_API_URL)" },
      { status: 500 },
    );
  }

  const authHeader = request.headers.get("authorization") || "";
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  }

  const url = new URL(request.url);
  const only = url.searchParams.get("only") || "both";
  // 20 was below the 25 a Diamond user is shown, and it is 20 across ALL
  // future dates, not per day — so on a busy matchday the committed slate
  // was smaller than what the page displayed. /picks now SERVES this slate,
  // so anything not written here cannot be shown at all.
  const n    = url.searchParams.get("n")    || "80";

  try {
    const resp = await fetch(
      `${apiUrl.replace(/\/$/, "")}/admin/refresh?only=${encodeURIComponent(only)}&n=${encodeURIComponent(n)}&wait=false`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
        },
        // Railway accepts the non-overlapping background job immediately.
        // Keep a timeout for cold starts and network failure, not job runtime.
        signal: AbortSignal.timeout(55_000),
      },
    );
    const body = await resp.json().catch(() => ({}));
    return NextResponse.json(
      { ok: resp.ok, upstream_status: resp.status, ...body },
      { status: resp.ok ? 200 : 502 },
    );
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "upstream call failed" },
      { status: 502 },
    );
  }
}
