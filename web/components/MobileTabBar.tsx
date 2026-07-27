"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/useSession";
import { getSupabase } from "@/lib/supabase";
import { MOBILE_PRIMARY, MOBILE_MORE_SECTIONS, MOBILE_MORE_EMOJI, MOBILE_MORE_TILE_HUE } from "@/lib/nav";
import { MenuItem, SectionHeader, IconTile } from "@/components/more/primitives";
import { ProfileCard } from "@/components/more/ProfileCard";
import { QuickStats } from "@/components/more/QuickStats";
import { SupportBlock } from "@/components/more/SupportBlock";
import { MoreFooter } from "@/components/more/MoreFooter";

// Icon per primary destination (function declarations below are hoisted).
const ICON_BY_HREF: Record<string, ({ active }: { active: boolean }) => JSX.Element> = {
  "/": HomeIcon, "/picks": FireIcon, "/coach": CoachIcon, "/accumulator": TicketIcon,
};

const PRIMARY_TABS = MOBILE_PRIMARY.map((r) => ({
  href: r.href,
  label: r.short ?? r.label,
  icon: ICON_BY_HREF[r.href] ?? HomeIcon,
}));

export function MobileTabBar() {
  const path = usePathname();
  const router = useRouter();
  const { user, loading } = useSession();
  const [moreOpen, setMoreOpen] = useState(false);

  // Close the sheet on route change so tapping a link doesn't leave it hovering.
  useEffect(() => { setMoreOpen(false); }, [path]);
  // Lock body scroll while the sheet is open
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.style.overflow = moreOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [moreOpen]);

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
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface-raised/95 backdrop-blur-xl border-t border-outline-subtle"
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
                  active ? "text-ng-green-light" : "text-ink-tertiary hover:text-ink-secondary"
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
            aria-label="More options"
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              moreOpen ? "text-ng-green-light" : "text-ink-tertiary hover:text-ink-secondary"
            }`}
          >
            <div className="relative">
              <MenuIcon active={moreOpen} />
              {moreOpen && (
                <span className="absolute -top-2 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-ng-green-light shadow-glow-brand" />
              )}
            </div>
            <span className="tracking-wide">More</span>
          </button>
        </div>
      </nav>

      {/* More bottom-sheet — profile hub. Scrollable, glass surface, generous
          spacing between sections so it feels like Notion/Linear settings. */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-md animate-fade-in"
          onClick={() => setMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More options"
        >
          <div
            className="absolute bottom-0 left-0 right-0 bg-surface-raised/95 backdrop-blur-2xl border-t border-outline-strong rounded-t-3xl px-4 pt-3 pb-[calc(84px+env(safe-area-inset-bottom))] animate-slide-up max-h-[94vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle */}
            <div className="w-12 h-1 bg-outline-strong rounded-full mx-auto mb-4" aria-hidden="true" />

            {/* Page header — title + subtitle */}
            <div className="mb-6 px-1">
              <h2 className="font-display text-2xl font-extrabold text-ink-primary">More</h2>
              <p className="text-body-sm text-ink-tertiary mt-1">
                Manage your account, AI tools, and preferences.
              </p>
            </div>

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
                      className="bg-gradient-brand text-white font-semibold text-center py-3 rounded-xl shadow-glow-brand hover:brightness-110 active:scale-[0.98] transition-all duration-200 min-h-[48px] flex items-center justify-center"
                    >
                      Log in
                    </Link>
                    <Link
                      href="/#signup"
                      className="border border-outline-strong text-ink-primary font-semibold text-center py-3 rounded-xl hover:bg-surface-hover active:scale-[0.98] transition-all duration-200 min-h-[48px] flex items-center justify-center"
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
                <SectionHeader title="At a glance" hint="Last 100 picks" />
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
                      onNavigate={() => setMoreOpen(false)}
                      title={l.label}
                      desc={l.desc}
                      badge={l.badge}
                      icon={
                        <IconTile
                          emoji={MOBILE_MORE_EMOJI[l.href] ?? "•"}
                          hue={MOBILE_MORE_TILE_HUE[l.href] ?? "violet"}
                        />
                      }
                    />
                  ))}
                </div>
              </div>
            ))}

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
      {/* robot head with antenna — matches the 🤖 emoji vibe used elsewhere */}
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
