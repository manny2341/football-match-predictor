"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useSession } from "@/lib/useSession";
import { DESKTOP_PRIMARY as PRIMARY_LINKS, DESKTOP_MORE as MORE_LINKS } from "@/lib/nav";

export function Nav() {
  const path = usePathname();
  const { user, loading } = useSession();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const initial = (user?.email || "?").slice(0, 1).toUpperCase();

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

  return (
    <nav className="sticky top-0 z-40 bg-surface-base/80 backdrop-blur-xl border-b border-outline-subtle">
      <div className="max-w-6xl mx-auto flex items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2 group">
          <span className="w-8 h-8 rounded-lg bg-gradient-brand grid place-items-center text-white text-sm font-bold shadow-glow-brand group-hover:scale-105 transition-transform">
            B
          </span>
          <span className="font-display font-bold text-lg tracking-tight text-ink-primary">
            BankerAI
          </span>
        </Link>

        {/* Desktop nav */}
        <div className="hidden md:flex items-center gap-1 text-body-sm">
          {PRIMARY_LINKS.map((l) => {
            const active = path === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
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
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg transition-colors ${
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
              <div className="absolute right-0 mt-2 w-48 bg-surface-raised border border-outline-strong rounded-lg shadow-card-hover py-1 z-50">
                {MORE_LINKS.map((l) => {
                  const active = path === l.href;
                  const cls = `block px-4 py-2 text-body-sm transition-colors ${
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
          <ThemeToggle />
          {loading ? (
            <span className="w-9 h-9 rounded-lg bg-surface-raised animate-pulse" aria-hidden />
          ) : user ? (
            <Link
              href="/account"
              aria-label="Account"
              title={user.email || "Account"}
              className="w-9 h-9 grid place-items-center rounded-lg bg-gradient-brand text-white font-display font-bold text-body-sm shadow-glow-brand hover:brightness-110 transition-all"
            >
              {initial}
            </Link>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 border border-outline-strong text-ink-primary px-3 py-2 rounded-lg text-body-sm font-semibold hover:bg-surface-hover transition-colors"
            >
              Log in
            </Link>
          )}
          <Link
            href="/#signup"
            className="hidden sm:inline-flex items-center gap-1.5 bg-gradient-brand px-4 py-2 rounded-lg text-body-sm font-semibold text-white shadow-glow-brand hover:brightness-110 transition-all"
          >
            Join waitlist
          </Link>
        </div>
      </div>
    </nav>
  );
}
