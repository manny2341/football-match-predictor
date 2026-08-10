import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

/**
 * The caller's session, read from cookies during a server render.
 *
 * Used so /picks can identify the reader and fetch THEIR slate before the
 * HTML is sent, instead of the browser downloading 404KB of JavaScript,
 * hydrating, finding the session and only then asking for picks — roughly two
 * seconds on a mid-range phone before any prediction appears.
 *
 * Two things to know about doing this in a Server Component:
 *
 *   - It cannot set cookies, so `setAll` is a no-op. Supabase may want to
 *     write a refreshed token; that refresh belongs to the browser client,
 *     which runs moments later and does it properly. Ignoring it here is
 *     correct, not a shortcut.
 *   - Any page calling this is per-user and MUST NOT be cached. Serving one
 *     reader's picks to another would be worse than the tier hole this
 *     session already closed, so callers set `dynamic = "force-dynamic"`.
 */
export async function serverAccessToken(): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!url || !key) return null;

  try {
    const store = await cookies();
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => store.getAll(),
        setAll: () => {
          /* Server Components cannot write cookies — the browser client
             refreshes the session on hydration. */
        },
      },
    });
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    // No session, malformed cookie, or Supabase unreachable. The page renders
    // signed-out and the client takes over — never an error page.
    return null;
  }
}
