"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Compass } from "lucide-react";
import { guideAllowedOn } from "@/lib/guide/content";

/**
 * Guide entry point — a floating button, and the host for the panel.
 *
 * Stacked directly above the WhatsApp action in the same corner. Measured
 * rather than guessed: WhatsApp is 42x34 at right-4, sitting 86px from the
 * bottom on mobile and 24px on desktop. This button is 44px (the touch
 * minimum), so it starts at 86+34+12 = 132px on mobile and 24+34+12 = 70px on
 * desktop, leaving a 12px gap and no overlap at either size.
 *
 * What made the first version intrusive was not the corner — it was the large
 * invite CARD that opened there unasked and covered the hero. That is now an
 * inline card in the landing page's own flow (GuideInlineCard). All that
 * floats here is a button the size of the one beside it.
 *
 * The panel opens on an `open-guide` window event as well as a click, so the
 * inline card — which lives far away in the page tree — can open it without
 * either component knowing about the other. Same pattern the feedback modal
 * already uses ("open-feedback").
 */
const GuidePanel = dynamic(() => import("./GuidePanel").then((m) => m.GuidePanel), {
  ssr: false,
});

export function GuideLauncher({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("open-guide", onOpen);
    return () => window.removeEventListener("open-guide", onOpen);
  }, []);

  // Checkout, auth and internal screens: no launcher, no panel.
  if (!guideAllowedOn(pathname)) return null;

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Open BankerAI Guide"
          aria-haspopup="dialog"
          aria-expanded={open}
          title="BankerAI Guide"
          className={
            "motion-press fixed z-30 grid place-items-center w-11 h-11 rounded-full " +
            // Same right edge as the WhatsApp action, stacked 12px above it.
            "right-4 bottom-[132px] md:bottom-[70px] " +
            // Deliberately quieter than WhatsApp, which is filled accent. This
            // is secondary: an outline button that does not compete with it.
            "bg-ds-raised border border-ds-border-strong text-ds-muted shadow-ds-1 " +
            "hover:text-ds-accent hover:border-ds-accent transition-colors " +
            className
          }
        >
          <Compass size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      )}

      {open && <GuidePanel onClose={() => setOpen(false)} />}
    </>
  );
}

/** Fired by the inline card. Exported so callers don't hand-roll the string. */
export function openGuide() {
  window.dispatchEvent(new Event("open-guide"));
}
