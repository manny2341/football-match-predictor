"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { openCommandMenu } from "@/components/CommandMenu";
import { Kbd } from "@/components/ui/Kbd";
import { BrandLogo } from "@/components/BrandLogo";
import { useSession } from "@/lib/useSession";
import { useTier } from "@/lib/useTier";
import { useUnreadUpdates } from "@/lib/useUnreadUpdates";
import { DESKTOP_PRIMARY as PRIMARY_LINKS, DESKTOP_MORE as MORE_LINKS } from "@/lib/nav";

export function Nav() {
  const path = usePathname();
  const { user } = useSession();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const initial = (user?.email || "?").slice(0, 1).toUpperCase();

  // A free member had no way to upgrade that did not require knowing where to
  // look. The only navigational route was More -> scroll past Tools and
  // Insights -> "Plans & pricing", the sixth item of the last section, under a
  // label that reads like documentation rather than an action. Everything else
  // was a contextual upsell, which by definition only appears once you have
  // already hit a wall.
  //
  // So the chrome carries one, on every page, for exactly the people it
  // applies to.
  //
  // `failed` and `loading` both suppress it deliberately: useTier reports a
  // null tier rather than guessing "free" when the lookup times out, and
  // showing a paying Diamond member an Upgrade button is a worse error than
  // showing a free member nothing for a second.
  // Hook, above every return — see the subscribe-page crash in CLAUDE.md.
  const hasUnreadUpdates = useUnreadUpdates();

  const tierState = useTier(user?.email);
  const showUpgrade =
    !!user && !tierState.loading && !tierState.failed &&
    (tierState.tier === "free" || tierState.tier === "waitlist");

  // Close More dropdown on outside click or Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const onClick = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMoreOpen(false); };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  // Close dropdown when navigating.
  useEffect(() => { setMoreOpen(false); }, [path]);

  const moreActive = MORE_LINKS.some((l) => path === l.href);
  // Primary links shown at tablet width; the rest wait for lg (see below).
  const TABLET_PRIMARY_COUNT = 3;

  return (
    <nav className="sticky top-0 z-40 bg-surface-base/80 backdrop-blur-xl border-b border-outline-subtle pt-[env(safe-area-inset-top)]">
      <div className="max-w-6xl mx-auto flex items-center justify-between px-4 py-3">
        <Link
          href="/"
          aria-label="BankerAI home"
          className="group flex min-h-[44px] items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent focus-visible:ring-offset-2 focus-visible:ring-offset-ds-base"
        >
          <span className="transition-transform duration-ds group-hover:scale-[1.02]">
            <BrandLogo priority />
          </span>
        </Link>

        {/* Desktop nav */}
        <div className="hidden md:flex items-center gap-1 text-body-sm">
          {PRIMARY_LINKS.map((l, i) => {
            const active = path === l.href;
            // From the fourth link on, tablet widths (768-1023px) move it
            // into More: four links, More, theme and Start free overran a
            // 768px bar. It is listed at the top of More there instead.
            const lgOnly = i >= TABLET_PRIMARY_COUNT;
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`${lgOnly ? "hidden lg:inline-flex" : "inline-flex"} min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap px-3 py-2 rounded-lg transition-colors ${
                  active
                    ? "text-ink-primary bg-surface-raised"
                    : "text-ink-secondary hover:text-ink-primary hover:bg-surface-hover"
                }`}
              >
                {l.label}
              </Link>
            );
          })}

          {/* More dropdown */}
          <div className="relative" ref={moreRef}>
            <button
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              aria-controls="desktop-more-navigation"
              className={`flex min-h-11 items-center gap-1 whitespace-nowrap px-3 py-2 rounded-lg transition-colors ${
                moreOpen || moreActive
                  ? "text-ink-primary bg-surface-raised"
                  : "text-ink-secondary hover:text-ink-primary hover:bg-surface-hover"
              }`}
            >
              More
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" className={`transition-transform ${moreOpen ? "rotate-180" : ""}`}>
                <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {moreOpen && (
              <div id="desktop-more-navigation" className="more-menu-surface absolute right-0 mt-2 w-64 border border-outline-strong rounded-xl shadow-card-hover py-2 z-50">
                {[...PRIMARY_LINKS.slice(TABLET_PRIMARY_COUNT).map((l) => ({ ...l, tabletOnly: true })), ...MORE_LINKS].map((l) => {
                  const active = path === l.href;
                  const tabletOnly = "tabletOnly" in l && l.tabletOnly;
                  const cls = `${tabletOnly ? "flex lg:hidden" : "flex"} min-h-11 items-center px-4 py-2 text-body-sm transition-colors ${
                    active
                      ? "text-ink-primary bg-surface-hover"
                      : "text-ink-secondary hover:text-ink-primary hover:bg-surface-hover"
                  }`;
                  // Static files (the handbook PDF) aren't routes, so next/link
                  // can't client-navigate to them.
                  return l.external ? (
                    <a
                      key={l.href}
                      href={l.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cls}
                    >
                      {l.label}
                    </a>
                  ) : (
                    <Link key={l.href} href={l.href} className={cls}>
                      {l.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Desktop only. On a phone it was the fourth control in a 390px
              header; there the unread dot moves to the More tab instead. */}
          {hasUnreadUpdates && (
            <Link
              href="/updates"
              className="relative hidden min-h-11 items-center whitespace-nowrap xl:inline-flex rounded-lg border border-ds-border px-3 py-2 text-caption font-semibold text-ds-fg hover:border-ds-accent transition-colors"
            >
              What&apos;s new
              <span
                className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-ds-accent"
                aria-hidden="true"
              />
              <span className="sr-only">(unread)</span>
            </Link>
          )}
          {showUpgrade && (
            <Link
              href="/pricing"
              className="inline-flex min-h-11 items-center rounded-lg bg-ds-accent px-3 py-2 text-caption font-bold text-ds-accent-fg hover:brightness-[1.08] transition-[filter] duration-ds whitespace-nowrap"
            >
              Upgrade
            </Link>
          )}
          {/* Search opens the command menu; the hint teaches the shortcut.
              Desktop only, where there is a keyboard to press it on. */}
          <button
            type="button"
            onClick={openCommandMenu}
            aria-label="Search BankerAI"
            aria-keyshortcuts="Control+K Meta+K"
            className="hidden min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-outline-subtle bg-surface-raised px-3 text-caption text-ink-secondary hover:border-outline-strong hover:text-ink-primary transition-colors lg:inline-flex"
          >
            <Search size={15} aria-hidden="true" />
            {/* Icon only until there is room for the label and shortcut. */}
            <span className="hidden xl:inline">Search</span>
            <span className="hidden xl:inline-flex"><Kbd mod>K</Kbd></span>
          </button>
          <ThemeToggle />
          {/* One conditional governs all three states. "Join waitlist" used to
              sit outside it, so a signed-in customer was invited to join a
              waitlist for the product they already have — beside their own
              account avatar. Log in was already hidden correctly; only the
              CTA leaked, which is why it survived the earlier pass over the
              landing page hero. */}
          {/* No placeholder while the session loads. A pulsing empty box sat
              here on every first paint and "Start free" popped in after
              hydration, one of the jumps behind "the website loads glitchy"
              (owner, 23 Nov 2026). Most visitors are signed out, so their
              header is right from the first frame; a member sees it become
              their avatar once the session is read. */}
          {user ? (
            <Link
              href="/account"
              aria-label="Account"
              title={user.email || "Account"}
              className="w-11 h-11 grid place-items-center rounded-lg bg-ds-accent text-ds-accent-fg font-display font-bold text-body-sm hover:brightness-[1.08] transition-[filter] duration-ds"
            >
              {initial}
            </Link>
          ) : (
            <>
              {/* Secondary, and only where there is room for both. A first-time
                  visitor on a phone was shown "Log in" and nothing else — the
                  wrong invitation for someone who has no account, on the one
                  device almost every visitor arrives on. */}
              <Link
                href="/login"
                className="hidden min-h-11 lg:inline-flex items-center gap-1 whitespace-nowrap border border-outline-strong text-ink-primary px-3 py-2 rounded-lg text-body-sm font-semibold hover:bg-surface-hover transition-colors"
              >
                Log in
              </Link>
              {/* /signup: one create-account form. It pointed at /login, which
                  opens on two sign-in tabs, so a first-time visitor had to
                  work out that signing in also created the account (owner,
                  23 Nov 2026). /signup links to /login for members. */}
              <Link
                href="/signup"
                /* Visible at every width, and below lg it is the ONLY action —
                   which is what fixes the 768px overflow that moving this to lg
                   was meant to fix. Two buttons did not fit; one always does,
                   and this is the right one to keep. Both point at /login,
                   which is titled "Log in or sign up"; /signup carries a "Log in"
                   link, so a returning user tapping "Start free" is one tap
                   from where they need to be. */
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap bg-ds-accent text-ds-accent-fg px-4 py-2 rounded-lg text-body-sm font-semibold shadow-ds-glow hover:brightness-[1.08] transition-[filter] duration-ds"
              >
                Start free
              </Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
