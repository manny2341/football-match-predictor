"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Stale-while-revalidate for client reads, without a dependency.
 *
 * A key's last good answer is shown at once, from a cache shared by every
 * component in the tab, and refreshed in the background when it is older than
 * `maxAge`, when the tab regains focus, or when the connection comes back.
 * A failed refresh keeps the last good answer rather than replacing it, and is
 * never cached, so the next trigger tries again.
 */

interface Entry<T> {
  data?: T;
  error?: unknown;
  at: number;
  validating: boolean;
}

const EMPTY: Entry<never> = { at: 0, validating: false };
const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Map<string, Set<() => void>>();

function set<T>(key: string, patch: Partial<Entry<T>>) {
  store.set(key, { ...(store.get(key) ?? EMPTY), ...patch });
  listeners.get(key)?.forEach((fn) => fn());
}

/** Fetch now (deduplicated per key) and publish the result to every reader. */
export function revalidate<T>(key: string, fetcher: () => Promise<T>): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  set(key, { validating: true });
  const job = fetcher()
    .then((data) => set<T>(key, { data, error: undefined, at: Date.now(), validating: false }))
    .catch((error) => set(key, { error, validating: false }))
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

export function useSWR<T>(
  key: string,
  fetcher: () => Promise<T>,
  { maxAge = 60_000 }: { maxAge?: number } = {},
): { data: T | undefined; error: unknown; validating: boolean } {
  const entry = useSyncExternalStore(
    (onChange) => {
      let subs = listeners.get(key);
      if (!subs) listeners.set(key, (subs = new Set()));
      subs.add(onChange);
      return () => { subs!.delete(onChange); };
    },
    () => (store.get(key) ?? EMPTY) as Entry<T>,
    () => EMPTY as Entry<T>,
  );

  useEffect(() => {
    const stale = () => Date.now() - (store.get(key)?.at ?? 0) > maxAge;
    if (stale()) revalidate(key, fetcher);
    const onWake = () => { if (document.visibilityState === "visible" && stale()) revalidate(key, fetcher); };
    window.addEventListener("focus", onWake);
    window.addEventListener("online", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.removeEventListener("focus", onWake);
      window.removeEventListener("online", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
    // The fetcher is identified by its key; a new function identity each
    // render must not refetch.
  }, [key, maxAge]);

  return { data: entry.data, error: entry.error, validating: entry.validating };
}
