"use client";

import { useEffect, useRef, useState, Children, type ReactNode } from "react";

/**
 * Results that arrive like lock-screen notifications.
 *
 * The idea: a settled pick IS a notification — the model reporting back after
 * the whistle. So rather than fading the whole block in at once, each result
 * springs up into place in sequence, newest first, the way alerts land on a
 * phone.
 *
 * Two things this deliberately does NOT do:
 *
 *  - No collapsed-stack-that-expands. It looks great in a demo and causes a
 *    layout shift on every real page load, because the container's height
 *    changes as it fans out. Here the list occupies its final height from the
 *    first frame and only transform/opacity animate, so CLS stays zero and the
 *    whole thing runs on the compositor.
 *
 *  - No animation for people who don't want it. `prefers-reduced-motion` skips
 *    straight to the resting state — vestibular triggers aren't a nice-to-have.
 *
 * Mirrors Reveal's safety net: if the observer never fires (mobile Safari drops
 * the first callback often enough to matter), a timeout reveals everything
 * anyway. Content is never left invisible.
 */
export function NotificationFeed({
  children,
  stagger = 90,
  className = "",
}: {
  children: ReactNode;
  /** Gap between each arrival, ms. ~90 reads as a burst; >150 drags. */
  stagger?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [instant, setInstant] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setInstant(true);
      setShown(true);
      return;
    }

    const el = ref.current;
    if (!el) return;

    // Safety net — never leave the feed invisible if the observer misfires.
    const safety = setTimeout(() => setShown(true), 600);

    if (typeof IntersectionObserver === "undefined") {
      setShown(true);
      return () => clearTimeout(safety);
    }

    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry && (entry.isIntersecting || entry.intersectionRatio > 0)) {
          setShown(true);
          obs.disconnect();
        }
      },
      // Fire a little before the block is fully on screen so the first card is
      // already settling as the user arrives, rather than starting cold.
      { threshold: 0.05, rootMargin: "0px 0px -10% 0px" },
    );
    obs.observe(el);
    return () => {
      clearTimeout(safety);
      obs.disconnect();
    };
  }, []);

  const items = Children.toArray(children);

  return (
    <div ref={ref} className={className}>
      {items.map((child, i) => (
        <div
          key={i}
          style={{
            opacity: shown ? 1 : 0,
            // Up-and-in: starts low and slightly small, settles into place.
            transform: shown ? "translateY(0) scale(1)" : "translateY(26px) scale(0.965)",
            transition: instant
              ? "none"
              : // easeOutQuint — decisive arrival, settles without wobbling.
                `opacity 460ms cubic-bezier(0.22,1,0.36,1) ${i * stagger}ms, ` +
                `transform 560ms cubic-bezier(0.22,1,0.36,1) ${i * stagger}ms`,
            willChange: shown ? "auto" : "opacity, transform",
          }}
        >
          {child}
        </div>
      ))}
    </div>
  );
}
