"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/useSession";
import { getSupabase } from "@/lib/supabase";
import { MOBILE_PRIMARY, MOBILE_MORE_SECTIONS, MOBILE_MORE_EMOJI } from "@/lib/nav";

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

      {/* More bottom-sheet */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-md animate-fade-in"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="absolute bottom-0 left-0 right-0 bg-surface-raised border-t border-outline-strong rounded-t-3xl px-4 pt-3 pb-[calc(80px+env(safe-area-inset-bottom))] animate-slide-up max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle */}
            <div className="w-11 h-1 bg-outline-strong rounded-full mx-auto mb-4" aria-hidden="true" />

            {/* Auth block */}
            <div className="mb-5">
              {loading ? (
                <div className="h-16 bg-surface-hover rounded-2xl animate-pulse" />
              ) : user ? (
                <div className="flex items-center gap-3 p-3 rounded-2xl bg-gradient-to-br from-ng-green/15 via-surface-hover to-surface-hover border border-outline-subtle">
                  <div className="relative w-12 h-12 shrink-0">
                    <div className="absolute inset-0 rounded-full bg-gradient-brand grid place-items-center text-white font-display font-bold text-xl shadow-glow-brand">
                      {(user.email || "?").slice(0, 1).toUpperCase()}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-ink-primary font-semibold text-body-sm truncate">{user.email}</div>
                    <Link
                      href="/account"
                      className="inline-flex items-center gap-1 text-caption text-ng-green-light font-semibold hover:brightness-125 transition-all"
                    >
                      Manage account
                      <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                  <button
                    onClick={signOut}
                    className="shrink-0 text-caption font-semibold text-ink-tertiary hover:text-danger hover:border-danger/40 px-3 py-2 border border-outline-subtle rounded-lg transition-colors"
                  >
                    Sign out
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/login"
                    className="bg-gradient-brand text-white font-semibold text-center py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"
                  >
                    Log in
                  </Link>
                  <Link
                    href="/#signup"
                    className="border border-outline-strong text-ink-primary font-semibold text-center py-3 rounded-xl hover:bg-surface-hover transition-colors"
                  >
                    Join free
                  </Link>
                </div>
              )}
            </div>

            {/* Sectioned menu */}
            {MOBILE_MORE_SECTIONS.map((section) => (
              <div key={section.title} className="mb-5 last:mb-3">
                <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold mb-2 px-1">
                  {section.title}
                </div>
                <div className="grid gap-1.5">
                  {section.items.map((l) => (
                    <Link
                      key={l.href}
                      href={l.href}
                      className="group flex items-center gap-3 p-3 rounded-xl bg-surface-base border border-outline-subtle hover:border-ng-green/40 hover:bg-surface-hover transition-all"
                    >
                      <div className="shrink-0 w-10 h-10 rounded-xl bg-surface-hover border border-outline-subtle grid place-items-center text-lg group-hover:border-ng-green/40 group-hover:bg-ng-green/10 transition-colors">
                        <span aria-hidden="true">{MOBILE_MORE_EMOJI[l.href] ?? "•"}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-ink-primary font-semibold text-body-sm">{l.label}</div>
                        {l.desc && (
                          <div className="text-ink-tertiary text-caption leading-snug mt-0.5">
                            {l.desc}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 text-ink-tertiary group-hover:text-ng-green-light group-hover:translate-x-0.5 transition-all" aria-hidden="true">→</span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}

            {/* Universal contact — opens Feedback modal (which also offers WhatsApp) */}
            <button
              onClick={() => {
                setMoreOpen(false);
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new Event("open-feedback"));
                }
              }}
              className="flex items-center gap-3 p-3 rounded-xl border border-ng-green/40 bg-ng-green/10 hover:bg-ng-green/15 transition-all w-full text-left"
            >
              <div className="shrink-0 w-10 h-10 rounded-xl bg-ng-green/15 border border-ng-green/30 grid place-items-center text-lg">
                <span aria-hidden="true">💬</span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-ng-green-light font-semibold text-body-sm">Contact us · send feedback</div>
                <div className="text-ink-tertiary text-caption leading-snug mt-0.5">
                  Report a bug, ask a question, or share what could be better
                </div>
              </div>
              <span className="shrink-0 text-ng-green-light" aria-hidden="true">→</span>
            </button>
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
