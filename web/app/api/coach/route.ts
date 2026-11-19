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
 *   - get_todays_picks(day, league, market, min_chance_pct, limit)
 *   - build_slip(target_odds, legs, risk, day, league)
 *   - plan_rollover(days, daily_odds)
 *   - predict_match(league, home, away)
 *
 * The last four act on the reader's OWN tier-gated data: /picks, the audited
 * /picks/pool and /predict, each called with the reader's bearer token, so
 * the server decides what this reader may see. The Coach can only offer
 * selections the server already served them (CLAUDE.md rule 2).
 *
 * Ground rules encoded in the system prompt: no invented stats, every claim
 * cites its data source, keep answers Naija-friendly and short.
 */
import { streamText, tool, convertToModelMessages, safeValidateUIMessages, stepCountIs, type UIMessage } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { checkAndIncrementQuota } from "@/lib/quota";
import { serverAccessToken } from "@/lib/supabaseServer";
import type { Pick, PicksEnvelope } from "@/lib/api";
import { buildAccumulatorTiers } from "@/lib/accumulator";
import { matchesFixtureDateFilter } from "@/lib/format";
import {
  FAIR_ODDS_NOTE,
  bestSingleNear,
  chooseSlip,
  compactPick,
  filterPicks,
  rolloverMath,
  type CoachDay,
} from "@/lib/coachTools";

// The audited pool takes ~50s to build when its cache is cold (every deploy
// resets it), so a slip request can legitimately run long.
export const maxDuration = 120;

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

PICKS, SLIPS, ROLLOVERS AND MATCH CHECKS:
14. Only recommend a selection that a tool returned in this conversation (get_todays_picks, build_slip, plan_rollover or predict_match). Never invent a pick, an odds figure or a chance. If the tools return nothing, say plainly that nothing clears that bar today; standing aside is a valid answer.
15. "Today's picks", "safest pick", "best BTTS today" and similar: call get_todays_picks with the filters the user gave. List each pick as match, selection, estimated chance.
16. "Give me 10 odds", "build me a slip / acca / ticket": call build_slip with target_odds set to the number (and legs or risk if the user said them). Report every leg, the total odds and combined_chance_pct as "about 1 in one_in". Say once that these are BankerAI fair odds and the bookmaker's total will differ. If on_target is false, say it is the closest available and why. A high-odds slip has a low chance; say so, never soften it.
17. Rollover or "streak" questions: call plan_rollover. Always state all_days_chance_pct ("about 1 in one_in") and that one loss ends the run. Never call a rollover safe or sure, never promise profit, never suggest raising stakes or chasing losses after a loss.
18. To check a match or a leg from the user's own ticket, call predict_match. It uses one of the user's Match Predictor checks for today; mention that once. To judge whether a price is good: the selection is value only if the bookmaker odds are above 1 / chance. Say "this looks poor value" or "this is a fair price" with that arithmetic, not a feeling.
19. Corners, cards and throw-ins: BankerAI does not publish picks on these. Corners and cards are held back because they did not pass a calibration test; throw-ins have no data. Say so if asked.
20. A user may ask you to plan their betting. You can build slips and explain the arithmetic, but you do not track their bets; point them to the Bet Tracker for that. Remind them to stake only what they can afford to lose when they ask for a plan.

MARKET GLOSSARY (use for "what does X mean"):
1X2 = home win / draw / away win at 90 minutes. Double Chance: 1X = home or draw, X2 = away or draw, 12 = either team wins. BTTS / GG = both teams score; NG = not both. Over/Under 2.5 = 3+ goals / 0-2 goals in total (Over 1.5 = 2+, Over 3.5 = 4+). Asian Handicap -0.5 = must win; +0.5 = win or draw. Draw No Bet = stake back on a draw. "1 & GG" = home win and both teams score. Fair odds = 1 / estimated chance; an odds figure above that is value, below it is not.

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

  // The reader's own data, fetched with their bearer token. The server
  // derives the tier from that token, so the Coach sees exactly what the
  // Picks and Accumulator pages would show this reader, never more.
  const email: string = userEmail;
  const authHeaders = { Authorization: `Bearer ${accessToken}` };
  const onDay = (iso: string | null, day: CoachDay) => matchesFixtureDateFilter(iso, day);

  async function readEnvelope(path: string, timeoutMs: number): Promise<{ picks: Pick[]; plan: string } | { error: string }> {
    try {
      const r = await fetch(`${API_BASE}${path}`, {
        headers: authHeaders,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) return { error: `upstream_${r.status}` };
      const raw = await r.json() as PicksEnvelope | Pick[];
      if (Array.isArray(raw)) return { picks: raw, plan: "unknown" };
      // A dead feed must not read as a quiet matchday (CLAUDE.md anti-patterns).
      if (raw.unavailable) return { error: "picks_unavailable" };
      return { picks: Array.isArray(raw.picks) ? raw.picks : [], plan: raw.tier_label || raw.tier };
    } catch {
      return { error: "picks_unavailable" };
    }
  }
  const servedPicks = () => readEnvelope(
    `/picks?${new URLSearchParams({ mode: "upcoming", n: "80", email })}`, 25_000);
  const servedPool = () => readEnvelope(
    `/picks/pool?${new URLSearchParams({ mode: "upcoming", email })}`, 75_000);
  const dayEnum = z.enum(["today", "tomorrow", "weekend", "all"]);

  const result = streamText({
    // Direct Anthropic API (bypasses Vercel AI Gateway free-tier rate limits).
    // Uses ANTHROPIC_API_KEY env var — must be set on Vercel for production.
    model: anthropic("claude-haiku-4-5-20251001"),
    system: contextPreamble + SYSTEM_PROMPT,
    messages: modelMessages,
    // Allow the model to loop: call a tool, receive the result, call another
    // if needed, then write the final text answer. Without this, streamText
    // stops after the first tool call and the user sees an empty response.
    stopWhen: stepCountIs(6),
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
      get_todays_picks: tool({
        description:
          "List the user's own BankerAI picks (the published, tier-gated picks the Picks page " +
          "shows them), strongest first. Use for 'today's picks', 'safest pick', 'best BTTS " +
          "today', 'any Premier League picks this weekend'. Returns match, market, selection, " +
          "estimated chance and fair odds. Empty means nothing qualifies; say so.",
        inputSchema: z.object({
          day: dayEnum.default("today").describe(
            "Which fixtures: 'today', 'tomorrow', 'weekend' or 'all' upcoming. Default today."),
          league: z.string().max(40).optional().describe(
            "League code ('E0') or part of its name ('premier'). Omit for all leagues."),
          market: z.string().max(40).optional().describe(
            "Part of a market or selection name: 'btts', 'over 2.5', 'double chance', '1x2'."),
          min_chance_pct: z.number().min(0).max(100).optional().describe(
            "Only picks at or above this estimated chance, in percent."),
          limit: z.number().int().min(1).max(15).default(8),
        }),
        execute: async ({ day, league, market, min_chance_pct, limit }) => {
          const served = await servedPicks();
          if ("error" in served) return { error: served.error };
          const matching = filterPicks(served.picks, { day, league, market, min_chance_pct }, onDay);
          const upcomingElsewhere = matching.length === 0 && day !== "all"
            ? filterPicks(served.picks, { day: "all", league, market, min_chance_pct }, onDay).length
            : undefined;
          return {
            plan: served.plan,
            day,
            total_matching: matching.length,
            picks: matching.slice(0, limit).map(compactPick),
            ...(upcomingElsewhere !== undefined ? { matching_on_other_days: upcomingElsewhere } : {}),
            note: FAIR_ODDS_NOTE,
          };
        },
      }),
      build_slip: tool({
        description:
          "Build an accumulator slip from the user's own audited picks pool with the same " +
          "builder as the Accumulator page. Use for 'give me 10 odds', 'build me a 5-leg " +
          "slip', 'safe 3-fold for today'. With target_odds it searches every leg count and " +
          "risk tier and returns the slip near that total with the highest combined chance. " +
          "Report combined_chance_pct, never just the odds.",
        inputSchema: z.object({
          target_odds: z.number().min(1.2).max(1000).optional().describe(
            "Total odds the user asked for, e.g. 10 for 'give me 10 odds'."),
          legs: z.number().int().min(2).max(15).optional().describe(
            "Number of selections, only if the user said it."),
          risk: z.enum(["safe", "balanced", "aggressive"]).optional().describe(
            "Only if the user asked for safe / balanced / go-big legs."),
          day: dayEnum.default("all").describe(
            "Restrict to 'today', 'tomorrow' or 'weekend' fixtures if the user said so."),
          league: z.string().max(40).optional(),
        }),
        execute: async ({ target_odds, legs, risk, day, league }) => {
          const served = await servedPool();
          if ("error" in served) return { error: served.error };
          const pool = filterPicks(served.picks, { day, league }, onDay);
          const choice = chooseSlip(
            pool,
            { target_odds, legs, risk },
            (candidates, input) => buildAccumulatorTiers(candidates, input),
          );
          return { plan: served.plan, pool_size: pool.length, ...choice, note: FAIR_ODDS_NOTE };
        },
      }),
      plan_rollover: tool({
        description:
          "Work out a rollover (stake rides on a new single every day). Finds the user's " +
          "strongest pick today near the daily odds asked for, then returns the chance that " +
          "the whole run lands. Use for any rollover, streak or 'double my money daily' question.",
        inputSchema: z.object({
          days: z.number().int().min(2).max(30).describe("How many days the rollover runs."),
          daily_odds: z.number().min(1.1).max(10).default(2).describe("Odds per day, e.g. 2 for '2 odds rollover'."),
          day: dayEnum.default("today").describe("Which fixtures to pick today's leg from."),
        }),
        execute: async ({ days, daily_odds, day }) => {
          const served = await servedPicks();
          if ("error" in served) return { error: served.error };
          const candidates = filterPicks(served.picks, { day }, onDay);
          const leg = bestSingleNear(candidates, daily_odds);
          if (!leg) {
            return {
              plan: served.plan,
              todays_pick: null,
              reason: `None of your picks for ${day} sits near ${daily_odds} odds.`,
              if_every_day_were_a_fair_price: rolloverMath(days, daily_odds, 1 / daily_odds),
              note: FAIR_ODDS_NOTE,
            };
          }
          return {
            plan: served.plan,
            todays_pick: compactPick(leg),
            math: rolloverMath(days, leg.fair_odds, leg.pick_prob),
            assumption: "Assumes every day's pick is as strong as today's. One loss ends the run.",
            note: FAIR_ODDS_NOTE,
          };
        },
      }),
      predict_match: tool({
        description:
          "Run the BankerAI model on one fixture the user names (for example a leg from their " +
          "own ticket) and return its chances for the main markets. Uses one of the user's " +
          "Match Predictor checks for today. Team names must match the league data; if it " +
          "fails with an unknown team, call get_team_form to find the right name and retry once.",
        inputSchema: z.object({
          league: z.string().min(1).max(16).describe("League code, e.g. 'E0'. Required."),
          home: z.string().min(1).max(100),
          away: z.string().min(1).max(100),
        }),
        execute: async ({ league, home, away }) => {
          let r: Response;
          try {
            r = await fetch(`${API_BASE}/predict`, {
              method: "POST",
              headers: { ...authHeaders, "Content-Type": "application/json" },
              body: JSON.stringify({ league, home, away, email }),
              cache: "no-store",
              signal: AbortSignal.timeout(30_000),
            });
          } catch {
            return { error: "predict_unavailable" };
          }
          if (!r.ok) {
            let detail = "";
            try {
              const body = await r.json() as { detail?: unknown };
              const d = body.detail;
              detail = typeof d === "string" ? d
                : d && typeof d === "object" && "message" in d ? String((d as { message: unknown }).message)
                : "";
            } catch { /* keep the status alone */ }
            return { error: `predict_${r.status}`, detail: detail.slice(0, 300) };
          }
          const p = await r.json() as {
            home: string; away: string; league: string;
            p_home: number; p_draw: number; p_away: number;
            most_likely_score?: { home: number; away: number } | null;
            markets?: Record<string, unknown>; markets_locked?: boolean;
            model_kind?: string; model_status?: string | null; model_warning?: string | null;
            provisional_teams?: string[]; remaining?: number | null;
          };
          const pct = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) : undefined);
          const m = p.markets ?? {};
          return {
            match: `${p.home} vs ${p.away}`,
            league: p.league,
            chances_pct: {
              home_win: pct(p.p_home), draw: pct(p.p_draw), away_win: pct(p.p_away),
              home_or_draw: pct(p.p_home + p.p_draw), away_or_draw: pct(p.p_away + p.p_draw),
              either_team_wins: pct(p.p_home + p.p_away),
              btts_yes: pct(m.btts_yes), over_1_5: pct(m.over_1_5),
              over_2_5: pct(m.over_2_5), under_2_5: pct(m.under_2_5), over_3_5: pct(m.over_3_5),
            },
            most_likely_score: p.most_likely_score ?? null,
            ...(p.markets_locked ? { markets_locked: true } : {}),
            ...(p.model_kind ? { model_kind: p.model_kind } : {}),
            ...(p.model_status && p.model_status !== "ready" ? { model_status: p.model_status } : {}),
            ...(p.model_warning ? { model_warning: p.model_warning } : {}),
            ...(p.provisional_teams?.length ? { provisional_teams: p.provisional_teams } : {}),
            predictor_checks_remaining_today: p.remaining ?? null,
          };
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
