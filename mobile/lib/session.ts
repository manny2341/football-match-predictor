/**
 * Signed-in state shared by every screen, plus the post-sign-in account row.
 *
 * A Supabase sign-in creates an auth identity and nothing else. The website
 * calls /auth/ensure_user after sign-in so a first-time member gets a `users`
 * row (tier, referral and partner attribution). The app must do the same, or
 * someone who first signs up here exists to Supabase but not to BankerAI.
 * Its answer also carries the tier, which the account card shows.
 */
import { useEffect, useState } from "react";
import { supabase, supabaseConfigured, type Session } from "@/lib/supabase";
import { API_BASE } from "@/lib/api";

export interface SessionState {
  session: Session | null;
  email: string | null;
  tier: string | null;
  loading: boolean;
}

let state: SessionState = { session: null, email: null, tier: null, loading: supabaseConfigured };
const listeners = new Set<(s: SessionState) => void>();
const ensured = new Map<string, string | null>();

function publish(next: Partial<SessionState>) {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn(state));
}

async function ensureUser(session: Session): Promise<void> {
  const id = session.user.id;
  if (ensured.has(id)) { publish({ tier: ensured.get(id) ?? null }); return; }
  try {
    const r = await fetch(`${API_BASE}/auth/ensure_user`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ referred_by: null, partner_code: null }),
    });
    if (r.ok) {
      const body = (await r.json()) as { tier?: string };
      ensured.set(id, body.tier ?? null);
      publish({ tier: body.tier ?? null });
    }
  } catch { /* never block sign-in on this */ }
}

function apply(session: Session | null) {
  publish({ session, email: session?.user.email ?? null, loading: false, tier: session ? state.tier : null });
  if (session) void ensureUser(session);
}

if (supabaseConfigured) {
  supabase.auth.getSession().then(({ data }) => apply(data.session)).catch(() => publish({ loading: false }));
  supabase.auth.onAuthStateChange((_event, session) => apply(session));
}

export function useSession(): SessionState {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}

/** Sign out of THIS phone only. The default (scope "global") revoked the
 *  account's sessions everywhere, so signing out of the app also signed the
 *  reader out of bankerai.ng on every browser; the web changed to "local" on
 *  23 Nov 2026 (8522d59) and the app now matches. */
export async function signOut(): Promise<void> {
  await supabase.auth.signOut({ scope: "local" });
}

/** Sign out on every phone and browser: revokes the account's refresh tokens,
 *  for a lost phone or a shared password. A separate, confirmed action. */
export async function signOutEverywhere(): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) throw error;
}
