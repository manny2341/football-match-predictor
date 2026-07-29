"use client";

import { Mail, MessageCircle, MessageSquare } from "lucide-react";
import { whatsappLink, SUPPORT_EMAIL, WA_TEMPLATES } from "@/lib/whatsapp";

interface Props {
  userEmail: string;
  premium?: boolean;
  onLiveChat?: () => void;
}

/**
 * VIP Support block for the account page. Displays average response time,
 * 24/7 availability, live/offline status dot, and the three contact
 * channels (WhatsApp / Email / Live Chat).
 */
export function PrioritySupportCard({ userEmail, premium, onLiveChat }: Props) {
  const accent = premium ? "text-gold" : "text-ng-green-light";
  const bg = premium
    ? "from-gold/8 via-transparent to-transparent border-gold/30"
    : "from-ng-green/8 via-transparent to-transparent border-ng-green/30";

  return (
    <div className={`rounded-3xl border p-5 bg-gradient-to-br ${bg}`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className={`text-caption uppercase tracking-widest font-bold ${accent}`}>
            {premium ? "Priority Support" : "Support"}
          </div>
          <h3 className="font-display font-bold text-ink-primary text-lg mt-1">
            {premium ? "Priority Diamond Support" : "Get help fast"}
          </h3>
          <p className="text-body-sm text-ink-secondary mt-1 leading-relaxed max-w-md">
            {premium
              ? "Diamond members receive the fastest response times. Skip the queue."
              : "Naija-first support. Reply usually within an hour on WhatsApp."}
          </p>
        </div>
        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-ng-green/10 border border-ng-green/40 text-ng-green-light text-caption font-semibold">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full rounded-full bg-ng-green-light opacity-60 animate-ping" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-ng-green-light" />
          </span>
          Online
        </span>
      </div>

      {/* Stats */}
      <div className="mt-4 pt-4 border-t border-outline-subtle/70 grid grid-cols-2 gap-4">
        <div>
          <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">Avg response</div>
          <div className={`font-display text-lg font-extrabold mt-0.5 ${accent}`}>
            {premium ? "< 15 min" : "< 1 hour"}
          </div>
        </div>
        <div>
          <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">Availability</div>
          <div className="font-display text-lg font-extrabold text-ink-primary mt-0.5">24 / 7</div>
        </div>
      </div>

      {/* Channels */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <a
          href={whatsappLink(`Hi BankerAI — ${userEmail}${premium ? "( Diamond)" : ""}. I need help with: `)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-ng-green/10 border border-ng-green/40 text-ng-green-light font-semibold hover:bg-ng-green/20 active:scale-[0.97] transition-all min-h-[64px] text-caption"
        >
          <span className="text-lg" aria-hidden="true"><MessageCircle size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>WhatsApp</span>
        </a>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(premium ? "Diamond support" : "Support")}`}
          className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-info/10 border border-info/40 text-info font-semibold hover:bg-info/20 active:scale-[0.97] transition-all min-h-[64px] text-caption"
        >
          <span className="text-lg" aria-hidden="true"><Mail size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>Email</span>
        </a>
        <button
          onClick={onLiveChat ?? (() => window.dispatchEvent(new Event("open-feedback")))}
          className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-gold/10 border border-gold/40 text-gold font-semibold hover:bg-gold/20 active:scale-[0.97] transition-all min-h-[64px] text-caption"
        >
          <span className="text-lg" aria-hidden="true"><MessageSquare size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>Live chat</span>
        </button>
      </div>
      {/* Fallback for missing template import — keeps tree-shake happy */}
      <span className="hidden">{WA_TEMPLATES.general}</span>
    </div>
  );
}
