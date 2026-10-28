/**
 * BankerAI Guide — content and routing.
 *
 * This file holds only what the Guide needs that does not already exist:
 * where things live, what to say on each route, and the tour script.
 *
 * PRODUCT FACTS ARE NOT DUPLICATED HERE. They live in lib/handbook.ts, which
 * was written against what the code actually does rather than the marketing
 * deck, and in lib/tiers.ts / lib/trackRecord.ts for prices and coverage. A
 * second copy of the facts would drift from the first within a month, and the
 * drifted copy is the one a user would be reading. Everything factual below is
 * either imported or a pointer into HANDBOOK.
 *
 * Rule for anything added here: if it is a claim about the product, it belongs
 * in the handbook. If it is a sentence about where to click, it belongs here.
 */
import { HANDBOOK } from "@/lib/handbook";
import { FREE_PICKS_PER_DAY, FREE_PREDICTS_PER_DAY } from "@/lib/tiers";
import { COMMUNITY_LINK } from "@/lib/whatsapp";
import { SUPPORTED_LEAGUES, TRAINING_MATCHES } from "@/lib/trackRecord";

/** Routes the Guide is allowed to send people to. Anything not in this list
 *  cannot be linked — it is how "do not invent routes" is enforced rather
 *  than hoped for. Verified against app/ on 2026-08-16. */
export const GUIDE_ROUTES = {
  picks: "/picks",
  predict: "/predict",
  accumulator: "/accumulator",
  trackRecord: "/track-record",
  handbook: "/handbook",
  /** There is one now. It used to be an anchor two-thirds down the landing
   *  page, which is what "I don't know what comes with the paid tiers" was
   *  actually about. */
  plans: "/pricing",
  help: "/help",
  login: "/login",
} as const;

export type GuideRouteKey = keyof typeof GUIDE_ROUTES;

/** Off-site destinations. Kept apart from GUIDE_ROUTES because these open in a
 *  new tab rather than going through the router, and because the closed-list
 *  guarantee on routes should not be diluted by URLs pointing elsewhere. */
export const GUIDE_EXTERNAL = {
  community: COMMUNITY_LINK,
} as const;

export type GuideExternalKey = keyof typeof GUIDE_EXTERNAL;

export interface GuideAction {
  label: string;
  /** Navigate somewhere real. */
  route?: GuideRouteKey;
  /** Or move to another node in the Guide. */
  next?: string;
  /** Or open free-text chat. */
  chat?: boolean;
  /** Or leave the site (new tab). */
  external?: GuideExternalKey;
  primary?: boolean;
}

export interface GuideNode {
  id: string;
  /** Short. Two sentences is usually one too many. */
  body: string[];
  actions: GuideAction[];
}

/* ------------------------------------------------------------------ *
 * Feature explanations — thin wrappers that quote the handbook.
 * ------------------------------------------------------------------ */

/** Pull a handbook section's prose by id. Returns [] if the section is ever
 *  renamed, which is better than shipping a stale hard-coded paragraph. */
export function handbookBody(id: string): string[] {
  return HANDBOOK.find((s) => s.id === id)?.body ?? [];
}

/** First paragraph only — the Guide explains, the handbook is the full read. */
function lede(id: string): string {
  return handbookBody(id)[0] ?? "";
}

/* ------------------------------------------------------------------ *
 * The conversation graph.
 * ------------------------------------------------------------------ */

export const GUIDE_NODES: Record<string, GuideNode> = {
  /* ---- entry: interest discovery (§5) ---- */
  interests: {
    id: "interests",
    body: ["What brings you to BankerAI?"],
    actions: [
      { label: "Today's predictions", next: "i-picks" },
      { label: "Check a match myself", route: "predict" },
      { label: "Track record", next: "i-record" },
      { label: "Accumulator", next: "i-acca" },
      { label: "Plans and access", next: "i-plans" },
      { label: "Show me around", next: "tour-1", primary: true },
    ],
  },

  "i-picks": {
    id: "i-picks",
    body: [
      "Picks is where you explore BankerAI's current football predictions.",
      "Each one shows the market, the model's probability, and the fair odds that probability implies.",
    ],
    actions: [
      { label: "How do I read a pick?", next: "explain-pick" },
      { label: "Take me to Picks", route: "picks", primary: true },
    ],
  },

  "i-model": {
    id: "i-model",
    body: [
      "BankerAI combines several football modelling methods to analyse a match: XGBoost and LightGBM, Poisson/Dixon–Coles goal modelling, and Elo ratings.",
      `They were trained on ${TRAINING_MATCHES.toLocaleString()} historical matches across ${SUPPORTED_LEAGUES} leagues.`,
      "You do not need to follow the mathematics to use it. The platform turns the model's output into football insight you can read.",
    ],
    actions: [
      { label: "What goes into it?", next: "explain-inputs" },
      { label: "What can't it do?", next: "explain-limits" },
      { label: "Read the handbook", route: "handbook" },
    ],
  },

  "i-record": {
    id: "i-record",
    body: [
      "The Track Record page shows BankerAI's published history — wins and losses together, never filtered.",
    ],
    actions: [
      { label: "How is it published?", next: "explain-trust" },
      { label: "Open Track Record", route: "trackRecord", primary: true },
    ],
  },

  "i-acca": {
    id: "i-acca",
    body: [lede("accumulators")],
    actions: [
      { label: "Explain accumulators", next: "explain-acca" },
      { label: "Open Accumulator", route: "accumulator", primary: true },
    ],
  },

  "i-plans": {
    id: "i-plans",
    body: [
      "Your plan sets how much access your account has.",
      "You can start on the free tier and explore before deciding whether you need more.",
    ],
    actions: [
      { label: "Compare plans", route: "plans", primary: true },
      { label: "What's free?", next: "explain-free" },
    ],
  },

  /* ---- explanations (§8) ---- */
  "explain-pick": {
    id: "explain-pick",
    body: [
      "A pick has three parts: the market it applies to, the model's probability for it, and the fair odds that probability works out to.",
      lede("confidence"),
    ],
    actions: [
      { label: "What are fair odds?", next: "explain-odds" },
      { label: "Open Picks", route: "picks", primary: true },
    ],
  },

  "explain-odds": {
    id: "explain-odds",
    body: [lede("odds-and-value")],
    actions: [
      { label: "Read more", route: "handbook" },
      { label: "Open Picks", route: "picks", primary: true },
    ],
  },

  "explain-inputs": {
    id: "explain-inputs",
    body: [lede("inputs")],
    actions: [
      { label: "What can't it do?", next: "explain-limits" },
      { label: "Read the handbook", route: "handbook" },
    ],
  },

  "explain-limits": {
    id: "explain-limits",
    body: handbookBody("limits").slice(0, 2),
    actions: [
      { label: "Read the handbook", route: "handbook" },
      { label: "See the record", route: "trackRecord" },
    ],
  },

  "explain-acca": {
    id: "explain-acca",
    body: handbookBody("accumulators").slice(0, 2),
    actions: [
      { label: "Open Accumulator", route: "accumulator", primary: true },
      { label: "Read the handbook", route: "handbook" },
    ],
  },

  /* ---- trust (§10). Wording matches what the system actually does. ---- */
  "explain-trust": {
    id: "explain-trust",
    body: [
      "Picks are written to the record before the matches kick off, and the site serves that stored slate rather than re-ranking on each visit.",
      "So the pick you saw is the pick that gets graded afterwards — and losses stay on the record next to the wins.",
      "It does not prove a prediction was right. It means the published history is the same history you were shown.",
    ],
    actions: [
      { label: "Open Track Record", route: "trackRecord", primary: true },
      { label: "What can't it do?", next: "explain-limits" },
    ],
  },

  "explain-free": {
    id: "explain-free",
    body: [
      `The Free plan gives you ${FREE_PREDICTS_PER_DAY} Match Predictor analyses and ${FREE_PICKS_PER_DAY} published AI Picks a day. No card, and it stays free.`,
      "Paid plans open up more of the product, but you can explore first and decide later.",
    ],
    actions: [
      { label: "Compare plans", route: "plans", primary: true },
      { label: "Try the predictor", route: "predict" },
    ],
  },

  "explain-nature": {
    id: "explain-nature",
    body: [
      "BankerAI is informational. It is not a bookmaker — it does not take bets and does not hold money.",
      "No prediction is certain. The model estimates how often an outcome would occur, and the decision stays yours.",
    ],
    actions: [
      { label: "How do I read a prediction?", next: "explain-pick" },
      { label: "See the record", route: "trackRecord" },
    ],
  },

  /* ---- the tour (§6) ---- */
  "tour-1": {
    id: "tour-1",
    body: [
      "This is Picks — where you explore BankerAI's current football predictions.",
    ],
    actions: [
      { label: "Next", next: "tour-2", primary: true },
      { label: "Open Picks", route: "picks" },
    ],
  },
  "tour-2": {
    id: "tour-2",
    body: [
      "Predict lets you choose a scheduled fixture yourself and compare the estimated home, draw and away chances.",
      `The Free plan includes ${FREE_PREDICTS_PER_DAY} unique match analyses a day.`,
    ],
    actions: [
      { label: "Next", next: "tour-3", primary: true },
      { label: "Open Predict", route: "predict" },
    ],
  },
  "tour-3": {
    id: "tour-3",
    body: ["The Accumulator lets you explore several available predictions together."],
    actions: [
      { label: "Next", next: "tour-4", primary: true },
      { label: "Open Accumulator", route: "accumulator" },
    ],
  },
  "tour-4": {
    id: "tour-4",
    body: [
      "Track Record shows previously published picks and how they turned out — wins and losses.",
    ],
    actions: [
      { label: "Next", next: "tour-5", primary: true },
      { label: "Open Track Record", route: "trackRecord" },
    ],
  },
  "tour-5": {
    id: "tour-5",
    body: ["Your plan determines the level of access on your account."],
    actions: [
      { label: "Finish", next: "done", primary: true },
      { label: "Compare plans", route: "plans" },
    ],
  },

  done: {
    id: "done",
    body: [
      "That's the tour. I'm here whenever you need me — ask a question or pick a topic.",
    ],
    actions: [
      { label: "Open Picks", route: "picks", primary: true },
      { label: "Join the community", external: "community" },
      { label: "Ask a question", chat: true },
    ],
  },

  /* ---- fallback (§20) ---- */
  fallback: {
    id: "fallback",
    body: [
      "I don't have enough information to answer that accurately.",
      "I can help with Picks, Predict, the Accumulator, the Track Record, plans, or how the platform works.",
    ],
    actions: [
      { label: "How to read a pick", next: "explain-pick" },
      { label: "Open Picks", route: "picks" },
      { label: "Compare plans", route: "plans" },
    ],
  },
};

/* ------------------------------------------------------------------ *
 * Route awareness (§7)
 * ------------------------------------------------------------------ */

export interface GuideContext {
  title: string;
  body: string;
  actions: GuideAction[];
}

const CONTEXTS: Record<string, GuideContext> = {
  "/picks": {
    title: "You're looking at today's picks",
    body: "Want me to explain how to read one?",
    actions: [
      { label: "Explain a pick", next: "explain-pick", primary: true },
      { label: "Show me around", next: "tour-1" },
    ],
  },
  "/predict": {
    title: "You're in the predictor",
    body: "Choose a scheduled fixture and BankerAI will show the estimated chances for each result.",
    actions: [
      { label: "How do I read the result?", next: "explain-pick", primary: true },
      { label: "What's free?", next: "explain-free" },
    ],
  },
  "/accumulator": {
    title: "You're in the Accumulator",
    body: "I can explain how this page works, or take you to the picks behind it.",
    actions: [
      { label: "Explain", next: "explain-acca", primary: true },
      { label: "Explore Picks", route: "picks" },
    ],
  },
  "/track-record": {
    title: "You're looking at the Track Record",
    body: "This page shows previously published picks and their results.",
    actions: [
      { label: "Explain Track Record", next: "explain-trust", primary: true },
      { label: "Show me around", next: "tour-1" },
    ],
  },
  "/coach": {
    title: "You're in Coach",
    body: "Coach answers questions about form and head-to-head data. It's part of the paid plans.",
    actions: [
      { label: "Compare plans", route: "plans", primary: true },
      { label: "How do I read a pick?", next: "explain-pick" },
    ],
  },
  "/handbook": {
    title: "You're in the handbook",
    body: "This is the long version. I can give you the short one.",
    actions: [
      { label: "How to read estimated chance", next: "explain-pick", primary: true },
      { label: "What it can't do", next: "explain-limits" },
    ],
  },
  "/": {
    title: "Welcome to BankerAI",
    body: "Want a quick introduction?",
    actions: [
      { label: "Show me around", next: "tour-1", primary: true },
      { label: "What is BankerAI?", next: "explain-nature" },
    ],
  },
};

/** Context for a path, falling back to interest discovery. Plans live on the
 *  landing page, so /subscribe/* gets the plans framing rather than the
 *  generic welcome. */
export function contextFor(pathname: string): GuideContext {
  if (CONTEXTS[pathname]) return CONTEXTS[pathname];
  if (pathname.startsWith("/subscribe")) {
    return {
      title: "You're looking at BankerAI's plans",
      body: "I can explain what each tier changes.",
      actions: [
        { label: "What's free?", next: "explain-free", primary: true },
        { label: "Compare plans", route: "plans" },
      ],
    };
  }
  return {
    title: "BankerAI Guide",
    body: "I can explain how BankerAI works or help you find what you need.",
    actions: [
      { label: "What brings you here?", next: "interests", primary: true },
      { label: "Show me around", next: "tour-1" },
    ],
  };
}

/** Routes where the Guide stays out of the way entirely — checkout, auth and
 *  internal screens. Interrupting a payment to offer a tour would be
 *  worse than never appearing at all. */
export function guideAllowedOn(pathname: string): boolean {
  const blocked = ["/login", "/subscribe/callback", "/subscribe/crypto", "/ds", "/p/"];
  return !blocked.some((b) => pathname.startsWith(b));
}
