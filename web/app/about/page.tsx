import { HowItWorks } from "@/components/home/HowItWorks";
import { Ban, Building2, Check, CheckCircle2, Phone, X } from "lucide-react";
import Link from "next/link";
import { SUPPORT_EMAIL, SUPPORT_NUMBER_DISPLAY, whatsappLink } from "@/lib/whatsapp";
import { WhatsAppPreview } from "@/components/WhatsAppPreview";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

export const metadata = {
  title: "About",
  description:
    "AI-powered football prediction platform for Nigerian sports fans. Not a bookmaker, not a financial adviser — an informational service using machine-learning models on public match data.",
};

export default function AboutPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 md:py-10 space-y-6 md:space-y-8">
      <div>
        <div className="text-caption text-ds-accent font-bold tracking-widest uppercase mb-1">
          ABOUT
        </div>
        <h1 className="font-display text-h1 font-bold">What BankerAI is (and isn&apos;t)</h1>
        <p className="text-ink-secondary mt-2 max-w-2xl leading-relaxed">
          BankerAI is an AI-powered football prediction subscription service
          built in Lagos, Nigeria. We help sports fans understand match
          probabilities using machine-learning models trained on historical
          public football data.
        </p>
      </div>

      <HowItWorks leagueCount={SUPPORTED_LEAGUES} />

      <section className="card p-6 border-danger/40 bg-danger/5 space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          <Ban size={16} strokeWidth={2} aria-hidden="true" /> What we are NOT
        </h2>
        <ul className="space-y-2 text-body-sm text-ink-primary leading-relaxed">
          <li className="flex gap-2">
            <span className="text-danger shrink-0"><X size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Not a bookmaker or betting operator.</b> We do not accept, hold,
              place, or process bets, and we do not hold customer stakes.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-danger shrink-0"><X size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Not a financial adviser or investment service.</b> Our
              subscription grants access to informational content. We do not
              hold client funds, offer investment products, or guarantee any
              financial return.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-danger shrink-0"><X size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Not a get-rich-quick scheme.</b> Sports betting carries real
              financial risk. Predictions are probabilistic — even
              picks with a high estimated chance lose. Anything you stake, you can lose.
            </span>
          </li>
        </ul>
      </section>

      <section className="card p-6 border-ng-green/40 bg-ng-green/5 space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" /> What we ARE
        </h2>
        <ul className="space-y-2 text-body-sm text-ink-primary leading-relaxed">
          <li className="flex gap-2">
            <span className="text-ds-accent shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>An informational SaaS product.</b> We publish AI-generated
              match probabilities across {SUPPORTED_LEAGUES} domestic leagues,
              with selected international competitions supported separately.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-ds-accent shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Auditable.</b> Every historical pick is on our{" "}
              <Link href="/track-record" className="inline-flex min-h-11 items-center text-ds-accent underline">
                Track Record
              </Link>{" "}
              page with every settled result and a reconstructable hit rate —
              losses remain visible alongside wins.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-ds-accent shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>External payment processing.</b> Nigerian Naira checkout is
              handled by Paystack. Supported USDT networks are shown only when
              the payment service reports them as available.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-ds-accent shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Naija-first.</b> Built for Nigerian sports fans — WhatsApp
              support, pidgin-friendly AI Coach, Naira-native pricing.
            </span>
          </li>
        </ul>
      </section>

      <section className="card p-6 space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          <Building2 size={16} strokeWidth={2} aria-hidden="true" /> Company and accountability
        </h2>
        <p className="text-body-sm text-ink-primary leading-relaxed">
          BankerAI was founded by Ovowero Itoje and is operated by 999 E.EMPIRE
          LIMITED, registered with Nigeria&apos;s Corporate Affairs Commission under
          RC 7102897. We publish every eligible prediction before kickoff and retain
          both wins and losses in our public{" "}
          <Link href="/track-record" className="inline-flex min-h-11 items-center text-ds-accent underline">
            Track Record
          </Link>
          . Questions? Contact us through the channels below.
        </p>
      </section>

      <section className="card p-6 space-y-4">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          <Phone size={16} strokeWidth={2} aria-hidden="true" /> Contact
        </h2>

        <WhatsAppPreview
          variant="hero"
          heading="Chat with BankerAI"
          subheading={`WhatsApp support · ${SUPPORT_NUMBER_DISPLAY}`}
        />

        <div className="text-body-sm text-ink-primary space-y-2 pt-2">
          <div>
            <span className="text-ink-tertiary text-caption uppercase tracking-widest">Support email</span>
            <div>
              <a href={`mailto:${SUPPORT_EMAIL}`} className="inline-flex min-h-11 items-center text-ds-accent underline">
                {SUPPORT_EMAIL}
              </a>
            </div>
          </div>
          <div>
            <span className="text-ink-tertiary text-caption uppercase tracking-widest">Location</span>
            <div>Lagos, Nigeria</div>
          </div>
        </div>
      </section>

      <div className="rounded-lg border border-outline-subtle bg-surface-base/60 px-4 py-3 text-caption text-ink-tertiary text-center leading-relaxed">
        By using BankerAI you agree to our{" "}
        <Link href="/terms" className="inline-flex min-h-11 items-center text-ds-accent underline">Terms of Service</Link>{" "}
        and{" "}
        <Link href="/privacy" className="inline-flex min-h-11 items-center text-ds-accent underline">Privacy Policy</Link>.
        18+ · For entertainment and educational purposes only.
      </div>
    </div>
  );
}
