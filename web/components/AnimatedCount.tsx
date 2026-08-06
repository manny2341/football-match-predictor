"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Counts from `from` (default 0) up to `value` with an ease-out curve.
 * Small, self-contained, no motion library needed.
 */
export function AnimatedCount({
  value,
  from = 0,
  duration = 1200,
  format = (n) => Math.round(n).toString(),
  className = "",
}: {
  value: number;
  from?: number;
  duration?: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const [display, setDisplay] = useState(from);
  const startRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    // Honour reduced-motion: land on the value immediately. A number ticking
    // up is exactly the kind of motion people disable it for, and unlike a
    // CSS transition an rAF loop is untouched by the media query.
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setDisplay(value);
      return;
    }

    startRef.current = null;
    const step = (t: number) => {
      if (startRef.current == null) startRef.current = t;
      const elapsed = t - startRef.current;
      const p = Math.min(1, elapsed / duration);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(from + (value - from) * eased);
      if (p < 1) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [value, from, duration]);

  return <span className={`tabular-nums ${className}`}>{format(display)}</span>;
}
