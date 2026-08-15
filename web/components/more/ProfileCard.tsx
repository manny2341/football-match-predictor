"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { authHeader } from "@/lib/supabase";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

const TIER_META: Record<string, { label: string; color: string; ring: string; gem: string }> = {
  diamond:  { label: "Diamond Member", color: "text-[#a5f3fc]", ring: "ring-cyan-300/40", gem: "💎" },
  gold:     { label: "Gold Member",    color: "text-ds-warn",       ring: "ring-gold/40",     gem: "🏆" },
  silver:   { label: "Silver Member",  color: "text-slate-200",  ring: "ring-slate-300/30", gem: "🥈" },
  free:     { label: "Free Tier",      color: "text-ink-secondary", ring: "ring-outline-strong", gem: "🟢" },
  // Internal state, shown as Free: it grants the free allowance, and the
  // hourglass told a live user they were still waiting to be let in.
  waitlist: { label: "Free",           color: "text-ink-secondary", ring: "ring-outline-strong", gem: "" },
};

interface Props {
  email: string;
  onSignOut: () => void;
  /** Fired on tap of Manage Account so the sheet can close before Link
   *  navigates. Without this, same-path taps (user already on /account)
   *  leave the sheet mounted with no route change to trigger cleanup —
   *  the button appears dead on second tap. */
  onNavigate?: () => void;
}

export function ProfileCard({ email, onSignOut, onNavigate }: Props) {
  const [tier, setTier] = useState<string | null>(null);

  useEffect(() => {
    if (!email) { setTier(null); return; }
    authHeader().then((h) => fetch(`${API_BASE}/me?email=${encodeURIComponent(email)}`, { cache: "no-store", headers: h }))
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d?.tier) setTier(d.tier); })
      .catch(() => {});
  }, [email]);

  const meta = TIER_META[tier ?? "free"] ?? TIER_META.free;
  // Extract a stable display name from the email local-part.
  const username = (email.split("@")[0] || "you").replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div
      className="relative overflow-hidden rounded-3xl border border-outline-subtle bg-gradient-to-br from-ng-green/10 via-surface-hover to-surface-hover backdrop-blur-xl p-5 shadow-xl"
    >
      {/* Soft light-play */}
      <div className="absolute -top-20 -right-16 w-56 h-56 rounded-full bg-gradient-brand opacity-20 blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute -bottom-24 -left-24 w-56 h-56 rounded-full bg-gold opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />

      <div className="relative flex items-center gap-4">
        {/* Avatar with tier-tinted ring */}
        <div className={`relative shrink-0 rounded-full ring-4 ${meta.ring} transition-all duration-300`}>
          <div className="w-14 h-14 rounded-full bg-gradient-brand grid place-items-center text-white font-display font-bold text-2xl shadow-glow-brand">
            {(email || "?").slice(0, 1).toUpperCase()}
          </div>
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-surface-raised border border-outline-strong grid place-items-center text-sm shadow-md">
            {meta.gem}
          </div>
        </div>

        <div className="flex-1 min-w-0">
          <div className="text-ink-primary font-display font-extrabold text-lg truncate">
            {username}
          </div>
          <div className={`text-caption font-bold uppercase tracking-widest mt-0.5 ${meta.color}`}>
            {tier == null ? "Loading…" : meta.label}
          </div>
          <div className="text-ink-tertiary text-caption mt-0.5 truncate">{email}</div>
        </div>
      </div>

      <div className="relative mt-4 pt-4 border-t border-outline-subtle/70 flex items-center gap-2">
        <Link
          href="/account"
          onClick={onNavigate}
          className="motion-press flex-1 text-center bg-gradient-brand text-white text-body-sm font-semibold py-2.5 rounded-xl shadow-glow-brand hover:brightness-110 transition-all duration-200"
        >
          Manage Account →
        </Link>
        <button
          onClick={onSignOut}
          className="shrink-0 text-caption font-semibold text-ink-tertiary hover:text-danger hover:border-danger/40 px-4 py-2.5 border border-outline-subtle rounded-xl transition-colors duration-200 min-h-[48px]"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
