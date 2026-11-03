"use client";

import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSupabase, clearAuthHeaderCache } from "@/lib/supabase";

/**
 * Client-side session hook. Returns the currently-logged-in Supabase user
 * (or null). Subscribes to auth state changes so login/logout in another
 * tab updates every tab.
 *
 * Returns:
 *   loading — true until the first response from Supabase
 *   session — full Supabase session object (has access token, refresh token)
 *   user    — convenience alias for session.user
 */
/** Create the users row for a newly signed-in account, once per session.
 *  A magic-link login gives a Supabase session and nothing else — without
 *  this the person exists to Supabase but not to the product. */
const ensuredUsers = new Set<string>();
const ensureRequests = new Map<string, Promise<void>>();

function ensureUserRow(session: Session): Promise<void> {
  const userId = session.user.id;
  if (ensuredUsers.has(userId)) return Promise.resolve();

  const existing = ensureRequests.get(userId);
  if (existing) return existing;

  const request = (async () => {
    try {
      const { getReferredBy } = await import("@/lib/referrals");
      const { getPartnerCode } = await import("@/lib/partnerAttribution");
      const base = process.env.NEXT_PUBLIC_API_URL
        || "https://bankerai-production.up.railway.app";
      const response = await fetch(`${base.replace(/\/$/, "")}/auth/ensure_user`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          referred_by: getReferredBy() || null,
          partner_code: getPartnerCode(),
        }),
      });
      if (response.ok) ensuredUsers.add(userId);
    } catch { /* never block sign-in on this */ }
    finally { ensureRequests.delete(userId); }
  })();

  ensureRequests.set(userId, request);
  return request;
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    let supabase: ReturnType<typeof getSupabase>;
    try {
      supabase = getSupabase();
    } catch {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }: { data: { session: Session | null } }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session) void ensureUserRow(data.session);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event: string, s: Session | null) => {
      if (!mounted) return;
      // There is no separate registration step — the 6-digit code both creates
      // the account and signs you in — so SIGNED_IN is the closest true signal
      // for "account created". Recorded without the address: the funnel needs
      // to know it happened, not who it was.
      if (_event === "SIGNED_IN" && s) {
        void import("@vercel/analytics").then((m) => m.track("account_created", {}));
      }
      // The memoised Authorization header belongs to the PREVIOUS session.
      // Signing in, out, or refreshing a token all invalidate it, and nothing
      // was clearing it — so a user who signed in without a full page reload
      // kept sending the pre-sign-in header and got 401 on every call.
      clearAuthHeaderCache();
      setSession(s);
      // Runs on SIGNED_IN too, so a first-time magic link creates the row.
      if (s) void ensureUserRow(s);
      else if (_event === "SIGNED_OUT") ensuredUsers.clear();
      setLoading(false);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const user: User | null = session?.user || null;
  return { session, user, loading };
}
