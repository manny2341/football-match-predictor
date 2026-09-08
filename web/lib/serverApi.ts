/**
 * Server-side reads for the initial render.
 *
 * Why this exists separately from lib/api.ts: that module imports the browser
 * Supabase client and carries the whole client fallback chain. It cannot run
 * in a server component, and it should not — the point here is to have the
 * first useful football data already in the HTML, not to re-run the client's
 * retry logic on the server.
 *
 * Measured on a throttled Pixel 5 (4x CPU, 1.6Mbps): the shell painted at
 * 1.1s but the first API call did not leave until ~2.2s, because nothing is
 * fetched until 404KB of JavaScript has downloaded and hydrated. Fetching
 * here removes that gap entirely for the data the page opens with.
 *
 * Rules:
 *   - Public data only. Anything tier-gated or personal must stay on the
 *     client, where the caller's token is, or be fetched per-request with
 *     that caller's session — never cached across users.
 *   - Never throw. A failed server fetch returns null and the client fetches
 *     as it always did, so a slow API degrades to today's behaviour rather
 *     than a blank page or a 500.
 */

const API_BASE =
  (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

/** Seconds a server-rendered payload may be reused. Picks change on the daily
 *  refresh; a minute of staleness is invisible next to a 2s wait. */
const REVALIDATE_SECONDS = 60;

async function get<T>(path: string, revalidate = REVALIDATE_SECONDS): Promise<T | null> {
  try {
    const r = await fetch(`${API_BASE}${path}`, {
      headers: { "Content-Type": "application/json" },
      next: { revalidate },
      // The server render must not hang on a cold Railway container. If this
      // budget is missed the page still ships, just without seeded data.
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export function serverLeaderboard<T>(): Promise<T | null> {
  return get<T>("/leaderboard");
}

export function serverPicksHistory<T>(n = 500): Promise<T | null> {
  return get<T>(`/picks/history?n=${n}`);
}

export function serverLeagues<T>(): Promise<T | null> {
  return get<T>("/leagues", 3600);
}

/** The public (signed-out) slate. Safe to cache — it is the same for everyone.
 *  A signed-in reader's larger slate is fetched on the client with their
 *  token, replacing this one. */
export function serverPublicPicks<T>(n = 25): Promise<T | null> {
  return get<T>(`/picks?mode=upcoming&n=${n}`);
}


/**
 * The caller's own slate, fetched with their token during the server render.
 *
 * NEVER cached. The response is personal — tier-gated pick counts, and soon
 * personalised ordering — so it is fetched per request with `no-store`, and
 * every page using it must be `force-dynamic`. Caching this would serve one
 * subscriber's picks to another.
 *
 * A shorter budget than the client's: the reader is waiting on the HTML, so a
 * slow API must cost the seed, not the page. On timeout the client fetches as
 * it always did and the page is no worse than before this existed.
 */
export async function serverPicksForCaller<T>(
  token: string | null,
  n = 30,
): Promise<T | null> {
  try {
    const r = await fetch(`${API_BASE}/picks?mode=upcoming&n=${n}`, {
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}
