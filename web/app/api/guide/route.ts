/**
 * BankerAI Guide — free-text answers.
 *
 * Separate from /api/coach on purpose. Coach is hard-gated at Silver+ and
 * returns 402 to everyone below; the Guide exists to help people who have no
 * account at all, so it cannot sit behind that gate. What it reuses is the
 * stack — AI SDK, Vercel AI Gateway, the same Haiku 4.5 model — not the
 * endpoint.
 *
 * Cost control, since anonymous callers have no account to charge or ban:
 *
 *   1. Per-IP daily cap, enforced on Railway (/quota/guide) against a salted
 *      hash of the address. Raw IPs never leave this file.
 *   2. Hard output ceiling and a short input budget — a runaway prompt cannot
 *      turn into a long answer.
 *   3. No tools, no streaming multi-step loop. One turn, one short reply.
 *
 * Grounding: the system prompt is built from HANDBOOK, the same text the
 * /handbook page renders. The model is told to answer only from it and to say
 * so when it cannot. Nothing here can invent a fixture, a price or a result,
 * because none of that data is in the prompt to begin with.
 */
import { generateText } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { createHash } from "crypto";
import { HANDBOOK } from "@/lib/handbook";
import { TIERS } from "@/lib/tiers";
import { SUPPORTED_LEAGUES, TRAINING_MATCHES } from "@/lib/trackRecord";

export const runtime = "nodejs";
export const maxDuration = 20;

const API_BASE =
  (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

/** Long enough for a real question, short enough that nobody smuggles a
 *  document in. Truncated rather than rejected — a chatty user should get an
 *  answer, not an error. */
const MAX_QUESTION_CHARS = 400;
/** The Guide answers in a sentence or three. This is the ceiling, not a goal. */
const MAX_OUTPUT_TOKENS = 320;
/** Only the last few turns are sent. The Guide is not a long conversation and
 *  paying to re-read one would be the easiest way to lose money here. */
const MAX_HISTORY = 4;
const MAX_BODY_CHARS = 8_000;

/**
 * Strip every performance figure out of the reference.
 *
 * Telling the model not to quote a hit rate is not enough when the reference
 * contains one — asked "what is the accumulator?", it faithfully reported
 * "individual picks won 57% of the time" straight out of the handbook, which
 * is a real backtest number and exactly the claim that must never appear in
 * marketing-adjacent copy. A rule the reference contradicts loses.
 *
 * So the numbers are removed before the model can see them. It cannot quote
 * what is not in its context. The qualitative lesson survives — "one wrong leg
 * loses the whole slip", "the compounding is harsher than it looks" — and
 * anyone who wants figures is sent to Track Record, where they are computed
 * from settled picks and carry their sample size.
 *
 * This costs the "85% each land 44% of the time" illustration too. That is a
 * fair price for a guarantee rather than an instruction.
 */
function redactFigures(sentence: string): boolean {
  return !/\d\s?%|\bper cent\b|\b\d+ in \d+\b|\bbacktest\b|\bhit rate\b|\bROI\b/i.test(
    sentence,
  );
}

function knowledge(): string {
  const sections = HANDBOOK.map((s) => {
    const body = s.body
      .flatMap((para) => para.split(/(?<=\.)\s+/))
      .filter(redactFigures)
      .join(" ");
    return `## ${s.title}\n${body}`;
  }).join("\n\n");
  const plans = TIERS.map((t) => `- ${t.label}: ${t.price_display}`).join("\n");
  return `${sections}\n\n## Plans\n${plans}\n\n## Coverage\n${SUPPORTED_LEAGUES} leagues. Models trained on ${TRAINING_MATCHES.toLocaleString()} historical matches.`;
}

const SYSTEM = `You are the BankerAI Guide. You help people understand what BankerAI is and where to find things. You are not a football tipster and not a support agent.

ANSWER ONLY FROM THE REFERENCE BELOW.
If the reference does not contain the answer, say: "I don't have enough information to answer that accurately." Then name what you can help with (Picks, Predict, the Accumulator, the Track Record, plans, or how the platform works). Never guess.

NEVER state or imply any of these, even if asked directly:
- a specific accuracy, hit rate, win rate, ROI or profit figure
- today's fixtures, odds, prices, injuries, results or any live data — you cannot see them
- that a prediction is certain, guaranteed, safe, sure, risk-free, or a "banker"
- that anyone will make money
- that BankerAI is a bookmaker, takes bets, or holds money

If asked whether a team will win: "No prediction is certain. BankerAI gives you model-based insight so you can make your own decision."
If asked for today's picks or odds: say you cannot see live data, and point them to the Picks page.

STYLE
- Two or three short sentences. Never more.
- Plain English. A football fan with no maths should follow it.
- No sales language. No exclamation marks. No emoji.
- Never open with "As an AI" or "Great question".
- End with one concrete next step when there is an obvious one.

WHERE THINGS LIVE (never name a page that is not on this list)
- Picks — today's published predictions: /picks
- Predict — choose a fixture yourself: /predict
- Accumulator — combine several predictions: /accumulator
- Track Record — published history, wins and losses, with the figures: /track-record
- Handbook — the long explanation: /handbook
- Plans — what each plan includes, prices and how to pay: /pricing

Performance questions (accuracy, hit rate, ROI, profit) go to Track Record.
Say the figures are published there with their sample size. Never state one.

REFERENCE
${knowledge()}`;

/** Salted hash of the caller's IP. The salt keeps the digest from being a
 *  reversible lookup of a small address space, and the raw value is never
 *  stored or logged anywhere. */
function ipKey(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  const salt = process.env.GUIDE_IP_SALT || process.env.CRON_SECRET
    || (process.env.NODE_ENV === "production" ? "" : "bankerai-dev-only");
  if (!salt) return null;
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

async function checkQuota(key: string): Promise<{
  ok: boolean; used: number; limit: number; available: boolean;
}> {
  try {
    const r = await fetch(`${API_BASE}/quota/guide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, increment: true }),
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return { ok: false, used: 0, limit: 0, available: false };
    const value = (await r.json()) as { ok: boolean; used: number; limit: number };
    return { ...value, available: true };
  } catch {
    // This is a paid provider call. If metering is down, failing open creates
    // an unbounded anonymous proxy and defeats the entire cost-control layer.
    return { ok: false, used: 0, limit: 0, available: false };
  }
}

export async function POST(req: Request) {
  let body: { question?: string; history?: { role: string; text: string }[] };
  try {
    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_BODY_CHARS) {
      return Response.json({ error: "request_too_large" }, { status: 413 });
    }
    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) {
      return Response.json({ error: "request_too_large" }, { status: 413 });
    }
    body = JSON.parse(raw) as { question?: string; history?: { role: string; text: string }[] };
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const question = (body.question || "").trim().slice(0, MAX_QUESTION_CHARS);
  if (!question) return Response.json({ error: "no_question" }, { status: 400 });

  const key = ipKey(req);
  if (!key) {
    return Response.json(
      { error: "unavailable", message: "The Guide is temporarily unavailable." },
      { status: 503 },
    );
  }
  const quota = await checkQuota(key);
  if (!quota.available) {
    return Response.json(
      { error: "quota_unavailable", message: "The Guide is temporarily unavailable." },
      { status: 503 },
    );
  }
  if (!quota.ok) {
    return Response.json(
      {
        error: "rate_limited",
        message:
          "That's all the questions I can take today. The handbook has the long version of everything I know.",
        used: quota.used,
        limit: quota.limit,
      },
      { status: 429 },
    );
  }

  const history = (body.history || [])
    .slice(-MAX_HISTORY)
    .filter((m) => m.text)
    .map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: m.text.slice(0, MAX_QUESTION_CHARS),
    }));

  try {
    const { text } = await generateText({
      model: anthropic("claude-haiku-4-5-20251001"),
      system: SYSTEM,
      messages: [...history, { role: "user", content: question }],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      temperature: 0.2,
      abortSignal: AbortSignal.timeout(18_000),
    });
    return Response.json({ text: text.trim(), used: quota.used, limit: quota.limit });
  } catch (e) {
    console.error("[guide] generateText failed:", e);
    // Never surface a model error as an answer. The scripted topics still work.
    return Response.json(
      {
        error: "unavailable",
        message:
          "I couldn't reach my notes just then. Try again, or pick one of the topics below.",
      },
      { status: 503 },
    );
  }
}
