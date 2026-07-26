/**
 * Voice-note transcription for "Ask the Coach".
 *
 * POST body: multipart form with `audio` = Blob (webm/opus recommended from
 *            MediaRecorder), optional `email`.
 * Response:  { text: string }
 *
 * Uses OpenAI's whisper-1 via the Vercel AI Gateway so we keep single-provider
 * billing + telemetry alongside the Coach's Claude text calls. Whisper handles
 * pidgin / mixed English gracefully — no separate model needed.
 *
 * Tier gating: same as /api/coach — Silver+ only.
 */
import { transcribe } from "ai";
import { gateway } from "@ai-sdk/gateway";
import { checkAndIncrementQuota } from "@/lib/quota";

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "invalid_form" }, { status: 400 });
  }

  const audio = form.get("audio");
  const email = (form.get("email") as string) || undefined;
  if (!audio || !(audio instanceof Blob)) {
    return Response.json({ error: "no_audio" }, { status: 400 });
  }
  if (audio.size === 0) {
    return Response.json({ error: "empty_audio" }, { status: 400 });
  }
  if (audio.size > 15 * 1024 * 1024) {
    return Response.json({ error: "audio_too_large", limit_mb: 15 }, { status: 413 });
  }

  // Tier gating + per-user daily quota — see /lib/quota.ts.
  if (email) {
    const quota = await checkAndIncrementQuota(email, "transcribe_call");
    if (!quota.ok) {
      const msg = quota.tier === "waitlist" || quota.tier === "free"
        ? "Voice input is a Silver+ perk. Upgrade to unlock 10–200 voice notes per day."
        : `Daily transcription quota reached (${quota.used}/${quota.limit} for ${quota.tier}). Resets 00:00 UTC.`;
      return Response.json(
        { error: "tier_required", message: msg, tier: quota.tier,
          used: quota.used, limit: quota.limit },
        { status: 402 },
      );
    }
  }

  try {
    const bytes = new Uint8Array(await audio.arrayBuffer());
    const result = await transcribe({
      model: gateway.transcription("openai/whisper-1"),
      audio: bytes,
    });
    return Response.json({ text: result.text || "" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[transcribe] error:", msg);
    return Response.json({ error: "transcribe_failed", message: msg }, { status: 500 });
  }
}
