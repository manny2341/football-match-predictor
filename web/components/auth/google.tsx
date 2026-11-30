"use client";

/**
 * Continue with Google, shared by the sign-in card (AuthPanel) and the
 * sign-up card Predict shows when a visitor's free allowance runs out.
 * Supabase hands the reader to Google and back through /auth/callback,
 * which exchanges the code and runs the account bootstrap.
 */
import { getSupabase } from "@/lib/supabase";

/**
 * Google refuses to sign anyone in from an app's built-in browser (its
 * "disallowed_useragent" error), which is where a link tapped inside
 * Instagram, Facebook, TikTok or Snapchat opens. Readers arrive from social
 * links, so say so before they hit Google's error page. X, Telegram and
 * WhatsApp open links in the system browser view, which Google allows.
 */
export function inEmbeddedBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /FBAN|FBAV|FB_IAB|Instagram|musical_ly|BytedanceWebview|TikTok|Snapchat|Line\//i.test(ua)
    || /Android.*; wv\)/.test(ua);
}

/** Where Continue with Google comes back to. */
export function googleCallbackUrl(next: string): string {
  const u = new URL("/auth/callback", window.location.origin);
  u.searchParams.set("flow", "google");
  u.searchParams.set("next", next);
  return u.toString();
}

/** Leaves for Google; resolves only if Supabase refused to start. */
export async function startGoogleSignIn(next: string): Promise<void> {
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: googleCallbackUrl(next) },
  });
  if (error) throw error;
}

/** Google's four-colour "G", as its sign-in branding guidelines require. */
export function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
