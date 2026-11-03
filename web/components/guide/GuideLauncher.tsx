"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Compass } from "lucide-react";
import { guideAllowedOn } from "@/lib/guide/content";
import { TUCKED_CLASSES, useTuckOnScroll } from "@/lib/useTuckOnScroll";

/**
 * Guide entry point — a floating button, and the host for the panel.
 *
 * Stacked directly above the WhatsApp action in the same corner. Measured
 * rather than guessed: WhatsApp is 42x34 at right-4, sitting 86px from the
 * bottom on mobile and 24px on desktop. This sits at 132px / 70px, a 12px gap
 * above it, with no overlap at any size tested.
 *
 * It carries a visible "Guide" label rather than being icon-only. WhatsApp can
 * get away with a bare glyph because everyone already knows that logo; a
 * compass tells a first-time visitor nothing, so an unlabelled button is one
 * they have to tap to understand — which means most never will. The word is
 * what makes it clickable on sight, and it costs about 50px of a corner
 * nobody was using.
 *
 * Phones get no floating button at all: even at 44px it sat over pick
 * labels, fixture arrows and the Pricing button beside WhatsApp (audit,
 * 3 Nov 2026). There the Guide opens from the More menu, through the same
 * `open-guide` event. Before that, on phones: the corner is not empty: at 390px the 140px pill
 * sat over body text on every page (track record title, update notes, the
 * accumulator stats), even at rest. Below md it is a 44px round button the
 * size of the WhatsApp one; the label returns from md up.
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
  const tucked = useTuckOnScroll();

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
            "motion-press fixed z-30 hidden md:inline-flex items-center justify-center gap-2 h-11 w-11 rounded-full md:w-auto md:pl-3.5 md:pr-4 " +
            // Same right edge as the WhatsApp action, stacked 12px above it.
            "right-4 bottom-[140px] md:bottom-[70px] " +
            // Deliberately quieter than WhatsApp, which is filled accent. This
            // is secondary: an outline button that does not compete with it.
            "bg-ds-raised border border-ds-border-strong text-ds-fg shadow-ds-1 " +
            "hover:text-ds-accent hover:border-ds-accent " +
            "transition-[color,border-color,transform,opacity] duration-200 " +
            // Steps aside on phones while the reader scrolls down.
            (tucked ? TUCKED_CLASSES + " " : "") +
            className
          }
        >
          <Compass size={17} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ds-accent" />
          <span className="hidden text-ds-sm font-medium whitespace-nowrap md:inline">Guide</span>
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
