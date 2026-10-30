"use client";

import { useEffect, useState } from "react";

/**
 * Should the floating corner buttons (Guide, WhatsApp) step aside?
 *
 * True while the reader is scrolling down past the first screen, false the
 * moment they scroll back up. On a 390px phone the two buttons sit over the
 * right third of the content, which is where pick notes, filter buttons and
 * fixture times end up; measured on the live site they covered text on every
 * page checked. Reading is scrolling down, reaching for help is scrolling
 * up, so this keeps them out of the first and in reach for the second.
 *
 * Callers apply the result with `max-md:` classes only: on desktop the
 * corner is empty margin and the buttons never cover anything.
 */
export function useTuckOnScroll(threshold = 120): boolean {
  const [tucked, setTucked] = useState(false);

  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        // Ignore sub-8px jitter (iOS rubber-banding reports tiny reversals).
        if (Math.abs(y - last) < 8) return;
        setTucked(y > threshold && y > last);
        last = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [threshold]);

  return tucked;
}

/** Classes for a tucked corner button — mobile only, see above. */
export const TUCKED_CLASSES = "max-md:translate-y-28 max-md:opacity-0 max-md:pointer-events-none";
