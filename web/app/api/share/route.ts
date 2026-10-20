import { NextRequest, NextResponse } from "next/server";
import type { Pick, PicksEnvelope } from "@/lib/api";
import {
  decodePickToken,
  encodePickToToken,
  pickToSharePick,
  type SharePick,
} from "@/lib/shareLink";
import { signPickToken } from "@/lib/shareSignature";
import { matchesPublishedPick } from "@/lib/shareIdentity";

export const dynamic = "force-dynamic";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL
  || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

function samePick(candidate: SharePick, source: Pick): boolean {
  try {
    const canonical = pickToSharePick(source);
    return matchesPublishedPick(candidate, canonical);
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  let token: unknown;
  try {
    const body = await request.json() as { token?: unknown };
    token = body.token;
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  if (typeof token !== "string") {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const candidate = decodePickToken(token);
  if (!candidate) {
    return NextResponse.json({ error: "invalid_pick" }, { status: 422 });
  }

  const authorization = request.headers.get("authorization");
  const forwardedAuthorization = authorization
    && authorization.length <= 4096
    && /^Bearer [A-Za-z0-9._~-]+$/.test(authorization)
      ? authorization : null;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/picks?mode=upcoming&n=1000`, {
      headers: {
        "Content-Type": "application/json",
        ...(forwardedAuthorization ? { Authorization: forwardedAuthorization } : {}),
      },
      cache: "no-store",
      // Railway cold starts regularly exceed five seconds. The Picks page
      // already gives authenticated reads 15 seconds; sharing the same
      // accountable row should not fail merely because this server-to-server
      // verification used a much shorter budget.
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return NextResponse.json({ error: "verification_unavailable" }, { status: 503 });
  }
  if (!response.ok) {
    return NextResponse.json({ error: "verification_unavailable" }, { status: 503 });
  }

  let rows: Pick[];
  try {
    const payload = await response.json() as Pick[] | PicksEnvelope;
    rows = Array.isArray(payload) ? payload : Array.isArray(payload.picks) ? payload.picks : [];
  } catch {
    return NextResponse.json({ error: "verification_unavailable" }, { status: 503 });
  }
  const match = rows.find((row) => samePick(candidate, row));
  if (!match) {
    return NextResponse.json({ error: "pick_not_available" }, { status: 422 });
  }

  const canonicalToken = encodePickToToken(match);
  const signed = await signPickToken(canonicalToken);
  if (!signed) {
    return NextResponse.json({ error: "share_not_configured" }, { status: 503 });
  }
  return NextResponse.json(
    { path: `/p/${signed}` },
    { headers: { "Cache-Control": "no-store" } },
  );
}
