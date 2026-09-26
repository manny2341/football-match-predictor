import { Bell, Mail, MessageCircle, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { whatsappLink, WA_TEMPLATES } from "@/lib/whatsapp";

const UNAVAILABLE: { label: string; desc: string; icon: LucideIcon }[] = [
  {
    label: "Weekly recap email",
    desc: "Not available. BankerAI currently sends transactional account and payment emails only.",
    icon: Mail,
  },
  {
    label: "Push notifications",
    desc: "Not available. The website does not request browser notification permission.",
    icon: Bell,
  },
];

export default function NotificationsPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
      <header>
        <h1 className="flex items-center gap-2 font-display text-3xl font-extrabold text-ink-primary">
          <Bell size={26} strokeWidth={2} aria-hidden="true" />
          Notifications
        </h1>
        <p className="text-ink-secondary text-body-sm mt-2 max-w-2xl leading-relaxed">
          BankerAI does not currently offer self-service match, recap, or push
          subscriptions. The available contact option and unavailable channels
          are listed plainly below.
        </p>
      </header>

      <section aria-labelledby="available-channel" className="rounded-2xl border border-ds-accent/35 bg-ds-accent/10 p-5">
        <div className="flex items-start gap-4">
          <div className="shrink-0 w-11 h-11 rounded-xl bg-ds-raised border border-ds-border grid place-items-center">
            <MessageCircle size={20} strokeWidth={2} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="available-channel" className="text-ink-primary font-semibold text-body-sm">
                WhatsApp support chat
              </h2>
              <span className="rounded-md border border-ds-accent/40 bg-ds-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-ds-accent">
                Available
              </span>
            </div>
            <p className="mt-1 text-ink-secondary text-body-sm leading-relaxed">
              Open a pre-filled support message to ask about the app or current
              contact options. Opening WhatsApp does not subscribe you or send
              anything until you choose to send the message.
            </p>
            <a
              href={whatsappLink(WA_TEMPLATES.general)}
              target="_blank"
              rel="noopener noreferrer"
              className="motion-press mt-4 inline-flex min-h-11 items-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-110 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
            >
              <MessageCircle size={16} strokeWidth={2} aria-hidden="true" />
              Message support
            </a>
          </div>
        </div>
      </section>

      <section aria-labelledby="unavailable-channels">
        <h2 id="unavailable-channels" className="font-display text-ds-lg font-bold text-ds-fg">
          Not currently available
        </h2>
        <div className="mt-3 space-y-3">
          {UNAVAILABLE.map((channel) => (
            <article
              key={channel.label}
              className="flex items-start gap-4 rounded-2xl border border-ds-border bg-ds-raised p-4"
            >
              <div className="shrink-0 w-11 h-11 rounded-xl bg-surface-hover border border-outline-subtle grid place-items-center">
                <channel.icon size={18} strokeWidth={2} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="text-ink-primary font-semibold text-body-sm">{channel.label}</h3>
                <p className="mt-1 text-ink-tertiary text-caption leading-relaxed">{channel.desc}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <p className="rounded-ds-md border border-ds-border bg-ds-raised p-4 text-ds-sm text-ds-muted leading-relaxed">
        Match and kickoff reminders are not configurable in BankerAI today.
        Check <Link href="/updates" className="text-ds-accent underline underline-offset-4">Product updates</Link>{" "}
        for features that have actually shipped.
      </p>

      <div className="text-center">
        <Link href="/" className="inline-flex min-h-11 items-center text-caption text-ink-tertiary hover:text-ink-primary underline">
          ← Back to home
        </Link>
      </div>
    </div>
  );
}
