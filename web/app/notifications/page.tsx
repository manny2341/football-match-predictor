"use client";

import { Bell, Mail, MessageCircle, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/useSession";
import { whatsappLink, WA_TEMPLATES } from "@/lib/whatsapp";

type Channel = "whatsapp" | "email" | "push";

const CHANNELS: { key: Channel; label: string; desc: string; icon: LucideIcon; ready: boolean }[] = [
  { key: "whatsapp", label: "WhatsApp match reminders", desc: "Get today's picks + kickoff nudges on WhatsApp.", icon: MessageCircle, ready: true },
  { key: "email",    label: "Weekly recap email",         desc: "Every Sunday: hit rate, winners, and the week ahead.", icon: Mail, ready: false },
  { key: "push",     label: "Push notifications",         desc: "Native alerts for high-confidence picks and Coach replies.", icon: Bell, ready: false },
];

export default function NotificationsPage() {
  const { user } = useSession();
  const [prefs, setPrefs] = useState<Record<Channel, boolean>>({ whatsapp: false, email: false, push: false });

  // Preferences persisted to localStorage so the toggle state survives page
  // navigation until a proper server-side sync ships.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("bankerai_notif_prefs");
      if (raw) setPrefs(JSON.parse(raw));
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("bankerai_notif_prefs", JSON.stringify(prefs)); } catch { /* ignore */ }
  }, [prefs]);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-extrabold text-ink-primary"><Bell size={16} strokeWidth={2} aria-hidden="true" /> Notifications</h1>
        <p className="text-ink-secondary text-body-sm mt-2">
          Choose how you want BankerAI to reach you. All channels are opt-in — we never spam.
        </p>
      </div>

      <div className="space-y-3">
        {CHANNELS.map((c) => (
          <div
            key={c.key}
            className="flex items-center gap-4 p-4 rounded-2xl border border-ds-border bg-ds-raised"
          >
            <div className="shrink-0 w-11 h-11 rounded-xl bg-surface-hover border border-outline-subtle grid place-items-center text-lg">
              <c.icon size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-ink-primary font-semibold text-body-sm">{c.label}</span>
                {!c.ready && (
                  <span className="text-[9px] font-bold tracking-widest uppercase px-1.5 py-0.5 rounded-md border border-ds-info/40 bg-ds-info/15 text-ds-info">
                    SOON
                  </span>
                )}
              </div>
              <div className="text-ink-tertiary text-caption leading-snug mt-0.5">{c.desc}</div>
            </div>
            <label className="shrink-0 inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                className="sr-only peer"
                aria-label={c.label}
                checked={prefs[c.key]}
                disabled={!c.ready}
                onChange={(e) => setPrefs((p) => ({ ...p, [c.key]: e.target.checked }))}
              />
              <div className="w-11 h-6 bg-surface-hover peer-checked:bg-ng-green border border-outline-strong rounded-full transition-colors relative peer-disabled:opacity-40">
                <div className="absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-5" />
              </div>
            </label>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-ng-green/30 bg-ng-green/10 p-4">
        <div className="text-ink-primary font-semibold text-body-sm mb-1">Instant channel: WhatsApp</div>
        <div className="text-ink-secondary text-body-sm">
          The fastest way to get today's picks right now — message us on WhatsApp and we'll add you to the daily broadcast.
        </div>
        <a
          href={whatsappLink(user?.email ? `${WA_TEMPLATES.general} My email: ${user.email}` : WA_TEMPLATES.general)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex mt-3 items-center gap-2 bg-ds-accent text-ds-accent-fg font-semibold px-4 py-2.5 rounded-xl hover:brightness-110 active:scale-[0.98] transition-all"
        >
          <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Open WhatsApp
        </a>
      </div>

      <div className="text-center">
        <Link href="/" className="text-caption text-ink-tertiary hover:text-ink-primary underline">← Back to home</Link>
      </div>
    </div>
  );
}
