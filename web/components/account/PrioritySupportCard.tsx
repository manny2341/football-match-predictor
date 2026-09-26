"use client";

import { Mail, MessageCircle, MessageSquare } from "lucide-react";
import { whatsappLink, SUPPORT_EMAIL, WA_TEMPLATES } from "@/lib/whatsapp";

interface Props {
  userEmail: string;
  premium?: boolean;
  onLiveChat?: () => void;
}

/**
 * Support channels for the account page. This deliberately avoids inventing
 * availability or response-time guarantees that are not backed by a service
 * status system.
 */
export function PrioritySupportCard({ userEmail, premium, onLiveChat }: Props) {
  const accent = premium ? "text-ds-warn" : "text-ds-accent";
  const bg = premium
    ? "from-gold/8 via-transparent to-transparent border-gold/30"
    : "from-ng-green/8 via-transparent to-transparent border-ng-green/30";

  return (
    <div className={`rounded-3xl border p-5 bg-gradient-to-br ${bg}`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className={`text-caption uppercase tracking-widest font-bold ${accent}`}>
            Support
          </div>
          <h3 className="font-display font-bold text-ink-primary text-lg mt-1">
            Contact BankerAI
          </h3>
          <p className="text-body-sm text-ink-secondary mt-1 leading-relaxed max-w-md">
            Use WhatsApp or email for account help, or send feedback from this page.
          </p>
        </div>
      </div>

      {/* Channels */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <a
          href={whatsappLink(`Hi BankerAI — ${userEmail}${premium ? "( Diamond)" : ""}. I need help with: `)}
          target="_blank"
          rel="noopener noreferrer"
          className="motion-press flex flex-col items-center gap-1.5 p-3 rounded-xl bg-ng-green/10 border border-ng-green/40 text-ds-accent font-semibold hover:bg-ng-green/20 transition-all min-h-[64px] text-caption"
        >
          <span className="text-lg" aria-hidden="true"><MessageCircle size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>WhatsApp</span>
        </a>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(premium ? "Diamond support" : "Support")}`}
          className="motion-press flex flex-col items-center gap-1.5 p-3 rounded-xl bg-info/10 border border-info/40 text-info font-semibold hover:bg-info/20 transition-all min-h-[64px] text-caption"
        >
          <span className="text-lg" aria-hidden="true"><Mail size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>Email</span>
        </a>
        <button
          onClick={onLiveChat ?? (() => window.dispatchEvent(new Event("open-feedback")))}
          className="motion-press flex flex-col items-center gap-1.5 p-3 rounded-xl bg-gold/10 border border-gold/40 text-ds-warn font-semibold hover:bg-gold/20 transition-all min-h-[64px] text-caption"
        >
          <span className="text-lg" aria-hidden="true"><MessageSquare size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>Feedback</span>
        </button>
      </div>
      {/* Fallback for missing template import — keeps tree-shake happy */}
      <span className="hidden">{WA_TEMPLATES.general}</span>
    </div>
  );
}
