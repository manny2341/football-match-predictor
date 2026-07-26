/**
 * Vercel Cron endpoint — daily renewal reminders for USDT tier users.
 *
 * Fires 08:00 UTC every day. Forwards to Railway's
 * /admin/send_renewal_reminders which emails users whose tier_expires_at
 * falls in 6-8 days from now. Paystack subs auto-renew so they're skipped.
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET || "";
  const adminToken = process.env.ADMIN_TOKEN || "";
  const apiUrl     = process.env.NEXT_PUBLIC_API_URL || "";

  if (!cronSecret || !adminToken || !apiUrl) {
    return NextResponse.json(
      { ok: false, error: "cron env vars missing" },
      { status: 500 },
    );
  }

  const authHeader = request.headers.get("authorization") || "";
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  }

  try {
    const resp = await fetch(
      `${apiUrl.replace(/\/$/, "")}/admin/send_renewal_reminders`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
        },
        signal: AbortSignal.timeout(25_000),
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
