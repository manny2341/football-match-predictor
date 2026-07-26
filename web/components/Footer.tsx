"use client";

import Link from "next/link";

/**
 * Professional site footer.
 *
 * Structured for both desktop and mobile:
 *   - Brand mark + tagline
 *   - Compact legal disclosure (not-a-bookmaker) so registrars/regulators
 *     can see the disclaimer without scrolling
 *   - Single contact CTA
 *   - Nav row (About / Terms / Privacy / Track record)
 *   - Copyright meta row with founder + CAC status, stacked on mobile
 *     so nothing wraps awkwardly
 */
export function Footer() {
  const openFeedback = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("open-feedback"));
    }
  };

  return (
    <footer className="border-t border-outline-subtle mt-10 md:mt-16 pt-8 pb-6 text-ink-tertiary text-caption">
      <div className="max-w-4xl mx-auto px-4 space-y-6">
        {/* Brand + tagline */}
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center gap-2 font-display font-bold text-body text-ink-primary">
            <span>💰</span>
            <span>BankerAI</span>
          </div>
          <div className="text-ink-secondary max-w-md mx-auto leading-relaxed">
            AI-powered football prediction subscription service.
            For entertainment and educational purposes only. 18+.
          </div>
        </div>

        {/* Legal identity strip */}
        <div className="max-w-2xl mx-auto text-center text-ink-muted leading-relaxed">
          <b className="text-ink-secondary">Not a bookmaker.</b> We do not accept, hold, or process bets. Not a licensed
          gambling operator (no NLRC/SGP/LSLGA licence — none required). Not a financial adviser.
          Payments processed by Paystack.
        </div>

        {/* Contact CTA */}
        <div className="flex justify-center">
          <button
            onClick={openFeedback}
            aria-label="Contact BankerAI"
            className="inline-flex items-center gap-1.5 bg-ng-green/10 border border-ng-green/40 text-ng-green-light hover:brightness-125 font-semibold px-4 py-2 rounded-full transition-all"
          >
            <span>💬</span>
            <span>Contact us · send feedback</span>
          </button>
        </div>

        {/* Nav */}
        <nav className="flex flex-wrap justify-center items-center gap-x-4 gap-y-2 text-ink-tertiary">
          <Link href="/about"        className="hover:text-ink-primary transition-colors">About</Link>
          <span className="text-ink-muted">·</span>
          <Link href="/terms"        className="hover:text-ink-primary transition-colors">Terms</Link>
          <span className="text-ink-muted">·</span>
          <Link href="/privacy"      className="hover:text-ink-primary transition-colors">Privacy</Link>
          <span className="text-ink-muted">·</span>
          <Link href="/track-record" className="hover:text-ink-primary transition-colors">🔍 Track record</Link>
        </nav>

        {/* Copyright meta — kept low-key. Founder name lives on /about so it
            stays discoverable for regulators/registrars without being in every
            user's face on every page. */}
        <div className="pt-4 border-t border-outline-subtle text-center text-ink-muted">
          <div className="flex flex-col sm:flex-row sm:justify-center sm:items-center sm:gap-3 gap-1">
            <span>© 2026 BankerAI</span>
            <span className="hidden sm:inline text-ink-muted">·</span>
            <span>Lagos, Nigeria</span>
            <span className="hidden sm:inline text-ink-muted">·</span>
            <span
              className="italic"
              title="Corporate Affairs Commission registration in progress — RC number will be published here once issued."
            >
              CAC registration pending
            </span>
          </div>
          <div className="mt-2">
            <Link href="/about" className="hover:text-ink-primary transition-colors">
              Company info
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
