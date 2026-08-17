/**
 * Supabase browser client.
 *
 * Uses the public/publishable (client-safe) key. Server-side auth verification
 * happens on the Railway backend via the JWT the browser stores in the
 * Supabase-managed cookie/localStorage after successful login.
 */
import { createBrowserClient } from "@supabase/ssr";

const SUPABASE_URL      = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

let cached: ReturnType<typeof createBrowserClient> | null = null;

export function getSupabase() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error(
      "Missing Supabase env vars — set NEXT_PUBLIC_SUPABASE_URL and " +
      "NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel.",
    );
  }
  if (cached) return cached;
  cached = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      // PKCE flow — Supabase adds `?code=xxx` (query param) to the magic-link
      // redirect instead of `#access_token=xxx` (URL fragment). Query params
      // are readable by server route handlers, so /auth/callback can exchange
      // the code for a session cleanly. Required for Next.js SSR routes.
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return cached;
}

/** True while the SDK env vars are wired but useful for debug badges. */
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);


/**
 * Authorization header for API calls, or {} when signed out.
 *
 * The API used to take the caller's email from the request body or query
 * string and trust it. Sending a subscriber's address returned their tier,
 * and their saved slips. The email is still sent for backwards compatibility,
 * but the server now grants tier and private data only on this token.
 */
// getSession() reads storage and may refresh the token over the network. It
// was being awaited before EVERY api call, serialising that cost onto each
// one. The promise is memoised for the page load instead, so the first call
// pays it and the rest are free; auth changes clear it.
let headerPromise: Promise<Record<string, string>> | null = null;

export function clearAuthHeaderCache(): void {
  headerPromise = null;
}

export async function authHeader(): Promise<Record<string, string>> {
  if (!supabaseConfigured) return {};
  if (headerPromise) return headerPromise;
  const attempt = (async (): Promise<Record<string, string>> => {
    try {
      const { data } = await getSupabase().auth.getSession();
      const token = data.session?.access_token;
      return token ? { Authorization: `Bearer ${token}` } : {};
    } catch {
      return {};
    }
  })();

  // Only memoise a result that HAS a token.
  //
  // This cached whatever the first call returned, for the life of the page,
  // and nothing ever called clearAuthHeaderCache() despite the comment above
  // claiming auth changes did. So if the first call raced the session restore
  // — or happened before sign-in at all — it cached {} permanently, and every
  // authenticated request afterwards went out with no Authorization header.
  // The server correctly answered 401, and /account told the user "your
  // session is fine, the server hiccuped".
  //
  // An empty header is "not known yet", not "signed out". Never cache it.
  const resolved = await attempt;
  headerPromise = resolved.Authorization ? attempt : null;
  return resolved;
}
