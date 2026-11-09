"use client";

import { useEffect, useState } from "react";
import { Gift, MessageCircle } from "lucide-react";
import { authHeader } from "@/lib/supabase";
import { buildReferralLink, buildWhatsAppShare } from "@/lib/referrals";

/**
 * The member's invite link, what an invite earns, and how many have.
 *
 * Rendered on /account and /settings, which each carried their own copy of
 * this card. The reward numbers come from GET /referrals/me, which reads them
 * from nigeria/config.py, so the card can never promise a reward the server
 * would not grant. If that read fails the card still offers the link, and
 * simply says nothing about rewards.
 */
interface ReferralSummary {
  joined: number;
  qualified: number;
  days_this_month: number;
  reward_days: number;
  reward_tier: string;
  monthly_cap_days: number;
}

export function ReferralCard({
  code, headingLevel = "h3", showCode = false, className = "",
}: {
  code: string;
  headingLevel?: "h2" | "h3";
  showCode?: boolean;
  className?: string;
}) {
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const base = (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app").replace(/\/$/, "");
    authHeader()
      .then((headers) => fetch(`${base}/referrals/me`, { cache: "no-store", headers }))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d) setSummary(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [code]);

  const Heading = headingLevel;
  const link = buildReferralLink(code);
  const tierLabel = summary ? summary.reward_tier.charAt(0).toUpperCase() + summary.reward_tier.slice(1) : "";

  return (
    <section className={`rounded-2xl border border-ng-green/30 p-5 ${className}`}>
      <div className="flex items-center gap-2 mb-1">
        <Gift size={16} strokeWidth={2} aria-hidden="true" />
        <Heading className="font-display font-bold text-ink-primary">Invite friends, earn {tierLabel || "free days"}</Heading>
      </div>
      {summary ? (
        <p className="text-ink-secondary text-body-sm mb-3">
          Each friend who signs up with your link and checks a match in the Match
          Predictor gives you <b className="text-ink-primary">{summary.reward_days} days of {tierLabel}</b>,
          up to {summary.monthly_cap_days} days a month. Already on a plan? The days are added to it.
        </p>
      ) : (
        <p className="text-ink-secondary text-body-sm mb-3">
          Share this link so friends land on Match Predictor and try a fixture for themselves.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <code className="flex-1 min-w-0 bg-surface-base border border-outline-subtle rounded-lg px-3 py-2 text-caption text-ink-primary break-all font-mono">
          {link}
        </code>
        <button
          type="button"
          onClick={() => {
            setCopyError(null);
            if (!navigator.clipboard) {
              setCopyError("Copy is not available in this browser. Select the link manually.");
              return;
            }
            navigator.clipboard.writeText(link).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }).catch(() => setCopyError("Could not copy the link. Select it manually."));
          }}
          className="motion-press min-h-11 bg-surface-hover border border-outline-subtle hover:border-outline-strong text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-lg transition-colors"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {copyError && <p role="alert" className="text-caption text-danger mb-3">{copyError}</p>}

      <a
        href={buildWhatsAppShare(code)}
        target="_blank"
        rel="noopener noreferrer"
        className="motion-press inline-flex min-h-11 items-center gap-2 bg-gradient-brand text-white font-semibold px-4 py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all text-body-sm"
      >
        <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share on WhatsApp
      </a>

      {summary && (
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center" aria-label="Your invites">
          {[
            { label: "Joined", value: summary.joined },
            { label: "Checked a match", value: summary.qualified },
            { label: "Days earned this month", value: summary.days_this_month },
          ].map((s) => (
            <div key={s.label} className="rounded-lg border border-outline-subtle bg-surface-base px-2 py-2">
              <dt className="text-caption text-ink-tertiary">{s.label}</dt>
              <dd className="font-display text-h3 font-bold text-ink-primary tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {showCode && (
        <div className="text-caption text-ink-tertiary mt-3">
          Your code: <span className="font-mono text-ink-primary">{code}</span>
        </div>
      )}
    </section>
  );
}
