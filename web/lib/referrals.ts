/**
 * Client-side referral loop.
 *
 * We can't verify referrer→referee links without a backend, but we can:
 *   1. Read `?ref=CODE` from any URL and persist it to localStorage
 *   2. Include `referred_by` in every Formspree signup + feedback payload
 *      so the founder can attribute referrals from their inbox
 *   3. Give each signed-up user their own referral code + shareable link
 *
 * When we deploy the FastAPI backend and swap Formspree for real endpoints,
 * this same shape gets promoted to server-side attribution + real 3-friends
 * → 1-week-Silver unlocks.
 */

import { SITE_URL } from "./site";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

const REFERRED_BY_KEY = "bankerai_referred_by";
const MY_CODE_KEY     = "bankerai_my_referral_code";

export function readRefFromURL(): string | null {
  if (typeof window === "undefined") return null;
  const ref = new URLSearchParams(window.location.search).get("ref");
  if (!ref) return null;
  const clean = ref.toUpperCase().trim();
  if (clean.length < 3 || clean.length > 30) return null;
  try {
    // Only take the first referrer we see — don't overwrite an existing one.
    const existing = localStorage.getItem(REFERRED_BY_KEY);
    if (!existing) localStorage.setItem(REFERRED_BY_KEY, clean);
  } catch { /* ignore */ }
  return clean;
}

export function getReferredBy(): string | null {
  if (typeof window === "undefined") return null;
  try { return localStorage.getItem(REFERRED_BY_KEY); } catch { return null; }
}

export function setMyReferralCode(code: string): void {
  if (typeof window === "undefined" || !code) return;
  try { localStorage.setItem(MY_CODE_KEY, code); } catch { /* ignore */ }
}

export function getMyReferralCode(): string | null {
  if (typeof window === "undefined") return null;
  try { return localStorage.getItem(MY_CODE_KEY); } catch { return null; }
}

export function buildReferralLink(code: string): string {
  return `${SITE_URL}/?ref=${encodeURIComponent(code)}`;
}

export function buildWhatsAppShare(code: string): string {
  const link = buildReferralLink(code);
  const msg = `🚀 Ehen! Check out BankerAI — AI football tips for Nigeria. Verified track record, ${SUPPORTED_LEAGUES} leagues, no wahala. Use my invite: ${link}`;
  return `https://wa.me/?text=${encodeURIComponent(msg)}`;
}
