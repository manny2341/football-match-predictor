"use client";

import { ArrowDown } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { track } from "@vercel/analytics";
import { useSlip } from "@/lib/predictorSlip";

/**
 * Phone-only bar that keeps the main action one tap away on a long page.
 *
 * Shown only in the stretches where no other "check a match" control is on
 * screen: after the hero's own button has scrolled away, and hidden again
 * while the Match Predictor is in view, where a second button would only
 * repeat the one beside it.
 *
 * It sits in the slip tray's slot (above the tab bar, clear of the help
 * button on the right) and steps aside whenever the slip has a leg, because
 * then the tray is there and is the more useful thing.
 *
 * Portalled to <body>, like SlipTray: the page shell's backdrop-filter makes
 * position:fixed resolve against the shell instead of the screen, which put
 * the bar 6,000px down the page rather than above the tab bar.
 */
export function StickyCheckBar({ signedIn }: { signedIn: boolean }) {
  const slip = useSlip();
  const [show, setShow] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    let frame = 0;
    const visible = (el: Element | null) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    };
    const update = () => {
      frame = 0;
      // The button itself, not the hero section: on phones that section also
      // holds the match list and the pick, two screens past the button.
      const hero = document.getElementById("home-hero-cta");
      const pastHero = !!hero && hero.getBoundingClientRect().bottom < 0;
      const busy = visible(document.querySelector('[aria-label="Match Predictor"]'));
      setShow(pastHero && !busy);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const visibleNow = show && slip.length === 0;
  if (!mounted) return null;
  return createPortal(
    <div
      className={`fixed z-[34] left-3 right-[76px] bottom-[calc(72px+env(safe-area-inset-bottom,0px))] transition-[opacity,transform] duration-300 motion-reduce:transition-none md:hidden ${
        visibleNow ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"
      }`}
      aria-hidden={!visibleNow}
    >
      <a
        href="#match-predictor-tool"
        tabIndex={visibleNow ? 0 : -1}
        onClick={() => track("landing_sticky_cta", { signed_in: signedIn })}
        className="flex min-h-[48px] items-center justify-center gap-2 rounded-ds-full bg-ds-accent px-5 text-ds-sm font-semibold text-ds-accent-fg shadow-ds-glow transition-[filter] hover:brightness-[1.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
      >
        {signedIn ? "Check a match" : "Check a match free"}
        <ArrowDown size={16} aria-hidden="true" />
      </a>
    </div>,
    document.body,
  );
}
