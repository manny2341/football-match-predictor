import type { Pick } from "@/lib/api";
import { describePick, displayPickTerms } from "@/lib/pickLabel";
import { bookmakerMarketLabel } from "@/lib/marketTerms";
import { canonicalShareDate, type SharePickIdentity } from "@/lib/shareIdentity";

export interface SharePick extends SharePickIdentity {
  i?: string;  // stable public fixture ID
  k?: string;  // raw, gradable pick_label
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

const TOKEN_MAX_LENGTH = 2048;

function boundedString(value: unknown, max: number, required = false): string | null {
  if (typeof value !== "string") return required ? null : "";
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > max) return null;
  return trimmed;
}

function boundedNumber(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
    ? value : null;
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

export function pickToSharePick(p: Pick): SharePick {
  const display = displayPickTerms(p);
  const compact: SharePick = {
    ...(p.fixture_id?.trim() ? { i: p.fixture_id.trim() } : {}),
    ...(p.pick_label?.trim() ? { k: p.pick_label.trim() } : {}),
    h: p.home,
    a: p.away,
    l: p.league,
    ln: p.league_name,
    f: p.flag,
    m: display.market,
    s: display.selection,
    p: Number(p.pick_prob.toFixed(4)),
    o: Number(p.fair_odds.toFixed(2)),
    ...(p.book_odds != null ? { b: Number(p.book_odds.toFixed(2)) } : {}),
    ...(p.date ? { d: canonicalShareDate(p.date) } : {}),
  };
  return compact;
}

export function encodePickToToken(p: Pick): string {
  return toBase64Url(JSON.stringify(pickToSharePick(p)));
}

export function decodePickToken(token: string): SharePick | null {
  try {
    if (!token || token.length > TOKEN_MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
    const raw = fromBase64Url(token);
    if (raw.length > TOKEN_MAX_LENGTH) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const i = parsed.i == null ? undefined : boundedString(parsed.i, 96, true);
    const k = parsed.k == null ? undefined : boundedString(parsed.k, 80, true);
    const h = boundedString(parsed.h, 60, true);
    const a = boundedString(parsed.a, 60, true);
    const l = boundedString(parsed.l, 16);
    const ln = boundedString(parsed.ln, 60);
    const f = boundedString(parsed.f, 16);
    const m = boundedString(parsed.m, 80);
    // Expanded bookmaker aliases (for example a long team name plus the DNB
    // refund explanation) can exceed the old 80-character display bound.
    // Keep it tightly bounded while allowing our own generated labels.
    const s = boundedString(parsed.s, 120);
    const p = boundedNumber(parsed.p, 0.01, 0.9999);
    const o = boundedNumber(parsed.o, 1.01, 1000);
    const b = parsed.b == null ? undefined : boundedNumber(parsed.b, 1.01, 1000);
    if (i === null || k === null || h == null || a == null || l == null || ln == null || f == null
        || m == null || s == null || p == null || o == null || b === null) return null;
    let d: string | undefined;
    if (parsed.d != null) {
      const value = boundedString(parsed.d, 40, true);
      if (value == null || Number.isNaN(Date.parse(value))) return null;
      d = canonicalShareDate(value);
    }
    return {
      ...(i ? { i } : {}),
      ...(k ? { k } : {}),
      h, a, l, ln, f, m, s, p, o,
      ...(b == null ? {} : { b }),
      ...(d ? { d } : {}),
    };
  } catch {
    return null;
  }
}

export function whatsappShareMessage(p: Pick, verifiedUrl: string): string {
  const conf = Math.round(p.pick_prob * 100);
  const decoded = describePick(p.pick_label || "", p.home, p.away);
  const market = decoded.market || bookmakerMarketLabel(p.market);
  const pickText = decoded.market
    ? decoded.selection
    : p.selection || (p.pick_team ? `${p.pick_team} to win` : market || "value pick");
  return [
    `🎯 BankerAI Pick — ${p.flag} ${p.league_name}`,
    `${p.home} vs ${p.away}`,
    `${market ? market + ": " : ""}${pickText}`,
    `${conf}% estimated chance · Fair odds ${p.fair_odds.toFixed(2)}${p.book_odds != null ? ` · Book ${p.book_odds.toFixed(2)}` : ""}`,
    ``,
    `See the verified snapshot: ${verifiedUrl}`,
  ].join("\n");
}
