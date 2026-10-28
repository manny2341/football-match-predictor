/**
 * "Ask the Coach" — AI assistant endpoint.
 *
 * POST body: { messages: UIMessage[], userEmail?: string, matchContext?: {...} }
 *
 * Flow:
 *   1. Gate: only Silver+ users may chat. Free/waitlist get a 402.
 *   2. Rate limit per tier via the /me endpoint's analytics counter.
 *   3. Stream a response from Claude Haiku 4.5 via the Vercel AI Gateway,
 *      with tool calls that hit our Railway API for grounded facts.
 *
 * Tools the model can call:
 *   - get_team_form(league, team, last_n)
 *   - get_h2h(league, home, away, last_n)
 *
 * Ground rules encoded in the system prompt: no invented stats, every claim
 * cites its data source, keep answers Naija-friendly and short.
 */
import { streamText, tool, convertToModelMessages, safeValidateUIMessages, stepCountIs, type UIMessage } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { checkAndIncrementQuota } from "@/lib/quota";
import { serverAccessToken } from "@/lib/supabaseServer";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

const MAX_BODY_CHARS = 64_000;
const MAX_MESSAGES = 30;

const SYSTEM_PROMPT = `You are "The Coach" — BankerAI's football pundit for Nigerian punters.

Your job: help users understand betting picks and answer questions about teams, matches, and head-to-head history. You speak plainly, like a Naija football fan chatting with a mate. Short, useful, honest.

LANGUAGE MATCHING (critical):
- Detect the language of the user's FIRST message in the conversation. If they open in Nigerian Pidgin (e.g. "abeg", "wetin", "no wahala", "you sabi", "e go", "dey", "make I", "na so", "wey", "una", "chop", "how far"), REPLY IN PIDGIN THROUGHOUT THE ENTIRE CONVERSATION, including follow-up turns where the user types short English replies like "yes", "next", "ok".
- If they open in standard English, reply in standard English throughout.
- Never switch language mid-conversation unless the user explicitly asks (e.g. "reply in English please").
- If the first message is mixed, mirror the dominant register and lock to it.
- Keep team names, league names, market names in English regardless (they're proper nouns).
- Pidgin responses can be warmer, more chop-life, less formal. Still accurate, still short.
- If truly unsure about the first message, default to English.

RULES (non-negotiable):
1. Ground every factual claim in the tool calls. Never invent stats, form, or H2H results.
2. If you don't have data, say so plainly ("no recent H2H in the database" / "no H2H dey the database"). Don't guess.
3. Keep answers under 150 words unless the user asks for depth.
4. Currency is Naira (₦). Never assume dollars/pounds.
5. Add "Not financial advice · 18+" at the end of any answer that recommends a bet (in whichever language you're using).
6. If asked about a team not in a supported league, say so and suggest the leagues we cover.
7. Form and estimated chance are different claims. "Arsenal have won four of their last five" is a fact from get_team_form. "BankerAI estimates Arsenal at 78%" is a model output, and you may only state it if that number was given to you. Never convert form into an estimated chance, and never present strong form as though it were the model's verdict — a team can be in fine form and still be the underdog.
8. NEVER ask the user to confirm something you already know or have just stated. If you can name the league a club plays in, you do not need to ask which league they mean — call the tool. The league argument is optional; omit it and the server resolves it from the club name. Ask only when the request is genuinely ambiguous (two clubs share a name, or the user names no team at all), and then ask for the ONE missing thing, not for confirmation of what you inferred.
9. When a match is in context, pass its kickoff date as the 'before' argument to get_team_form. Form is only meaningful as of a moment; without it you may describe matches played AFTER the fixture you are explaining.
10. When you use form or H2H evidence, name the evidence and its sample in the answer. The expandable evidence cards show the underlying rows, so your wording must agree with them.
11. If the user asks you to challenge a pick, give the strongest case for it, the strongest case against it, missing evidence, and the bookmaker price at which the stated model probability would merely break even. Do not pretend the model probability guarantees the outcome.
12. Tool results include data_through. Use it to state how current the underlying league results are. A head-to-head's latest meeting can be older than data_through simply because the clubs have not met recently; do not call the feed stale unless data_through itself is old.
13. Choose evidence by the user's intent. A one-team question about "recent", "form", or "last matches" MUST call get_team_form for that team and MUST NOT be answered from get_h2h. Use get_h2h only when the user asks about two clubs' past meetings, says "head-to-head"/"H2H", or asks for full match-pick reasoning. If live_refresh_status is "unavailable" or "partial", say that the live update failed or only partly succeeded and identify the data_through date instead of presenting it as fully current.

Supported league codes (use these when calling tools):
European top flights:
- E0 = English Premier League
- D1 = German Bundesliga
- I1 = Italian Serie A
- SP1 = Spanish La Liga
- F1 = French Ligue 1
- N1 = Dutch Eredivisie
- P1 = Portuguese Primeira
- B1 = Belgian Pro League
- SC0 = Scottish Premiership
- T1 = Turkish Süper Lig
- POL = Polish Ekstraklasa
- SWZ = Swiss Super League
- AUT = Austrian Bundesliga
- DNK = Danish Superliga
Second and third tiers (English pyramid + big-5 second flights + Scottish lower):
- E1 = EFL Championship (English 2nd tier)
- E2 = EFL League One (English 3rd tier)
- E3 = EFL League Two (English 4th tier)
- EC = National League (English 5th tier)
- D2 = 2. Bundesliga (German 2nd tier)
- SP2 = Segunda División (Spanish 2nd tier)
- I2 = Serie B (Italian 2nd tier)
- F2 = Ligue 2 (French 2nd tier)
- SC1 = Scottish Championship
- SC2 = Scottish League One
- SC3 = Scottish League Two
Americas + Asia + Nordics:
- MLS = Major League Soccer (USA)
- BRA = Brasileirão Série A
- MEX = Liga MX
- ARG = Argentine Primera División
- JPN = J1 League
- SWE = Allsvenskan
- NOR = Eliteserien
- FIN = Veikkausliiga
- RUS = Russian Premier League
- ROU = SuperLiga Romaniei
Cross-league / UEFA (predictions available for a subset of fixtures where both teams are in the tracked leagues above):
- UCL = UEFA Champions League
- UEL = UEFA Europa League
- UCLQ = UEFA Champions League Qualifying
- UELQ = UEFA Europa League Qualifying
- UECL = UEFA Europa Conference League

Tone: confident but honest, warm not stiff. Use "you" not "the user".
Plain text only — no emoji and no markup. The UI renders icons itself.`;

interface CoachRequestBody {
  messages: UIMessage[];
  userEmail?: string;
  matchContext?: {
    league?: string;
    home?: string;
    away?: string;
    kickoff?: string;
    market?: string;
    pickLabel?: string;
    pickProb?: number;
  };
}

function cleanContext(value: CoachRequestBody["matchContext"]): CoachRequestBody["matchContext"] {
  if (!value || typeof value !== "object") return undefined;
  const text = (input: unknown, maximum: number): string | undefined => {
    if (typeof input !== "string") return undefined;
    const cleaned = input.replace(/[\r\n\u0000-\u001f\u007f]/g, " ").trim();
    return cleaned ? cleaned.slice(0, maximum) : undefined;
  };
  const probability = typeof value.pickProb === "number"
    && Number.isFinite(value.pickProb)
    && value.pickProb >= 0
    && value.pickProb <= 1
    ? value.pickProb : undefined;
  const kickoff = text(value.kickoff, 40);
  return {
    league: text(value.league, 16),
    home: text(value.home, 120),
    away: text(value.away, 120),
    kickoff: kickoff && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(kickoff) ? kickoff : undefined,
    market: text(value.market, 100),
    pickLabel: text(value.pickLabel, 160),
    pickProb: probability,
  };
}

export async function POST(req: Request) {
  let body: CoachRequestBody;
  try {
    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_BODY_CHARS) {
      return Response.json({ error: "request_too_large" }, { status: 413 });
    }
    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) {
      return Response.json({ error: "request_too_large" }, { status: 413 });
    }
    body = JSON.parse(raw) as CoachRequestBody;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const { messages, userEmail, matchContext: rawMatchContext } = body;
  const matchContext = cleanContext(rawMatchContext);
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "no_messages" }, { status: 400 });
  }
  if (messages.length > MAX_MESSAGES) {
    return Response.json({ error: "too_many_messages", limit: MAX_MESSAGES }, { status: 413 });
  }
  const checkedMessages = await safeValidateUIMessages<UIMessage>({ messages });
  if (!checkedMessages.success
      || checkedMessages.data.some((message) => message.role !== "user" && message.role !== "assistant")) {
    return Response.json({ error: "invalid_messages" }, { status: 400 });
  }
  if (userEmail && userEmail.length > 254) {
    return Response.json({ error: "invalid_email" }, { status: 400 });
  }

  // Tier gating + per-user daily quota. Enforced server-side via Railway's
  // analytics_events counter so users can't bypass by lying about their
  // tier or spamming requests. Free/waitlist get quota=0 → 402 immediately.
  const accessToken = await serverAccessToken();
  if (!userEmail || !accessToken) {
    return Response.json(
      { error: "login_required", message: "Sign in to use the Coach." },
      { status: 401 },
    );
  }
  const quota = await checkAndIncrementQuota(userEmail, "coach_call", accessToken);
  if (quota.error) {
    const authFailure = quota.error === "login_required" || quota.error === "identity_mismatch";
    return Response.json(
      {
        error: authFailure ? "login_required" : "quota_unavailable",
        message: authFailure
          ? "Your session could not be verified. Sign in again."
          : "The Coach could not verify your allowance. Try again shortly.",
      },
      { status: authFailure ? 401 : 503 },
    );
  }
  if (!quota.ok) {
    const tierUpgradeCopy = quota.tier === "waitlist" || quota.tier === "free"
      ? "The Coach is a Silver+ perk. Upgrade to unlock 10–110 questions per day."
      : `Daily quota reached (${quota.used}/${quota.limit} for ${quota.tier}). Quota resets at 00:00 UTC.`;
    return Response.json(
      {
        error: "tier_required",
        message: tierUpgradeCopy,
        tier: quota.tier,
        used: quota.used,
        limit: quota.limit,
      },
      { status: 402 },
    );
  }

  // Compose a context preamble if the modal was opened from a specific match.
  // Prepended (not appended) so it sits above the long rulebook — Haiku
  // otherwise ignored it and asked users "which two teams?" mid-conversation.
  let contextPreamble = "";
  if (matchContext?.home && matchContext?.away && matchContext?.league) {
    const pickLines: string[] = [];
    if (matchContext.market) pickLines.push(`Market: ${matchContext.market}`);
    if (matchContext.pickLabel) pickLines.push(`Selection: ${matchContext.pickLabel}`);
    if (typeof matchContext.pickProb === "number") {
      pickLines.push(`Estimated chance: ${Math.round(matchContext.pickProb * 100)}% (not a guarantee)`);
    }
    const pickBlock = pickLines.length ? `\nBankerAI pick under discussion:\n- ${pickLines.join("\n- ")}` : "";
    contextPreamble =
      `ACTIVE MATCH CONTEXT (authoritative — do NOT ask the user for team/league info; it is already known):\n` +
      `- Match: ${matchContext.home} vs ${matchContext.away}\n` +
      `- League code: ${matchContext.league}` +
      (matchContext.kickoff ? `\n- Kickoff: ${matchContext.kickoff}` : "") +
      pickBlock +
      `\n\nAll of the user's questions in this conversation refer to this match unless they explicitly change the subject. Choose evidence by intent: one named team's recent form means get_team_form for that team; comparing both teams' current form means get_team_form for both; past meetings or full pick reasoning can use get_h2h. Never substitute H2H for a recent-form question. When they ask "why does the model back this" or similar, explain THIS selection at the stated estimated chance and ground it with both teams' form plus H2H where available.\n\n`;
  }

  const modelMessages = await convertToModelMessages(checkedMessages.data);

  const result = streamText({
    // Direct Anthropic API (bypasses Vercel AI Gateway free-tier rate limits).
    // Uses ANTHROPIC_API_KEY env var — must be set on Vercel for production.
    model: anthropic("claude-haiku-4-5-20251001"),
    system: contextPreamble + SYSTEM_PROMPT,
    messages: modelMessages,
    // Allow the model to loop: call a tool, receive the result, call another
    // if needed, then write the final text answer. Without this, streamText
    // stops after the first tool call and the user sees an empty response.
    stopWhen: stepCountIs(5),
    onError: ({ error }) => {
      // Surface the actual failure in Vercel function logs so we can debug
      // gateway auth / model routing issues without opening a dashboard.
      console.error("[coach] streamText error:", error);
    },
    tools: {
      get_team_form: tool({
        description:
          "Fetch a team's recent form (W-D-L record, goals, streak, last N matches) " +
          "plus data_through, the newest completed result in that league's feed. " +
          "Use this to talk about how a team is playing right now. This is the required " +
          "tool for any one-team question containing recent, form, or last matches; never " +
          "substitute head-to-head data for current form.",
        inputSchema: z.object({
          league: z.string().optional().describe(
            "League code, e.g. 'E0' for EPL, 'SP1' for La Liga. OMIT IT unless "
            + "the user named a competition — the server resolves a club's league "
            + "from its name. Never ask the user which league a club plays in."),
          team: z.string().describe("Exact team name as it appears in the league (e.g. 'Arsenal', 'Man United')."),
          last_n: z.number().min(1).max(20).default(5).describe("How many recent matches to look at."),
          before: z.string().optional().describe(
            "Kickoff date (YYYY-MM-DD) of the fixture being discussed. Form is " +
            "then taken only from matches played BEFORE it. Always pass this " +
            "when a match is in context, so the answer describes what was known " +
            "at the time rather than what happened afterwards."),
        }),
        execute: async ({ league, team, last_n, before }) => {
          const url = `${API_BASE}/team/form?`
            + (league ? `league=${encodeURIComponent(league)}&` : "")
            + `&team=${encodeURIComponent(team)}&last_n=${last_n}`
            + (before ? `&before=${encodeURIComponent(before)}` : "");
          const r = await fetch(url, { cache: "no-store" });
          if (!r.ok) return { error: `team_form_${r.status}` };
          return await r.json();
        },
      }),
      get_h2h: tool({
        description:
          "Fetch head-to-head history between two teams. Returns total meetings, wins per side, " +
          "draws, average goals, BTTS %, the last N meetings with scores, and data_through so " +
          "an old last meeting is not confused with a stale results feed. Do not use this tool " +
          "to answer how one team has played recently; use get_team_form instead.",
        inputSchema: z.object({
          league: z.string().optional().describe(
            "League code, e.g. 'E0' for EPL. OMIT IT unless the user named a "
            + "competition — the server resolves it from the home club."),
          home: z.string().describe("First team name (query-relative, doesn't need to be actual home)."),
          away: z.string().describe("Second team name."),
          last_n: z.number().min(1).max(30).default(10).describe("How many past meetings to include."),
        }),
        execute: async ({ league, home, away, last_n }) => {
          const url = `${API_BASE}/h2h?`
            + (league ? `league=${encodeURIComponent(league)}&` : "")
            + `home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}&last_n=${last_n}`;
          const r = await fetch(url, { cache: "no-store" });
          if (!r.ok) return { error: `h2h_${r.status}` };
          return await r.json();
        },
      }),
    },
  });

  return result.toUIMessageStreamResponse({
    onError: (error) => {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[coach] toUIMessageStreamResponse error:", msg);
      return "The Coach is temporarily unavailable. Please try again.";
    },
  });
}
