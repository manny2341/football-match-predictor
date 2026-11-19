"use client";

import { Mail, MessageSquare, ShieldAlert, Smartphone, type LucideIcon, Users } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { whatsappLink, SUPPORT_EMAIL, WA_TEMPLATES, COMMUNITY_LINK } from "@/lib/whatsapp";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

/**
 * Premium site footer — same design language as the More sheet, account
 * dashboard, and picks/coach/accumulator heroes.
 *
 * Structure:
 *   - Top gradient divider (green → gold sunset, matches brand)
 *   - Brand column: logo mark + tagline + trust chips (bookmaker disclaimer)
 *   - Product column: primary destinations
 *   - Support column: contact channels + feedback
 *   - Compact copyright bar with the registered entity + RC number
 *
 * Mobile-first — column grid stacks on small screens, everything below the
 * 48px hit-target threshold.
 */

export function Footer() {
  const openFeedback = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("open-feedback"));
    }
  };

  return (
    <footer className="relative mt-16 md:mt-24 pt-12 pb-8 text-ink-tertiary text-caption">
      {/* Gradient hairline divider — brand green fading through to gold */}
      <div
        className="absolute inset-x-0 top-0 h-px pointer-events-none"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(34,197,94,0.35) 25%, rgba(250,204,21,0.35) 75%, transparent 100%)",
        }}
        aria-hidden="true"
      />
      {/* Soft aurora glow so the footer surface feels lit from above */}
      <div
        className="absolute inset-x-0 top-0 h-32 pointer-events-none opacity-40 -z-10"
        style={{
          background:
            "radial-gradient(ellipse 60% 100% at 50% 0%, rgba(34,197,94,0.08) 0%, transparent 70%)",
        }}
        aria-hidden="true"
      />

      <div className="max-w-6xl mx-auto px-4 space-y-10">
        {/* ---- Top row: 4-column grid ---- */}
        <div className="grid gap-8 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          {/* Brand column */}
          <div className="space-y-4">
            <Link
              href="/"
              aria-label="BankerAI home"
              className="inline-flex min-h-[44px] items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent focus-visible:ring-offset-2 focus-visible:ring-offset-ds-base"
            >
              <BrandLogo size="footer" />
            </Link>
            <p className="text-body-sm text-ink-secondary leading-relaxed max-w-sm">
              AI-powered football predictions across {SUPPORTED_LEAGUES} leagues. Built in Lagos
              for Naija punters. Transparent track record, no gut feels.
            </p>
            <div className="flex flex-wrap gap-2">
              <TrustChip label="Not a bookmaker" tone="green" />
              <TrustChip label="Paystack secured" tone="gold" />
              <TrustChip label="18+" tone="neutral" />
            </div>
          </div>

          {/* Product column */}
          <FooterCol title="Product">
            <FooterLink href="/picks">Today's Picks</FooterLink>
            <FooterLink href="/banker-of-the-day">Banker of the day</FooterLink>
            <FooterLink href="/predictions/today">Predictions today</FooterLink>
            <FooterLink href="/predictions/weekend">Weekend predictions</FooterLink>
            <FooterLink href="/predict">Predictor</FooterLink>
            <FooterLink href="/coach">AI Coach</FooterLink>
            <FooterLink href="/accumulator">Accumulator</FooterLink>
            <FooterLink href="/slip-scan">Scan a slip</FooterLink>
            <FooterLink href="/track-record">Track record</FooterLink>
          </FooterCol>

          {/* Company column */}
          <FooterCol title="Company">
            <FooterLink href="/about">About</FooterLink>
            <FooterLink href="/help">Help centre</FooterLink>
            <FooterLink href="/handbook">Handbook</FooterLink>
            <FooterLink href="/leaderboard">Leaderboard</FooterLink>
            <FooterLink href="/standings">League tables</FooterLink>
            <FooterLink href="/pricing">Pricing</FooterLink>
            <FooterLink href="/gh">BankerAI in Ghana</FooterLink>
            <FooterLink href="/ke">BankerAI in Kenya</FooterLink>
            <FooterLink href="/ug">BankerAI in Uganda</FooterLink>
            <FooterLink href="/za">BankerAI in South Africa</FooterLink>
          </FooterCol>

          {/* Support column */}
          <FooterCol title="Support">
            <FooterAction
              icon={MessageSquare}
              onClick={openFeedback}
              label="Send feedback"
            />
            <FooterAction
              icon={Smartphone}
              href={whatsappLink(WA_TEMPLATES.general)}
              external
              label="Message us"
            />
            {/* The group, not the founder's line. Labelled so nobody joins a
                room of other users expecting a support reply. */}
            <FooterAction
              icon={Users}
              href={COMMUNITY_LINK}
              external
              label="Join the community"
            />
            <FooterAction
              icon={Mail}
              href={`mailto:${SUPPORT_EMAIL}`}
              label="Email us"
            />
          </FooterCol>
        </div>

        {/* ---- Legal identity strip ----
             Appears on every page via the layout, so the model-output
             statement and the support link are genuinely site-wide rather
             than living only on /about where nobody reads them. */}
        <div className="rounded-2xl border border-outline-subtle bg-surface-raised/40 p-4 text-caption text-ink-tertiary leading-relaxed space-y-2">
          <p>
            <b className="text-ink-secondary">Not a bookmaker.</b>{" "}
            We do not accept, hold, or process bets. Not a licensed gambling operator
            (no NLRC / SGP / LSLGA licence — none required). Not a financial adviser.
            Payments processed by <b className="text-ink-secondary">Paystack</b>.
            For entertainment and educational purposes only.
          </p>
          <p>
            <b className="text-ink-secondary">
              Everything we publish is the output of a statistical model.
            </b>{" "}
            It is not advice, not a tip, and not a guarantee of any outcome. Past
            performance does not predict future results. Any bet you place is your
            own decision and your own risk.
          </p>
          {/* Data attribution. football-data.co.uk imposes no usage terms and
              publishes none, but it acknowledges its own sources by convention
              and supplies the entire historical dataset behind this product —
              crediting it is the norm and costs nothing. */}
          <p>
            <b className="text-ink-secondary">Data.</b>{" "}
            Historical results and bookmaker odds from{" "}
            <a
              href="https://www.football-data.co.uk/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center text-ds-accent underline underline-offset-2"
            >
              Football-Data.co.uk
            </a>
            . Player availability from the Fantasy Premier League API. Neither is
            affiliated with, nor endorses, BankerAI.
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 font-semibold text-ink-secondary">
              <ShieldAlert size={13} strokeWidth={2} aria-hidden="true" />
              18+ only
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Gambling can be addictive. Free, confidential help:{" "}
              <a
                href="https://www.begambleaware.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center text-ds-accent underline underline-offset-2"
              >
                BeGambleAware.org
              </a>
            </span>
          </p>
        </div>

        {/* ---- Bottom bar ---- */}
        <div className="pt-6 border-t border-outline-subtle/60 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 text-caption">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-muted">
            <span>© 2026 999 E.EMPIRE LIMITED</span>
            <span className="opacity-40" aria-hidden="true">·</span>
            <span>Lagos, Nigeria</span>
            <span className="opacity-40" aria-hidden="true">·</span>
            <span title="Registered with the Corporate Affairs Commission of Nigeria">
              RC 7102897
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-tertiary">
            <Link href="/terms"   className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:text-ink-primary transition-colors">Terms</Link>
            <span className="opacity-40" aria-hidden="true">·</span>
            <Link href="/privacy" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:text-ink-primary transition-colors">Privacy</Link>
            <span className="opacity-40" aria-hidden="true">·</span>
            {/* A responsible-use page nobody can find does no good, so it sits
                in the footer beside the other two rather than only on /legal. */}
            <Link href="/responsible-use" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:text-ink-primary transition-colors">Responsible use</Link>
            <span className="opacity-40" aria-hidden="true">·</span>
            <Link href="/about"   className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:text-ink-primary transition-colors">Company info</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

/* ------------------------------------------------------------------ Column */

function FooterCol({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold">
        {title}
      </div>
      <ul className="space-y-2">{children}</ul>
    </div>
  );
}

/* ---------------------------------------------------------------- FooterLink */

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        className="inline-flex min-h-[44px] min-w-[44px] items-center text-body-sm text-ink-secondary hover:text-ink-primary hover:translate-x-0.5 transition-all duration-200"
      >
        {children}
      </Link>
    </li>
  );
}

/* -------------------------------------------------------------- FooterAction */

interface FooterActionProps {
  icon: LucideIcon;
  label: string;
  href?: string;
  onClick?: () => void;
  external?: boolean;
}

function FooterAction({
  icon: Icon, label, href, onClick, external }: FooterActionProps) {
  const cls =
    "group inline-flex min-h-11 items-center gap-2 text-body-sm text-ink-secondary hover:text-ink-primary transition-colors duration-200";
  const iconTile = (
    <span
      aria-hidden="true"
      className="shrink-0 w-7 h-7 rounded-lg bg-surface-hover border border-outline-subtle grid place-items-center group-hover:border-ng-green/40 group-hover:bg-ng-green/10 transition-colors"
    >
      <Icon size={14} strokeWidth={2} />
    </span>
  );
  const content = (
    <>
      {iconTile}
      <span>{label}</span>
    </>
  );

  if (onClick) {
    return (
      <li>
        <button onClick={onClick} className={cls}>
          {content}
        </button>
      </li>
    );
  }
  if (href) {
    if (external) {
      return (
        <li>
          <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
            {content}
          </a>
        </li>
      );
    }
    return (
      <li>
        <Link href={href} className={cls}>{content}</Link>
      </li>
    );
  }
  return null;
}

/* ----------------------------------------------------------------- TrustChip */

function TrustChip({ label, tone }: { label: string; tone: "green" | "gold" | "neutral" }) {
  const cls = tone === "green"
    ? "bg-ng-green/10 border-ng-green/30 text-ds-accent"
    : tone === "gold"
      ? "bg-gold/10 border-gold/30 text-ds-warn"
      : "bg-surface-hover border-outline-subtle text-ink-secondary";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-widest ${cls}`}>
      {label}
    </span>
  );
}
