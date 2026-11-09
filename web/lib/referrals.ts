/**
 * Client side of the referral loop.
 *
 * 1. Read `?ref=CODE` from any URL and keep the first one in localStorage.
 * 2. Send it as `referred_by` on /auth/ensure_user, which records the
 *    referral server-side when the account is created.
 * 3. Give each member their own code and shareable link (ReferralCard).
 *
 * The reward is server-side (nigeria/referral_rewards.py): the inviter earns
 * days of access when the friend makes a first signed-in Match Predictor
 * check. Nothing here can grant or claim it.
 */

import { SITE_URL } from "./site";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

const REFERRED_BY_KEY = "bankerai_referred_by";
const MY_CODE_KEY     = "bankerai_my_referral_code";
const WELCOME_PENDING_KEY = "bankerai_referral_welcome_pending";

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
    // One-time activation handoff: if the visitor chooses Sign in from the
    // nav instead of using the predictor first, Login still knows to return
    // them to the feature they were invited to try. Consumed after sign-in so
    // future ordinary logins go to Account as before.
    localStorage.setItem(WELCOME_PENDING_KEY, "1");
  } catch { /* ignore */ }
  return clean;
}

export function consumeReferralWelcome(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const pending = localStorage.getItem(WELCOME_PENDING_KEY) === "1";
    if (pending) localStorage.removeItem(WELCOME_PENDING_KEY);
    return pending;
  } catch { return false; }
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
  // An invite should demonstrate the product's most personal feature first,
  // not drop a new visitor into a general marketing page. The ref remains in
  // the URL so ReferralTracker can attribute the signup exactly as before.
  return `${SITE_URL}/predict?ref=${encodeURIComponent(code)}&welcome=match-predictor`;
}

export function buildWhatsAppShare(code: string): string {
  const link = buildReferralLink(code);
  const msg = `Try BankerAI's Match Predictor: choose a fixture, compare the model's probabilities and fair odds, then make your own decision. It covers ${SUPPORTED_LEAGUES} leagues and every published pick stays on the track record. Use my invite: ${link}`;
  return `https://wa.me/?text=${encodeURIComponent(msg)}`;
}
