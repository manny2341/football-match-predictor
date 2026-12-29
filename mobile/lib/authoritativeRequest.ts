import type { WidenedFeed } from "../../shared/widenedFeed";

export class AuthoritativeApiError extends Error {
  readonly path: string;
  readonly status: number | null;

  constructor(path: string, status: number | null, cause?: unknown) {
    super(
      status === null
        ? "BankerAI could not be reached. Check your connection and try again."
        : `BankerAI could not load this data (${status}). Try again shortly.`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "AuthoritativeApiError";
    this.path = path;
    this.status = status;
  }
}

export function authoritativeErrorMessage(error: unknown): string {
  return error instanceof AuthoritativeApiError
    ? "BankerAI could not load verified picks. Try again shortly."
    : "Verified picks are temporarily unavailable. Try again shortly.";
}

export async function fetchAuthoritativeJson<T>(
  baseUrl: string,
  path: string,
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, init);
  } catch (error) {
    throw new AuthoritativeApiError(path, null, error);
  }

  if (!response.ok) {
    throw new AuthoritativeApiError(path, response.status);
  }

  try {
    return await response.json() as T;
  } catch (error) {
    throw new AuthoritativeApiError(path, response.status, error);
  }
}

export async function fetchAccountablePicks<T>(
  baseUrl: string,
  params: { n?: number } = {},
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<T[]> {
  return (await fetchPicksFeed<T>(baseUrl, params, init, fetchImpl)).picks;
}

/** The picks, and whether they had to come from outside the reader's saved
 *  leagues and markets because nothing there matched. */
export async function fetchPicksFeed<T>(
  baseUrl: string,
  params: { n?: number } = {},
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<{ picks: T[]; widened: WidenedFeed }> {
  const query = new URLSearchParams();
  query.set("mode", "upcoming");
  if (params.n !== undefined) query.set("n", String(params.n));
  const path = `/picks?${query.toString()}`;
  const envelope = await fetchAuthoritativeJson<unknown>(
    baseUrl,
    path,
    init,
    fetchImpl,
  );
  if (!envelope || typeof envelope !== "object" || !Array.isArray((envelope as { picks?: unknown }).picks)) {
    throw new AuthoritativeApiError(path, 200);
  }
  const { picks, preferences_widened } = envelope as { picks: T[]; preferences_widened?: WidenedFeed };
  return { picks, widened: preferences_widened ?? null };
}

/** The accumulator's source: the same pool the website builds from. Unlike
 *  /picks it carries real kickoff times and drops fixtures that have started,
 *  so a slip is built only from matches that can still be backed. */
export async function fetchAccumulatorPool<T>(
  baseUrl: string,
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<{ picks: T[]; widened: WidenedFeed }> {
  const path = "/picks/pool?mode=upcoming";
  const envelope = await fetchAuthoritativeJson<unknown>(baseUrl, path, init, fetchImpl);
  if (!envelope || typeof envelope !== "object" || !Array.isArray((envelope as { picks?: unknown }).picks)) {
    throw new AuthoritativeApiError(path, 200);
  }
  const { picks, preferences_widened } = envelope as { picks: T[]; preferences_widened?: WidenedFeed };
  return { picks, widened: preferences_widened ?? null };
}

export interface PublishedHistoryEnvelope<T> {
  picks: T[];
  all_time: { graded: number; hits: number; first_graded: string | null } | null;
  latest_graded_date: string | null;
  pending_count: number;
  unresolvable_count: number;
  stored_total: number;
}

export async function fetchPublishedHistory<T>(
  baseUrl: string,
  params: { n?: number; gradedOnly?: boolean } = {},
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<PublishedHistoryEnvelope<T>> {
  const query = new URLSearchParams();
  if (params.n !== undefined) query.set("n", String(params.n));
  query.set("graded_only", String(params.gradedOnly ?? true));
  const path = `/picks/history?${query.toString()}`;
  const envelope = await fetchAuthoritativeJson<unknown>(baseUrl, path, init, fetchImpl);
  if (!envelope || typeof envelope !== "object" || !Array.isArray((envelope as { picks?: unknown }).picks)) {
    throw new AuthoritativeApiError(path, 200);
  }
  return envelope as PublishedHistoryEnvelope<T>;
}
