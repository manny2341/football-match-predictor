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
