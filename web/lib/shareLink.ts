import type { Pick } from "@/lib/api";

export interface SharePick {
  h: string;   // home
  a: string;   // away
  l: string;   // league code
  ln: string;  // league_name
  f: string;   // flag emoji
  m: string;   // market
  s: string;   // selection / pick_label
  p: number;   // pick_prob (0-1)
  o: number;   // fair_odds
  b?: number;  // book_odds
  d?: string;  // ISO date
}

function toBase64Url(input: string): string {
  const b64 = typeof btoa === "function"
    ? btoa(unescape(encodeURIComponent(input)))
    : Buffer.from(input, "utf8").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): string {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return typeof atob === "function"
    ? decodeURIComponent(escape(atob(b64)))
    : Buffer.from(b64, "base64").toString("utf8");
}

export function encodePickToToken(p: Pick): string {
  const compact: SharePick = {
    h: p.home,
    a: p.away,
    l: p.league,
    ln: p.league_name,
    f: p.flag,
    m: p.market || "",
    s: p.selection || (p.pick_team ? `${p.pick_team} to win` : ""),
    p: Number(p.pick_prob.toFixed(4)),
    o: Number(p.fair_odds.toFixed(2)),
    ...(p.book_odds != null ? { b: Number(p.book_odds.toFixed(2)) } : {}),
    ...(p.date ? { d: new Date(p.date).toISOString() } : {}),
  };
  return toBase64Url(JSON.stringify(compact));
}

export function decodePickToken(token: string): SharePick | null {
  try {
    const raw = fromBase64Url(token);
    const parsed = JSON.parse(raw) as SharePick;
    if (!parsed.h || !parsed.a || typeof parsed.p !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function shareUrlFor(p: Pick, origin = "https://bankerai.ng"): string {
  return `${origin}/p/${encodePickToToken(p)}`;
}

export function whatsappShareMessage(p: Pick, origin = "https://bankerai.ng"): string {
  const conf = Math.round(p.pick_prob * 100);
  const pickText = p.selection || (p.pick_team ? `${p.pick_team} to win` : p.market || "value pick");
  return [
    `🎯 BankerAI Pick — ${p.flag} ${p.league_name}`,
    `${p.home} vs ${p.away}`,
    `${p.market ? p.market + ": " : ""}${pickText}`,
    `${conf}% confidence · Fair odds ${p.fair_odds.toFixed(2)}${p.book_odds != null ? ` · Book ${p.book_odds.toFixed(2)}` : ""}`,
    ``,
    `See the reasoning: ${shareUrlFor(p, origin)}`,
  ].join("\n");
}
