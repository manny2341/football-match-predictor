"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Fades + slides content into view once it hits the viewport, with a 400ms
 * safety net so content is never invisible if the observer misfires (mobile
 * Safari sometimes drops the initial callback).
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Fallback: always reveal after 400ms even if the observer never fires.
    const safety = setTimeout(() => setShown(true), 400);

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
      { threshold: 0.05, rootMargin: "0px 0px -5% 0px" },
    );
    obs.observe(el);
    return () => {
      clearTimeout(safety);
      obs.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: shown ? 1 : 0,
        transform: shown ? "translateY(0)" : "translateY(16px)",
        // Duration and easing come from the tokens, so the reduced-motion
        // block can actually reach them. Hardcoded "0.5s ease-out" here meant
        // this kept animating for people who had asked it not to — the media
        // query can only zero the variables, and this read none of them.
        // 500ms was also outside the 200-400ms the rest of the UI moves at.
        transition: `opacity var(--motion-slow) var(--ease) ${delay}ms, transform var(--motion-slow) var(--ease) ${delay}ms`,
        // will-change only while the transition is pending. Leaving it set
        // permanently pins a compositor layer per Reveal for the life of the
        // page, which costs real memory on the mid-range Android this is
        // mostly read on.
        willChange: shown ? "auto" : "opacity, transform",
      }}
    >
      {children}
    </div>
  );
}
