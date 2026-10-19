"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import {
  DEFAULT_PREFS,
  hasPreferences,
  loadPreferences,
  normalisePreferences,
  savePreferences,
  type UserPreferences,
} from "@/lib/preferences";

/**
 * Preferences available immediately from the device, then reconciled with
 * the authenticated account. `identity === undefined` means auth is still
 * restoring; `null` means the user is signed out.
 */
export function usePreferences(identity: string | null | undefined) {
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFS);
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [syncError, setSyncError] = useState(false);

  useEffect(() => {
    if (identity === undefined) return;
    let cancelled = false;
    const local = loadPreferences();
    const localConfigured = hasPreferences();
    setPreferences(local);
    setConfigured(localConfigured);
    setSyncError(false);

    if (identity === null) {
      setReady(true);
      return () => { cancelled = true; };
    }

    setReady(false);
    (async () => {
      try {
        const remote = await api.preferences();
        if (cancelled) return;
        if (remote.updated_at) {
          const normalized = normalisePreferences(remote.preferences);
          setPreferences(normalized);
          setConfigured(true);
          try { savePreferences(normalized); } catch { /* account remains authoritative */ }
        } else if (localConfigured) {
          // First sync after this feature launched: preserve the choices that
          // already existed on the device instead of replacing them with DB
          // defaults added by the old schema migration.
          const saved = await api.savePreferences(local);
          if (cancelled) return;
          const normalized = normalisePreferences(saved.preferences);
          setPreferences(normalized);
          setConfigured(true);
          try { savePreferences(normalized); } catch { /* state still has it */ }
        } else {
          const normalized = normalisePreferences(remote.preferences);
          setPreferences(normalized);
        }
      } catch {
        if (!cancelled) setSyncError(true);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => { cancelled = true; };
  }, [identity]);

  const persist = useCallback(async (next: UserPreferences) => {
    const normalized = normalisePreferences(next);
    let localFailed = false;
    try { savePreferences(normalized); } catch { localFailed = true; }
    setPreferences(normalized);
    setConfigured(true);
    setSyncError(false);

    if (typeof identity === "string") {
      try {
        const saved = await api.savePreferences(normalized);
        const canonical = normalisePreferences(saved.preferences);
        setPreferences(canonical);
        try { savePreferences(canonical); } catch { localFailed = true; }
      } catch (error) {
        setSyncError(true);
        throw error;
      }
    }
    if (localFailed && identity === null) {
      throw new Error("Device storage is unavailable.");
    }
    return normalized;
  }, [identity]);

  return { preferences, ready, configured, syncError, persist };
}
