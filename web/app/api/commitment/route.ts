import { NextResponse } from "next/server";
import { isPublicCommitment } from "@/lib/publicCommitment";

export const dynamic = "force-dynamic";

const API_BASE = (process.env.API_URL
  || process.env.NEXT_PUBLIC_API_URL
  || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

export async function GET() {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/picks/commitment`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return NextResponse.json(
      { error: "commitment_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!response.ok) {
    return NextResponse.json(
      { error: "commitment_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_commitment" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!isPublicCommitment(payload)) {
    return NextResponse.json(
      { error: "invalid_commitment" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

