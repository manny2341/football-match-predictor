"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useSession } from "@/lib/useSession";
import { useTier } from "@/lib/useTier";
import { usePricing } from "@/lib/usePricing";
import { freeUpgradePitch, lagosDay, lagosWeekday, trackUpgradeClick } from "@/lib/upgradeCta";

/**
 * One slim line under the nav for signed-in Free accounts, on every page
 * that does not already carry its own upgrade card.
 *
 * Free readers only met an upgrade prompt after running out of something.
 * This puts one plan fact in front of them on the pages they actually use
 * (home, Predict, the Acca, the match pages), with the ₦500 Week Pass as
 * the low-commitment way in. It never shows to a paid member, to a reader
 * whose plan could not be confirmed (tier null is "unknown", not "free";
 * see useTier), or to anyone signed out: those have Start free.
 *
 * Closing it hides it until tomorrow (Lagos date), on this device.
 */

const HIDDEN_ON = [
  "/subscribe", "/pricing", "/login", "/signup", "/reset-password", "/auth",
  "/account", "/settings", "/picks", "/delete-account", "/legal", "/privacy",
  "/terms", "/responsible-use",
];

const DISMISS_KEY = "bankerai:upgrade-bar-dismissed";

export function UpgradeBar() {
  const pathname = usePathname() || "/";
  const { user } = useSession();
  const { tier } = useTier(user?.email);
  const pricing = usePricing();
  const [dismissed, setDismissed] = useState(true);
  const [today, setToday] = useState<string | null>(null);

  useEffect(() => {
    const day = lagosDay();
    setToday(day);
    try {
      setDismissed(window.localStorage.getItem(DISMISS_KEY) === day);
    } catch {
      setDismissed(false);
    }
  }, []);

  const free = tier === "free" || tier === "waitlist";
  if (!user?.email || !free || dismissed || !today) return null;
  if (HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  const dayNumber = Math.floor(Date.parse(`${today}T00:00:00Z`) / 86_400_000);
  const pitch = freeUpgradePitch(pricing, lagosWeekday(), dayNumber);
  if (!pitch) return null;

  const dismiss = () => {
    setDismissed(true);
    try { window.localStorage.setItem(DISMISS_KEY, today); } catch { /* private mode */ }
  };

  return (
    <aside
      aria-label="Upgrade offer"
      data-upgrade-bar={pitch.id}
      className="relative z-30 border-b border-ds-accent/30 bg-ds-raised"
    >
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5 sm:gap-4">
        <p className="min-w-0 flex-1 text-ds-xs leading-snug text-ds-fg sm:text-ds-sm">{pitch.text}</p>
        <Link
          href={pitch.href}
          onClick={() => trackUpgradeClick({
            placement: "upgrade_bar", plan: pitch.plan, pitch: pitch.id, email: user.email,
          })}
          className="inline-flex min-h-11 shrink-0 items-center rounded-ds-md bg-ds-accent px-3 text-ds-xs font-semibold text-ds-accent-fg hover:brightness-110 sm:text-ds-sm"
        >
          {pitch.cta}
        </Link>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Hide this offer until tomorrow"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-ds-md text-ds-muted hover:text-ds-fg"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
