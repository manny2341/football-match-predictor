/**
 * Extract a personal bookmaker slip from an image.
 *
 * The image is processed in memory and is never written to BankerAI storage.
 * Extraction is only the first step: the client requires the member to review
 * every field before showing a combined price-implied chance. Extracted legs
 * are personal data and never enter picks_history or the Track Record.
 */
import { generateObject } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { checkAndIncrementQuota } from "@/lib/quota";
import { serverAccessToken } from "@/lib/supabaseServer";
import { MultipartBodyTooLargeError, parseBoundedMultipart } from "@/lib/boundedMultipart";
import { sniffImageType } from "@/lib/imageSignature";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 256_000;
const SUPPORTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const leagueCodes = [
  "ARG", "AUT", "B1", "BRA", "D1", "D2", "DNK", "E0", "E1", "E2", "E3", "EC",
  "F1", "F2", "FIN", "I1", "I2", "JPN", "MEX", "MLS", "N1", "NOR", "P1", "POL",
  "ROU", "RUS", "SC0", "SC1", "SC2", "SC3", "SP1", "SP2", "SWE", "SWZ", "T1",
  "UCL", "UEL", "UECL", "NATIONS", "WCQ", "AFCON", "AFCONQ",
] as const;

const scanSchema = z.object({
  bookmaker: z.enum(["Bet9ja", "BetKing", "SportyBet", "1xBet", "Other", "Unknown"]),
  reference: z.string().max(120).nullable(),
  legs: z.array(z.object({
    league_name: z.string().max(120).nullable(),
    league_code: z.enum(leagueCodes).nullable(),
    kickoff: z.string().max(80).nullable(),
    home: z.string().max(120),
    away: z.string().max(120),
    market: z.string().max(120),
    selection: z.string().max(180),
    odds: z.number().min(1.01).max(10_000).nullable(),
    confidence: z.number().min(0).max(1),
  })).max(30),
  warnings: z.array(z.string().max(240)).max(10),
});

export async function POST(req: Request) {
  const accessToken = await serverAccessToken();
  if (!accessToken) {
    return Response.json({ error: "login_required", message: "Sign in to scan a slip." }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await parseBoundedMultipart(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof MultipartBodyTooLargeError) {
      return Response.json({ error: "image_too_large", limit_mb: 4 }, { status: 413 });
    }
    return Response.json({ error: "invalid_form" }, { status: 400 });
  }
  const image = form.get("image");
  const email = typeof form.get("email") === "string" ? String(form.get("email")) : "";
  if (!(image instanceof Blob) || image.size === 0) {
    return Response.json({ error: "no_image", message: "Choose a bet-slip screenshot." }, { status: 400 });
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return Response.json({ error: "image_too_large", limit_mb: 4 }, { status: 413 });
  }
  if (!SUPPORTED_TYPES.has(image.type.toLowerCase())) {
    return Response.json(
      { error: "unsupported_image_type", message: "Use a JPG, PNG or WebP screenshot." },
      { status: 415 },
    );
  }
  // The declared type is the browser's claim; the first bytes are the file.
  // Checked before the quota, so a mislabelled file costs no allowance.
  const bytes = new Uint8Array(await image.arrayBuffer());
  const sniffed = sniffImageType(bytes);
  if (!sniffed || sniffed !== image.type.toLowerCase()) {
    return Response.json(
      { error: "unsupported_image_type", message: "That file is not a JPG, PNG or WebP image. Use a screenshot." },
      { status: 415 },
    );
  }
  if (!email || email.length > 254) {
    return Response.json({ error: "login_required", message: "Sign in to scan a slip." }, { status: 401 });
  }

  // A scan is part of Match Audit and consumes that existing allowance. This
  // avoids inventing a hidden fourth AI quota or changing any plan limits.
  const quota = await checkAndIncrementQuota(email, "audit_call", accessToken);
  if (quota.error) {
    const authFailure = quota.error === "login_required" || quota.error === "identity_mismatch";
    return Response.json({
      error: authFailure ? "login_required" : "quota_unavailable",
      message: authFailure
        ? "Your session could not be verified. Sign in again."
        : "The scan allowance could not be verified. Try again shortly.",
    }, { status: authFailure ? 401 : 503 });
  }
  if (!quota.ok) {
    const message = quota.tier === "free" || quota.tier === "waitlist"
      ? "Slip scanning is included with Silver, Gold and Diamond Match Audit access."
      : `Daily Match Audit allowance reached (${quota.used}/${quota.limit}). Resets 00:00 UTC.`;
    return Response.json({
      error: "tier_required", message, tier: quota.tier, used: quota.used, limit: quota.limit,
    }, { status: 402 });
  }

  try {
    const { object } = await generateObject({
      model: anthropic("claude-haiku-4-5-20251001"),
      schema: scanSchema,
      system: `Extract football bet-slip data from the supplied screenshot.
Return only text visibly supported by the image. Never invent a team, market,
selection, kickoff or price. Normalise bookmaker names only when the branding
is visible. Use null for a league code unless the competition can be mapped
confidently to the supplied BankerAI code list. Keep home and away in the order
shown by the fixture. A booking reference is optional. If text is cropped,
ambiguous, non-football, or a same-game builder is present, add a short warning.
The output will be reviewed by the user before any calculation.`,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: "Read this personal football bet-slip screenshot." },
          { type: "image", image: bytes, mediaType: sniffed },
        ],
      }],
    });
    if (object.legs.length === 0) {
      return Response.json({
        error: "no_football_legs",
        message: "No readable football selections were found. Try a clearer screenshot showing every leg.",
      }, { status: 422 });
    }
    return Response.json({ ...object, image_retained: false, allowance: { used: quota.used, limit: quota.limit } });
  } catch (error) {
    console.error("[slip-scan] extraction failed:", error instanceof Error ? error.message : String(error));
    return Response.json({
      error: "scan_failed", message: "The screenshot could not be read. Try a clearer image or enter the slip manually.",
    }, { status: 503 });
  }
}
