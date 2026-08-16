"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Compass } from "lucide-react";
import { guideAllowedOn } from "@/lib/guide/content";

/**
 * Guide entry point — a header control, and the host for the panel.
 *
 * The first version put a floating invite card at bottom-[142px] on mobile. It
 * cleared the WhatsApp button, which is what I measured, and sat squarely on
 * top of the hero paragraph, which is what mattered. Nothing about the Guide
 * belongs in fixed position over the page any more: the invite is now an
 * inline card in the landing page's own flow (GuideInlineCard), and this is a
 * 36px button beside the theme toggle.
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
      <button
        onClick={() => setOpen(true)}
        aria-label="Open BankerAI Guide"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="BankerAI Guide"
        className={
          "w-9 h-9 grid place-items-center rounded-lg border border-outline-subtle " +
          "bg-surface-raised text-ink-secondary hover:text-ink-primary " +
          "hover:border-outline-strong transition-colors " +
          className
        }
      >
        <Compass size={16} strokeWidth={2} aria-hidden="true" />
      </button>

      {open && <GuidePanel onClose={() => setOpen(false)} />}
    </>
  );
}

/** Fired by the inline card. Exported so callers don't hand-roll the string. */
export function openGuide() {
  window.dispatchEvent(new Event("open-guide"));
}
