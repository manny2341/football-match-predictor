"use client";

import { BookOpen, Mail, MessageCircle, MessageSquare, Users } from "lucide-react";

import Link from "next/link";
import { whatsappLink, SUPPORT_EMAIL, WA_TEMPLATES, COMMUNITY_LINK } from "@/lib/whatsapp";
import { SUPPORTED_LEAGUES, TRAINING_MATCHES } from "@/lib/trackRecord";
import { FREE_PREDICTS_PER_DAY, formatPickAllowance, formatPredictorAllowance, tierByKey } from "@/lib/tiers";

const free = tierByKey("free")!;
const silver = tierByKey("silver")!;
const gold = tierByKey("gold")!;
const diamond = tierByKey("diamond")!;

const FAQ = [
  {
    q: "How does BankerAI generate picks?",
    a: `Every pick is scored by the trained model pipeline using ${TRAINING_MATCHES.toLocaleString()} historical matches across ${SUPPORTED_LEAGUES} domestic leagues. Scoreline markets use Poisson estimates with a Dixon–Coles low-score correction. We publish the fair odds implied by each model probability so you can compare them with a real bookmaker quote.`,
  },
  {
    q: "How accurate is the model?",
    a: "See the live number on the Track Record page. Picks are written to the record before kickoff and the site serves that stored slate, so every pick you saw is graded and counted — losses included.",
  },
  {
    q: "What do the tiers cost?",
    a: `Free includes ${free.picks_per_day} and ${FREE_PREDICTS_PER_DAY} Match Predictor analyses per day. Silver includes ${formatPickAllowance(silver)}, ${formatPredictorAllowance(silver)}, all supported markets, Quick Build and Build Your Own accumulators, and 10 Coach questions per day. Gold includes ${formatPickAllowance(gold)}, ${formatPredictorAllowance(gold)}, 30 Coach questions and 20 match audits per day. Diamond includes ${formatPickAllowance(diamond)}, ${formatPredictorAllowance(diamond)}, the Diamond Accumulator Lab, full correct-score breakdown and 110 Coach questions per day. Reopening the same fixture does not consume another analysis. Allowances reset at 00:00 UTC. The pricing page shows the current server-supplied prices.`,
  },
  {
    q: "Can I bet through BankerAI?",
    a: "No — we are strictly informational. You place your own bets with your bookmaker. We just help you decide when the price is right.",
  },
  {
    q: "What if my leagues have no picks?",
    a: "Some leagues go off-season (May–July for the European top-5). During those weeks the model shows fresh picks from summer competitions instead. Try widening your league selection in Preferences.",
  },
  {
    q: "How do I cancel?",
    a: "If your account has a recurring Paystack subscription, open Account and choose Cancel renewal. The server verifies your signed-in identity and keeps access active until the current paid period ends. One-off payments do not renew automatically. Contact support for payment disputes or refund questions.",
  },
];

export default function HelpPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-extrabold text-ink-primary"><span className="inline-flex items-center gap-2"><MessageCircle size={26} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />Help Centre</span></h1>
        <p className="text-ink-secondary text-body-sm mt-2">
          Answers to the questions we get every week. Can't find yours? Reach out below.
        </p>
      </div>

      {/* Handbook — now an in-app searchable page, with the PDF offered there */}
      <Link
        href="/handbook"
        className="motion-press group flex items-center gap-4 p-4 rounded-2xl border border-gold/40 bg-gold/10 hover:bg-gold/20 transition-all min-h-[48px]"
      >
        <span className="shrink-0 w-11 h-11 rounded-xl bg-gold/20 border border-gold/40 grid place-items-center text-2xl" aria-hidden="true"><BookOpen size={16} strokeWidth={2} aria-hidden="true" /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-display font-bold text-ink-primary">BankerAI Handbook</span>
          <span className="block text-body-sm text-ink-secondary">
            How the model works — data, expected goals, value detection &amp; our public track
            record.
          </span>
        </span>
        <span className="shrink-0 text-ds-warn font-semibold group-hover:translate-x-0.5 transition-transform" aria-hidden="true">→</span>
      </Link>

      {/* Community first, and on its own row. It is not a support channel —
          grouping it with Email and WhatsApp would say it is, and someone
          posting a billing problem into a group of strangers gets no reply. */}
      <a
        href={COMMUNITY_LINK}
        target="_blank"
        rel="noopener noreferrer"
        className="motion-press flex items-center gap-4 p-4 rounded-2xl border border-ng-green/30 bg-ng-green/8 hover:bg-ng-green/15 transition-all min-h-[48px]"
      >
        <span className="shrink-0 w-11 h-11 rounded-xl bg-ng-green/15 border border-ng-green/40 grid place-items-center text-ds-accent" aria-hidden="true">
          <Users size={18} strokeWidth={2} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-display font-bold text-ink-primary">Join the BankerAI community</span>
          <span className="block text-body-sm text-ink-secondary">
            Talk football with other members on WhatsApp. For account or billing issues, use support below.
          </span>
        </span>
        <span className="shrink-0 text-ds-accent font-semibold" aria-hidden="true">→</span>
      </a>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="motion-press flex items-center gap-2 p-3 rounded-xl bg-info/10 border border-info/30 text-info font-semibold hover:bg-info/20 transition-all min-h-[48px]"
        >
          <span><Mail size={16} strokeWidth={2} aria-hidden="true" /></span> Email us
        </a>
        <a
          href={whatsappLink(WA_TEMPLATES.general)}
          target="_blank"
          rel="noopener noreferrer"
          className="motion-press flex items-center gap-2 p-3 rounded-xl bg-ng-green/15 border border-ng-green/40 text-ds-accent font-semibold hover:bg-ng-green/25 transition-all min-h-[48px]"
        >
          <span><MessageCircle size={16} strokeWidth={2} aria-hidden="true" /></span> WhatsApp
        </a>
        <button
          onClick={() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new Event("open-feedback"));
            }
          }}
          className="motion-press flex items-center gap-2 p-3 rounded-xl bg-gold/10 border border-gold/40 text-ds-warn font-semibold hover:bg-gold/20 transition-all min-h-[48px]"
        >
          <span><MessageSquare size={16} strokeWidth={2} aria-hidden="true" /></span> Send feedback
        </button>
      </div>

      <div className="space-y-2">
        {FAQ.map((item, i) => (
          <details
            key={i}
            className="group rounded-2xl border border-outline-subtle bg-surface-base/60 backdrop-blur-sm p-4 open:bg-surface-hover transition-colors"
          >
            <summary className="cursor-pointer min-h-11 flex items-center gap-2 font-semibold text-ink-primary text-body-sm marker:content-none">
              <span className="flex-1">{item.q}</span>
              <span className="text-ink-tertiary group-open:rotate-180 transition-transform" aria-hidden="true">▾</span>
            </summary>
            <p className="mt-3 text-ink-secondary text-body-sm leading-relaxed">
              {item.a}
            </p>
          </details>
        ))}
      </div>

      <div className="text-center">
        <Link href="/" className="inline-flex min-h-11 items-center text-caption text-ink-tertiary hover:text-ink-primary underline">← Back to home</Link>
      </div>
    </div>
  );
}
