/**
 * Vercel Cron — Gold+ early pick alert, 05:30 UTC (06:30 Lagos).
 *
 * After the 03:00 refresh commits the slate and the 03:30 expiry sweep, and
 * before the 09:05 free WhatsApp drop. Forwards to Railway, which emails
 * opted-in Gold and Diamond members the top of their own picks list.
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET || "";
  const adminToken = process.env.ADMIN_TOKEN || "";
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
  if (!cronSecret || !adminToken || !apiUrl) {
    return NextResponse.json({ ok: false, error: "cron env vars missing" }, { status: 500 });
  }
  if ((request.headers.get("authorization") || "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  }
  try {
    const response = await fetch(
      `${apiUrl.replace(/\/$/, "")}/admin/send_picks_alerts`,
      {
        method: "POST",
        headers: { "X-Admin-Token": adminToken },
        signal: AbortSignal.timeout(25_000),
      },
    );
    const body = await response.json().catch(() => ({}));
    return NextResponse.json(
      { ok: response.ok, upstream_status: response.status, ...body },
      { status: response.ok ? 200 : 502 },
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "upstream call failed" },
      { status: 502 },
    );
  }
}
