import { buildAccumulatorTiers, accumulatorPickKey } from "@/lib/accumulator";
import type { Pick, PicksEnvelope } from "@/lib/api";
import type { RiskTolerance } from "@/lib/preferences";
import { serverAccessToken } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const API_BASE = (process.env.API_URL
  || process.env.NEXT_PUBLIC_API_URL
  || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");
const MAX_BODY_CHARS = 16_000;
const LEG_OPTIONS = new Set([5, 8, 10, 15]);
const APPROACHES = new Set<RiskTolerance>(["safe", "balanced", "aggressive"]);

interface DiamondLabRequest {
  email?: unknown;
  approach?: unknown;
  legs?: unknown;
  allowedPickKeys?: unknown;
}

function validKeys(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 80) return null;
  const keys = value.filter((item): item is string =>
    typeof item === "string" && item.length > 0 && item.length <= 500,
  );
  return keys.length === value.length ? [...new Set(keys)] : null;
}

export async function POST(request: Request) {
  let body: DiamondLabRequest;
  try {
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MAX_BODY_CHARS) {
      return Response.json({ error: "request_too_large" }, { status: 413 });
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY_CHARS) {
      return Response.json({ error: "request_too_large" }, { status: 413 });
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Response.json({ error: "invalid_json" }, { status: 400 });
    }
    body = parsed as DiamondLabRequest;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const approach = body.approach as RiskTolerance;
  const legs = Number(body.legs);
  const allowedPickKeys = validKeys(body.allowedPickKeys);
  if (!email || email.length > 254 || !email.includes("@")) {
    return Response.json({ error: "invalid_email" }, { status: 400 });
  }
  if (!APPROACHES.has(approach) || !LEG_OPTIONS.has(legs) || allowedPickKeys === null) {
    return Response.json({ error: "invalid_options" }, { status: 400 });
  }

  const accessToken = await serverAccessToken();
  if (!accessToken) {
    return Response.json(
      { error: "login_required", message: "Sign in to use the Diamond Accumulator Lab." },
      { status: 401 },
    );
  }

  let response: Response;
  try {
    const query = new URLSearchParams({ mode: "upcoming", email });
    response = await fetch(`${API_BASE}/picks/pool?${query.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(75_000),
    });
  } catch {
    return Response.json(
      { error: "pool_unavailable", message: "The audited picks pool is unavailable. Try again shortly." },
      { status: 503 },
    );
  }

  if (response.status === 401) {
    return Response.json(
      { error: "login_required", message: "Your session could not be verified. Sign in again." },
      { status: 401 },
    );
  }
  if (!response.ok) {
    return Response.json(
      { error: "pool_unavailable", message: "The audited picks pool is unavailable. Try again shortly." },
      { status: 503 },
    );
  }

  let envelope: PicksEnvelope;
  try {
    envelope = await response.json() as PicksEnvelope;
  } catch {
    return Response.json({ error: "invalid_pool" }, { status: 503 });
  }

  // The upstream endpoint derives this tier from the verified bearer token.
  // Client state and the claimed email never grant Diamond access here.
  if (envelope.tier !== "diamond") {
    return Response.json(
      { error: "diamond_required", message: "The Diamond Accumulator Lab is available on Diamond." },
      { status: 403 },
    );
  }

  const allowed = new Set(allowedPickKeys);
  const eligible: Pick[] = Array.isArray(envelope.picks)
    ? envelope.picks.filter((pick) => allowed.has(accumulatorPickKey(pick)))
    : [];
  const tiers = buildAccumulatorTiers(eligible, { num_legs: legs, risk: approach });

  return Response.json({
    approach,
    legs,
    source_count: Array.isArray(envelope.picks) ? envelope.picks.length : 0,
    eligible_count: eligible.length,
    slips: tiers[approach],
  }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
