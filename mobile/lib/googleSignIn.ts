/**
 * Continue with Google in the app, without a new native module.
 *
 * The website has had it since 25 Nov 2026 (web/components/auth/google.tsx);
 * the app still made every member type an emailed code. expo-web-browser
 * would need a new APK, so this opens Google in the phone's browser and
 * comes back through the app's own `bankerai://` scheme, which every
 * installed build already registers: an over-the-air update is enough.
 *
 * supabase-js here uses the implicit flow (no flowType set in lib/supabase),
 * so Supabase returns the session in the link's fragment and the app stores
 * it with setSession. The redirect must be on Supabase's allowed list
 * (Authentication > URL Configuration > Redirect URLs: bankerai://**), or
 * Supabase sends the reader to the website instead.
 */
import { Linking } from "react-native";
import { supabase } from "@/lib/supabase";
import { parseGoogleReturn } from "@/lib/googleReturn";

export const GOOGLE_RETURN = "bankerai://auth-callback";

export async function startGoogleSignIn(): Promise<void> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: GOOGLE_RETURN, skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (!data?.url) throw new Error("Google sign-in did not start.");
  await Linking.openURL(data.url);
}

/** Reads the session out of the link Supabase sent back, and signs in. */
export async function completeGoogleSignIn(url: string): Promise<void> {
  const r = parseGoogleReturn(url);
  if (r.kind === "error") throw new Error(r.message);
  const { error } = r.kind === "session"
    ? await supabase.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token })
    : await supabase.auth.exchangeCodeForSession(r.code);
  if (error) throw error;
}
