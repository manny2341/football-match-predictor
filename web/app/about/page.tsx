import { Ban, Check, CheckCircle2, Phone, User, X } from "lucide-react";
import Link from "next/link";
import { SUPPORT_EMAIL, SUPPORT_NUMBER_DISPLAY, whatsappLink } from "@/lib/whatsapp";
import { WhatsAppPreview } from "@/components/WhatsAppPreview";

export const metadata = {
  title: "About BankerAI",
  description:
    "AI-powered football prediction platform for Nigerian sports fans. Not a bookmaker, not a financial adviser — an informational service using machine-learning models on public match data.",
};

export default function AboutPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 md:py-10 space-y-6 md:space-y-8">
      <div>
        <div className="text-caption text-ng-green-light font-bold tracking-widest uppercase mb-1">
          ABOUT
        </div>
        <h1 className="font-display text-h1 font-bold">What BankerAI is (and isn&apos;t)</h1>
        <p className="text-ink-secondary mt-2 max-w-2xl leading-relaxed">
          BankerAI is an AI-powered football prediction subscription service
          built in Lagos, Nigeria. We help sports fans understand match
          probabilities using machine-learning models trained on 10+ years of
          public football data.
        </p>
      </div>

      <section className="card p-6 border-danger/40 bg-danger/5 space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          <Ban size={16} strokeWidth={2} aria-hidden="true" /> What we are NOT
        </h2>
        <ul className="space-y-2 text-body-sm text-ink-primary leading-relaxed">
          <li className="flex gap-2">
            <span className="text-danger shrink-0"><X size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Not a bookmaker or betting operator.</b> We do not accept, hold,
              place, or process bets. We do not hold an NLRC, SGP, LSLGA or any
              other gambling licence — none is required because we don&apos;t
              operate a betting service.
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
              high-confidence picks lose. Anything you stake, you can lose.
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
            <span className="text-ng-green-light shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>An informational SaaS product.</b> We publish AI-generated
              match probabilities across 24 football leagues (EPL, La Liga,
              Serie A, Bundesliga, Ligue 1, Eredivisie, Primeira, Belgian Pro,
              Scottish Premiership, Turkish Süper Lig, Championship,
              Ekstraklasa, Swiss Super League, Austrian Bundesliga, Danish
              Superliga, Russian Premier League, SuperLiga Romaniei, MLS,
              Brasileirão, Liga MX, Argentine Primera, J1 League, Allsvenskan,
              Eliteserien) plus UEFA qualifiers.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-ng-green-light shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Auditable.</b> Every historical pick is on our{" "}
              <Link href="/track-record" className="text-ng-green-light underline">
                Track Record
              </Link>{" "}
              page with hit rate and ROI — we publish losses alongside wins.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-ng-green-light shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Payment-processed by Paystack.</b> Subscriptions in Nigerian
              Naira. Paystack is licenced by the CBN and enforces merchant KYC.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="text-ng-green-light shrink-0"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span>
              <b>Naija-first.</b> Built for Nigerian sports fans — WhatsApp
              support, pidgin-friendly AI Coach, Naira-native pricing.
            </span>
          </li>
        </ul>
      </section>

      <section className="card p-6 space-y-3">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          <User size={16} strokeWidth={2} aria-hidden="true" /> Founder
        </h2>
        <div className="text-body-sm text-ink-primary leading-relaxed space-y-2">
          <p>
            <b>Ovowero Itoje</b> — solo founder, based in Lagos. Data-science
            and software-engineering background. Built the ML pipeline (XGBoost
            + LightGBM ensemble on Poisson features) and the web platform end
            to end. Contactable directly via the channels below.
          </p>
          <p>
            BankerAI is currently operating as a single-founder MVP. CAC
            (Corporate Affairs Commission) registration will be filed within 90
            days of validated product-market fit; the RC number will be
            published in this section as soon as issued.
          </p>
        </div>
      </section>

      <section className="card p-6 space-y-4">
        <h2 className="font-display text-h2 font-bold text-ink-primary">
          <Phone size={16} strokeWidth={2} aria-hidden="true" /> Contact
        </h2>

        <WhatsAppPreview
          variant="hero"
          heading="Chat with BankerAI"
          subheading={`Fastest way to reach us · ${SUPPORT_NUMBER_DISPLAY}`}
        />

        <div className="text-body-sm text-ink-primary space-y-2 pt-2">
          <div>
            <span className="text-ink-tertiary text-caption uppercase tracking-widest">Support email</span>
            <div>
              <a href={`mailto:${SUPPORT_EMAIL}`} className="text-ng-green-light underline">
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
        <Link href="/terms" className="text-ng-green-light underline">Terms of Service</Link>{" "}
        and{" "}
        <Link href="/privacy" className="text-ng-green-light underline">Privacy Policy</Link>.
        18+ · For entertainment and educational purposes only.
      </div>
    </div>
  );
}
