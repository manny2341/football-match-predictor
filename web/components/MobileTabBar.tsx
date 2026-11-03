"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/useSession";
import { useUnreadUpdates } from "@/lib/useUnreadUpdates";
import { getSupabase } from "@/lib/supabase";
import { Bot, Circle, Compass } from "lucide-react";
import { openGuide } from "@/components/guide/GuideLauncher";
import { MOBILE_PRIMARY, MOBILE_MORE_SECTIONS, MOBILE_MORE_ICON, MOBILE_MORE_TILE_HUE } from "@/lib/nav";
import { MenuItem, SectionHeader, IconTile } from "@/components/more/primitives";
import { ProfileCard } from "@/components/more/ProfileCard";
import { QuickStats } from "@/components/more/QuickStats";
import { SupportBlock } from "@/components/more/SupportBlock";
import { MoreFooter } from "@/components/more/MoreFooter";

// Icon per primary destination (function declarations below are hoisted).
const ICON_BY_HREF: Record<string, ({ active }: { active: boolean }) => JSX.Element> = {
  "/": HomeIcon, "/picks": FireIcon, "/predict": TargetIcon, "/accumulator": TicketIcon,
};

const PRIMARY_TABS = MOBILE_PRIMARY.map((r) => ({
  href: r.href,
  label: r.short ?? r.label,
  icon: ICON_BY_HREF[r.href] ?? HomeIcon,
}));

export function MobileTabBar() {
  const pathname = usePathname();
  // Vercel can render the root route through its internal `/index` alias even
  // though the browser URL (and therefore the hydrated pathname) is `/`.
  // Canonicalising that alias keeps the server and browser markup identical.
  const path = pathname === "/index" ? "/" : pathname;
  const router = useRouter();
  const { user, loading } = useSession();
  const [moreOpen, setMoreOpen] = useState(false);
  const hasUnreadUpdates = useUnreadUpdates();

  // Close the sheet on route change so tapping a link doesn't leave it hovering.
  useEffect(() => { setMoreOpen(false); }, [path]);
  // Lock body scroll while the sheet is open
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.style.overflow = moreOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [moreOpen]);
  // Escape key closes the sheet — keyboard/desktop accessibility win.
  useEffect(() => {
    if (!moreOpen || typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMoreOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  // -------- Swipe-down-to-dismiss --------
  // Track a pointer drag on the handle/header. If the user pulls the sheet
  // down past a threshold (150px) OR flings fast (>=0.6 px/ms), we close
  // it. Otherwise the sheet snaps back to its resting position.
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef({ active: false, startY: 0, lastY: 0, lastT: 0, offset: 0 });
  const [dragOffset, setDragOffset] = useState(0);

  const onDragStart = (e: React.PointerEvent) => {
    // Ignore right-clicks + secondary buttons.
    if (e.button && e.button !== 0) return;
    dragState.current = {
      active: true,
      startY: e.clientY,
      lastY: e.clientY,
      lastT: performance.now(),
      offset: 0,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!dragState.current.active) return;
    const dy = Math.max(0, e.clientY - dragState.current.startY);
    dragState.current.lastY = e.clientY;
    dragState.current.lastT = performance.now();
    dragState.current.offset = dy;
    setDragOffset(dy);
  };
  const onDragEnd = (e: React.PointerEvent) => {
    if (!dragState.current.active) return;
    const { startY, lastY, lastT, offset } = dragState.current;
    dragState.current.active = false;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    // Fling velocity in px/ms based on the very last delta.
    const t = performance.now();
    const dt = Math.max(1, t - lastT);
    const dy = lastY - startY;
    const velocity = Math.abs(dy) / dt;
    if (offset > 150 || velocity > 0.6) {
      setMoreOpen(false);
      // Reset offset AFTER close so the next open starts flat.
      setTimeout(() => setDragOffset(0), 250);
    } else {
      setDragOffset(0);
    }
  };

  async function signOut() {
    await getSupabase().auth.signOut();
    setMoreOpen(false);
    router.replace("/");
  }

  return (
    <>
      <nav
        role="navigation"
        aria-label="Primary"
        // z-[41], one over the More sheet's overlay (z-40). The sheet keeps
        // 84px of bottom padding for this bar, but the overlay, rendered
        // later at the same z, covered it, so the sheet ended in an empty
        // blurred strip with no tabs. The top header stays under the overlay.
        className="md:hidden fixed bottom-0 left-0 right-0 z-[41] bg-surface-raised/95 backdrop-blur-xl border-t border-outline-subtle"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid grid-cols-5 h-[64px]">
          {PRIMARY_TABS.map((t) => {
            const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
            const Icon = t.icon;
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                  active ? "text-ds-accent" : "text-ink-tertiary hover:text-ink-secondary"
                }`}
              >
                <div className="relative">
                  <Icon active={active} />
                  {active && (
                    <span className="absolute -top-2 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-ng-green-light shadow-glow-brand" />
                  )}
                </div>
                <span className="tracking-wide">{t.label}</span>
              </Link>
            );
          })}
          {/* More = bottom-sheet trigger */}
          <button
            onClick={() => setMoreOpen((o) => !o)}
            aria-expanded={moreOpen}
            aria-label={hasUnreadUpdates ? "More options (new update)" : "More options"}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              moreOpen ? "text-ds-accent" : "text-ink-tertiary hover:text-ink-secondary"
            }`}
          >
            <div className="relative">
              <MenuIcon active={moreOpen} />
              {moreOpen && (
                <span className="absolute -top-2 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-ng-green-light shadow-glow-brand" />
              )}
              {/* Unread "What's new" — the header link is desktop-only. */}
              {hasUnreadUpdates && !moreOpen && (
                <span className="absolute -top-1 -right-1.5 h-2 w-2 rounded-full bg-ds-accent" aria-hidden="true" />
              )}
            </div>
            <span className="tracking-wide">More</span>
          </button>
        </div>
      </nav>

      {/* More bottom-sheet — profile hub. Swipe-down-to-dismiss + explicit
          close button + Escape key + backdrop tap. Four dismissals so no
          user gets stuck. */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-md animate-fade-in"
          onClick={() => setMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More options"
        >
          <div
            ref={sheetRef}
            className="more-menu-surface absolute bottom-0 left-0 right-0 backdrop-blur-2xl border-t border-outline-strong rounded-t-3xl pb-[calc(84px+env(safe-area-inset-bottom))] max-h-[94vh] flex flex-col shadow-2xl animate-slide-up"
            style={{
              transform: dragOffset ? `translateY(${dragOffset}px)` : undefined,
              transition: dragOffset ? "none" : "transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Grip zone — drag handle + swipe-down gesture surface. Touch
                anywhere on this strip and pull down to dismiss. */}
            <div
              className="shrink-0 px-4 pt-3 pb-2 cursor-grab active:cursor-grabbing select-none touch-none"
              onPointerDown={onDragStart}
              onPointerMove={onDragMove}
              onPointerUp={onDragEnd}
              onPointerCancel={onDragEnd}
              aria-label="Drag down to close"
              role="button"
            >
              <div className="w-12 h-1.5 bg-outline-strong rounded-full mx-auto" aria-hidden="true" />
            </div>

            {/* Sheet header row — title + close × button */}
            <div className="shrink-0 flex items-start justify-between gap-3 px-4 pb-4">
              <div className="flex-1 min-w-0">
                <h2 className="font-display text-2xl font-extrabold text-ink-primary">More</h2>
                <p className="text-body-sm text-ink-tertiary mt-1">
                  Manage your account, AI tools, and preferences.
                </p>
              </div>
              <button
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="motion-press shrink-0 w-10 h-10 rounded-xl border border-outline-subtle bg-surface-hover text-ink-secondary hover:text-ink-primary hover:border-ng-green/40 transition-all grid place-items-center"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* Scrollable content area — only this part scrolls, so the drag
                grip stays reachable at the top. */}
            <div className="flex-1 overflow-y-auto px-4 pb-4">

            {/* Profile card OR auth CTA */}
            <div className="mb-7">
              {loading ? (
                <div className="h-32 bg-surface-hover/60 rounded-3xl animate-pulse" />
              ) : user ? (
                <ProfileCard
                  email={user.email || ""}
                  onSignOut={signOut}
                  onNavigate={() => setMoreOpen(false)}
                />
              ) : (
                <div className="rounded-3xl border border-outline-subtle bg-gradient-to-br from-ng-green/10 via-surface-hover to-surface-hover p-5 space-y-3">
                  <div>
                    <div className="text-ink-primary font-display font-bold text-lg">Welcome to BankerAI</div>
                    <div className="text-ink-tertiary text-body-sm mt-1">
                      Sign in to see personalised picks and save your preferences.
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href="/login"
                      className="motion-press bg-gradient-brand text-white font-semibold text-center py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all duration-200 min-h-[48px] flex items-center justify-center"
                    >
                      Log in
                    </Link>
                    <Link
                      /* /login, not the #signup anchor. That section is now
                         hidden for signed-in users, so an anchor into it is a
                         link that sometimes goes nowhere. /login is the signup
                         anyway — the page is titled "Log in or sign up". */
                      href="/login"
                      className="motion-press border border-outline-strong text-ink-primary font-semibold text-center py-3 rounded-xl hover:bg-surface-hover transition-all duration-200 min-h-[48px] flex items-center justify-center"
                    >
                      Join free
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Quick stats (only for signed-in users — anonymous can't be scored) */}
            {user && (
              <div className="mb-7">
                {/* The sample lives inside QuickStats, which knows whether the
                    figures are live or backtest. A fixed "Last 100 picks" here
                    asserted a sample that was never measured. */}
                <SectionHeader title="At a glance" />
                <QuickStats />
              </div>
            )}

            {/* Sectioned menu */}
            {MOBILE_MORE_SECTIONS.map((section) => (
              <div key={section.title} className="mb-7 last:mb-3">
                <SectionHeader title={section.title} />
                <div className="grid gap-2">
                  {section.items.map((l) => (
                    <MenuItem
                      key={l.href}
                      href={l.href}
                      external={l.external}
                      onNavigate={() => setMoreOpen(false)}
                      title={l.label}
                      desc={l.desc}
                      badge={l.badge}
                      icon={
                        <IconTile
                          icon={MOBILE_MORE_ICON[l.href] ?? Circle}
                          hue={MOBILE_MORE_TILE_HUE[l.href] ?? "violet"}
                        />
                      }
                    />
                  ))}
                </div>
              </div>
            ))}

            {/* On phones the Guide lives here rather than as a second floating
                button, which sat over the right edge of every page. */}
            <div className="mb-7 md:hidden">
              <SectionHeader title="Help" />
              <MenuItem
                title="BankerAI Guide"
                desc="How picks, fair odds and your slip work"
                onClick={() => {
                  setMoreOpen(false);
                  openGuide();
                }}
                icon={<IconTile icon={Compass} hue="violet" />}
              />
            </div>

            {/* Contact support — dedicated block with Email / WhatsApp / Live Chat */}
            <div className="mb-7">
              <SectionHeader title="Support" />
              <SupportBlock
                onLiveChat={() => {
                  setMoreOpen(false);
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(new Event("open-feedback"));
                  }
                }}
              />
            </div>

            {/* Footer — version + last AI update + legal */}
            <MoreFooter />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function HomeIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5Z"
        stroke="currentColor" strokeWidth={active ? 2.2 : 1.6} strokeLinejoin="round" />
    </svg>
  );
}
function FireIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d="M12 3s3 3 3 6a3 3 0 1 1-6 0c0-1 .3-1.8.7-2.5C10 8 8 10 8 12a4 4 0 0 0 8 0c0-2-1-3-1-5 0-1.6 1-3 1-3s2 2 4 4c0 4-3 8-8 8s-8-4-8-8c0-3 3-4 5-5-1 2-1 3 0 4 1-2 3-4 3-4Z"
        stroke="currentColor" strokeWidth={active ? 2 : 1.5} strokeLinejoin="round" />
    </svg>
  );
}
function TargetIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth={active ? 2 : 1.5} />
      <circle cx="12" cy="12" r="5" stroke="currentColor" strokeWidth={active ? 2 : 1.5} />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}
function CoachIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      {/* robot head with antenna — matches the <Bot size={16} strokeWidth={2} aria-hidden="true" /> emoji vibe used elsewhere */}
      <rect x="4" y="7" width="16" height="12" rx="3" stroke="currentColor" strokeWidth={active ? 2 : 1.6} />
      <path d="M12 4v3" stroke="currentColor" strokeWidth={active ? 2 : 1.6} strokeLinecap="round" />
      <circle cx="12" cy="3.5" r="1.2" fill="currentColor" />
      <circle cx="9" cy="12.5" r="1.2" fill="currentColor" />
      <circle cx="15" cy="12.5" r="1.2" fill="currentColor" />
      <path d="M9 16h6" stroke="currentColor" strokeWidth={active ? 2 : 1.6} strokeLinecap="round" />
    </svg>
  );
}
function TicketIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path
        d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.5a2 2 0 0 0 0 3.5V16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-3.5V8Z"
        stroke="currentColor" strokeWidth={active ? 2 : 1.6} strokeLinejoin="round"
      />
      <path d="M9 8v8" stroke="currentColor" strokeWidth={active ? 2 : 1.6} strokeDasharray="1.5 2" />
    </svg>
  );
}
function MenuIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <circle cx="5"  cy="12" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" />
      {active && <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={1.4} opacity="0.4" />}
    </svg>
  );
}
