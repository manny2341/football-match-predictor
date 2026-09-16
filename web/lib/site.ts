/**
 * Single source of truth for the public site URL.
 *
 * Set `NEXT_PUBLIC_SITE_URL` on Vercel to swap this without a code deploy —
 * useful when a custom domain gets suspended/moved and we need to fall back
 * to the raw Vercel URL fast. Fallback is the Vercel deployment URL so a
 * missing env var doesn't crash SSR.
 */
export const SITE_URL =
  (process.env.NEXT_PUBLIC_SITE_URL || "https://bankerai-app.vercel.app").replace(/\/$/, "");

/**
 * The address customers are told to write to.
 *
 * It was hardcoded in fourteen places, four of them legal pages — Terms,
 * Privacy, Responsible Use, and the account-deletion page Google Play
 * requires to be reachable. Changing mailbox therefore meant a grep, and
 * missing one meant publishing a dead contact address in a policy document.
 *
 * NEXT_PUBLIC_SUPPORT_EMAIL is inlined at BUILD time, so changing it needs a
 * redeploy, not just an env edit — Vercel serves cached builds otherwise.
 */
export const SUPPORT_EMAIL =
  (process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "oitechdev@bankerai.ng").trim();

/** mailto: with an optional prefilled subject. */
export const supportMailto = (subject?: string) =>
  `mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
