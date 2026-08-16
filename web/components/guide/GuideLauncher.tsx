"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Compass, X } from "lucide-react";
import { guideAllowedOn } from "@/lib/guide/content";
import { hasSeenGuide, isDismissed, dismissGuide, markGuideSeen } from "@/lib/guide/state";

/**
 * The only Guide code in the initial bundle.
 *
 * The panel, the chat and the AI SDK types all sit behind next/dynamic with
 * ssr:false, so a first visit downloads a button and nothing else. Landing-page
 * LCP measured 1.14s on a throttled Pixel 5 before this existed and must stay
 * there — an onboarding aid that slows down the page it introduces has
 * defeated itself.
 */
const GuidePanel = dynamic(() => import("./GuidePanel").then((m) => m.GuidePanel), {
  ssr: false,
});

/** Long enough that the page has painted and the reader has oriented; short
 *  enough to still feel like a greeting. Only ever fires for a first visit. */
const INVITE_DELAY_MS = 2600;

export function GuideLauncher() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [invite, setInvite] = useState(false);
  const [ready, setReady] = useState(false);

  // Read storage after mount — reading during render would desync hydration.
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!ready || !guideAllowedOn(pathname)) return;
    if (hasSeenGuide() || isDismissed()) return;
    const t = setTimeout(() => setInvite(true), INVITE_DELAY_MS);
    return () => clearTimeout(t);
  }, [ready, pathname]);

  if (!ready || !guideAllowedOn(pathname)) return null;

  return (
    <>
      {/* The invite. A compact card, never a takeover — the brief's "do not
          immediately cover the entire screen", and also just better manners. */}
      {invite && !open && (
        <div
          role="dialog"
          aria-label="BankerAI Guide"
          className={[
            "fixed z-30 motion-rise",
            // Three things already float in this corner: the tab bar (72px
            // + safe area), FeedbackModal's WhatsApp button at bottom-[86px],
            // and the PWA prompt. The Guide stacks ABOVE the WhatsApp button
            // rather than on top of it — 86 + 44 (button) + 12 (gap) = 142.
            "left-4 right-4 bottom-[142px]",
            "md:left-auto md:right-5 md:bottom-[80px] md:w-[330px]",
            "bg-ds-raised border border-ds-border rounded-2xl shadow-ds-2 p-4",
          ].join(" ")}
        >
          <div className="flex items-start gap-3">
            <span className="shrink-0 mt-0.5 w-9 h-9 rounded-ds-md bg-ds-accent/12 border border-ds-accent/30 grid place-items-center">
              <Compass size={16} strokeWidth={2} aria-hidden="true" className="text-ds-accent" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-ds-xs font-semibold uppercase tracking-widest text-ds-muted">
                BankerAI Guide
              </p>
              <p className="mt-1 text-ds-sm text-ds-fg leading-relaxed">
                New here? I can show you how BankerAI works in about a minute.
              </p>
            </div>
            <button
              onClick={() => {
                markGuideSeen();
                setInvite(false);
              }}
              aria-label="Dismiss"
              className="motion-press shrink-0 -mr-1 -mt-1 w-8 h-8 grid place-items-center rounded-ds-sm text-ds-muted hover:text-ds-fg hover:bg-ds-hover"
            >
              <X size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                setInvite(false);
                setOpen(true);
              }}
              className="motion-press flex-1 min-h-[44px] px-4 rounded-ds-md bg-ds-accent text-ds-accent-fg text-ds-sm font-medium hover:brightness-[1.08]"
            >
              Show me
            </button>
            <button
              onClick={() => {
                dismissGuide();
                setInvite(false);
              }}
              className="motion-press min-h-[44px] px-4 rounded-ds-md text-ds-sm font-medium text-ds-muted border border-ds-border-strong hover:text-ds-fg hover:bg-ds-hover"
            >
              Not now
            </button>
          </div>
        </div>
      )}

      {/* Persistent entry point (§4: "remain available after onboarding"). */}
      {!open && !invite && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Open BankerAI Guide"
          className={[
            "motion-press fixed z-30 grid place-items-center",
            // Same stack as the invite above: clears the WhatsApp FAB.
            "right-4 bottom-[142px] md:right-5 md:bottom-[80px]",
            "w-11 h-11 rounded-full bg-ds-raised border border-ds-border-strong",
            "text-ds-muted hover:text-ds-accent hover:border-ds-accent shadow-ds-1",
            "transition-colors",
          ].join(" ")}
        >
          <Compass size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      )}

      {open && <GuidePanel onClose={() => setOpen(false)} />}
    </>
  );
}
