"use client";

import { Mail, MessageCircle, MessageSquare, Users } from "lucide-react";
import { whatsappLink, SUPPORT_EMAIL, WA_TEMPLATES, COMMUNITY_LINK } from "@/lib/whatsapp";

interface Props {
  onLiveChat: () => void;
}

const BASE = "motion-press flex items-center gap-2 p-3 rounded-xl border transition-all duration-200 min-h-[48px] text-body-sm font-semibold";

export function SupportBlock({ onLiveChat }: Props) {
  return (
    <div className="rounded-2xl border border-outline-subtle bg-surface-base/60 backdrop-blur-sm p-4 shadow-md space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-lg" aria-hidden="true">🛟</span>
        <div>
          <div className="text-ink-primary font-semibold text-body-sm">Contact support</div>
          <div className="text-ink-tertiary text-caption">
            Use WhatsApp or email for account help, or send feedback here.
          </div>
        </div>
      </div>
      {/* The community sits above the support row, not inside it — it is not a
          support channel and grouping it with two would imply it is. */}
      <a
        href={COMMUNITY_LINK}
        target="_blank"
        rel="noopener noreferrer"
        className={`${BASE} w-full bg-ng-green/8 border-ng-green/30 text-ds-accent hover:bg-ng-green/15`}
      >
        <span aria-hidden="true"><Users size={16} strokeWidth={2} /></span>
        <span>Join the BankerAI community</span>
      </a>
      <div className="grid grid-cols-3 gap-2">
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className={`${BASE} bg-info/8 border-info/30 text-info hover:bg-info/15`}
        >
          <span aria-hidden="true"><Mail size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>Email</span>
        </a>
        <a
          href={whatsappLink(WA_TEMPLATES.general)}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BASE} bg-ng-green/10 border-ng-green/40 text-ds-accent hover:bg-ng-green/20`}
        >
          <span aria-hidden="true"><MessageCircle size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>WhatsApp</span>
        </a>
        <button
          onClick={onLiveChat}
          className={`${BASE} bg-gold/10 border-gold/40 text-ds-warn hover:bg-gold/20 w-full`}
        >
          <span aria-hidden="true"><MessageSquare size={16} strokeWidth={2} aria-hidden="true" /></span>
          <span>Feedback</span>
        </button>
      </div>
    </div>
  );
}
