"use client";

import { useEffect, useState } from "react";
import { Gift, MessageCircle, X } from "lucide-react";
import { track } from "@vercel/analytics";
import { authHeader } from "@/lib/supabase";
import { buildWhatsAppShare } from "@/lib/referrals";

/**
 * A member's invite link, shown at a moment they are getting value.
 *
 * The referral reward has been live since 9 Nov 2026 (days of Silver per
 * friend who signs up and checks a match), but the link only appeared on
 * /account and /settings, pages people visit to change something, not to
 * share something. This shows it where the product just did its job: under a
 * member's third (or later) Match Predictor result of the day.
 *
 * Renders nothing unless the reader is signed in and GET /referrals/me
 * answers, so the reward numbers always come from the server
 * (nigeria/config.py). Dismissed for 7 days at a time, per browser.
 */
const DISMISS_KEY = "bankerai_referral_nudge_dismissed_at";
const DISMISS_DAYS = 7;

interface Summary {
  referral_code: string;
  reward_days: number;
  reward_tier: string;
  monthly_cap_days: number;
}

function dismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

export function ReferralNudge({ placement }: { placement: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (dismissedRecently()) return;
    let cancelled = false;
    const base = (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app").replace(/\/$/, "");
    authHeader()
      .then((headers) => fetch(`${base}/referrals/me`, { cache: "no-store", headers }))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.referral_code) return;
        setSummary(d);
        setHidden(false);
        track("referral_nudge_shown", { placement });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [placement]);

  if (hidden || !summary) return null;
  const tier = summary.reward_tier.charAt(0).toUpperCase() + summary.reward_tier.slice(1);

  return (
    <aside
      aria-label="Invite a friend"
      className="relative rounded-ds-lg border border-ds-accent/40 bg-ds-accent/5 p-4 pr-12"
    >
      <button
        type="button"
        aria-label="Hide this for a week"
        onClick={() => {
          try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
          setHidden(true);
          track("referral_nudge_dismissed", { placement });
        }}
        className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-ds-md text-ds-muted hover:bg-ds-hover hover:text-ds-fg"
      >
        <X size={16} aria-hidden="true" />
      </button>
      <div className="flex items-start gap-3">
        <Gift size={18} className="mt-0.5 shrink-0 text-ds-accent" aria-hidden="true" />
        <div className="min-w-0 space-y-2">
          <p className="text-ds-sm font-semibold text-ds-fg">
            Know someone who&apos;d use this?
          </p>
          <p className="text-ds-sm text-ds-muted">
            Each friend who joins with your link and checks a match gives you{" "}
            <b className="text-ds-fg">{summary.reward_days} days of {tier}</b>, up to{" "}
            {summary.monthly_cap_days} days a month.
          </p>
          <a
            href={buildWhatsAppShare(summary.referral_code)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => track("referral_nudge_share", { placement })}
            className="inline-flex min-h-11 items-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-110"
          >
            <MessageCircle size={16} aria-hidden="true" /> Share on WhatsApp
          </a>
        </div>
      </div>
    </aside>
  );
}
