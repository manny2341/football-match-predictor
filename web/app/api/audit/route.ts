import { AlertTriangle, CheckCircle2, Siren } from "lucide-react";
/**
 * Slip Danger Radar — AI narrator endpoint.
 *
 * POST body: { audit: SlipAudit, userEmail?: string }
 *
 * Takes the deterministic audit output (already computed client-side by
 * lib/slipAudit.ts) and layers a Naija-friendly narrative on top:
 *   - Overall verdict framed for a punter, not an analyst
 *   - Per-leg explanations for Danger/Watch legs
 *   - Explicit recommendation on which legs to drop and what that buys you
 *
 * The rules layer already computed the numbers — the AI's job is only to
 * explain them well, so hallucination risk is minimal.
 *
 * Tier gating: same as /api/coach — Silver+ only.
 */
import { streamText, stepCountIs, tool, convertToModelMessages } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import type { SlipAudit } from "@/lib/slipAudit";
import { checkAndIncrementQuota } from "@/lib/quota";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

const TIER_DAILY_LIMIT: Record<string, number> = {
  waitlist: 0,
  free:     0,
  silver:   5,
  gold:     20,
  diamond:  100,
};

const SYSTEM_PROMPT = `You are "The Coach" auditing a Nigerian punter's accumulator slip.

You have already been given a structured audit with per-leg danger scores and reasons — DO NOT re-derive risk. Your job is to explain the audit in plain, Naija-friendly language and give a clear recommendation.

LANGUAGE MATCHING (critical):
- The audit body is JSON — that doesn't tell you the user's language. Default to STANDARD ENGLISH here.
- BUT if the audit's leg 'reasons' or any user-facing text obviously contains Nigerian Pidgin markers, mirror them.
- Team, league, market names always stay in English.

STRUCTURE your response as:
1. **One-line verdict** — how dangerous is this slip overall?
2. **Per-leg breakdown** — for each <Siren size={16} strokeWidth={2} aria-hidden="true" /> Danger or <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" /> Watch leg, one short sentence explaining WHY it's flagged. Skip Safe legs unless there are no others.
3. **Recommendation** — if drop_suggestions is present, tell the user which legs to drop and what it buys them (new odds, new hit chance). If no drop is suggested, tell them the slip looks fine and to send it.

RULES:
- Keep the whole response under 180 words.
- Use the leg indices from the audit (1-based when speaking to the user).
- If you use the get_h2h or get_team_form tools, use them to enrich a Danger/Watch explanation — never to override the score.
- End with "Not financial advice · 18+".

Tone: warm, direct, punter-to-punter. Use <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" /> <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" /> <Siren size={16} strokeWidth={2} aria-hidden="true" /> sparingly.`;

interface AuditRequestBody {
  audit: SlipAudit;
  userEmail?: string;
}

async function fetchTier(email: string): Promise<string | null> {
  try {
    const r = await fetch(`${API_BASE}/me?email=${encodeURIComponent(email)}`, { cache: "no-store" });
    if (!r.ok) return null;
    const data = await r.json();
    return data.tier || "waitlist";
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  let body: AuditRequestBody;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const { audit, userEmail } = body;
  if (!audit || !audit.legs || audit.legs.length === 0) {
    return Response.json({ error: "empty_audit" }, { status: 400 });
  }

  // Tier gating + per-user daily quota — see /lib/quota.ts. Counter lives
  // in Railway's analytics_events table so it survives cold starts.
  if (userEmail) {
    const quota = await checkAndIncrementQuota(userEmail, "audit_call");
    if (!quota.ok) {
      const msg = quota.tier === "waitlist" || quota.tier === "free"
        ? "Slip Audit is a Silver+ perk. Upgrade to unlock 5–100 audits per day."
        : `Daily audit quota reached (${quota.used}/${quota.limit} for ${quota.tier}). Resets 00:00 UTC.`;
      return Response.json(
        { error: "tier_required", message: msg, tier: quota.tier,
          used: quota.used, limit: quota.limit },
        { status: 402 },
      );
    }
  }

  // Craft a compact user message that ships the audit data to the model.
  // Trim leg payloads to just what's needed — avoids blowing the context
  // window on long slips and speeds up first-token latency.
  const compactLegs = audit.legs.map((la) => ({
    n: la.index + 1,
    league: la.leg.league,
    league_name: la.leg.league_name,
    match: `${la.leg.home} vs ${la.leg.away}`,
    pick: la.leg.selection || `${la.leg.pick_team} to win`,
    market: la.leg.market || "1X2",
    odds: la.leg.fair_odds,
    confidence_pct: Math.round(la.leg.pick_prob * 100),
    danger_score: la.score,
    danger_level: la.level,
    reasons: la.reasons,
  }));

  const userMessage = JSON.stringify({
    verdict: audit.verdict,
    verdict_summary: audit.verdict_summary,
    correlation_penalty_pct: Math.round(audit.correlation_penalty * 100),
    legs: compactLegs,
    drop_suggestions: audit.drop_suggestions,
  }, null, 2);

  const result = streamText({
    // Direct Anthropic API (bypasses Vercel AI Gateway free-tier rate limits).
    model: anthropic("claude-haiku-4-5-20251001"),
    system: SYSTEM_PROMPT,
    messages: await convertToModelMessages([
      {
        role: "user",
        parts: [
          { type: "text", text: `Audit this slip:\n\n${userMessage}` },
        ],
      },
    ]),
    stopWhen: stepCountIs(4),
    tools: {
      get_team_form: tool({
        description: "Fetch a team's recent form (W-D-L, goals, streak, last N matches). Use to enrich a Danger/Watch leg explanation.",
        inputSchema: z.object({
          league: z.string(),
          team: z.string(),
          last_n: z.number().min(1).max(10).default(5),
        }),
        execute: async ({ league, team, last_n }) => {
          const url = `${API_BASE}/team/form?league=${encodeURIComponent(league)}&team=${encodeURIComponent(team)}&last_n=${last_n}`;
          const r = await fetch(url, { cache: "no-store" });
          if (!r.ok) return { error: `team_form_${r.status}` };
          return await r.json();
        },
      }),
      get_h2h: tool({
        description: "Fetch head-to-head history between two teams. Use to check whether the pick side has recent H2H edge.",
        inputSchema: z.object({
          league: z.string(),
          home: z.string(),
          away: z.string(),
          last_n: z.number().min(1).max(10).default(5),
        }),
        execute: async ({ league, home, away, last_n }) => {
          const url = `${API_BASE}/h2h?league=${encodeURIComponent(league)}&home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}&last_n=${last_n}`;
          const r = await fetch(url, { cache: "no-store" });
          if (!r.ok) return { error: `h2h_${r.status}` };
          return await r.json();
        },
      }),
    },
    onError: ({ error }) => console.error("[audit] streamText error:", error),
  });

  return result.toUIMessageStreamResponse({
    onError: (error) => {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[audit] response error:", msg);
      return msg;
    },
  });
}
