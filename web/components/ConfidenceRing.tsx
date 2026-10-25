"use client";

import { useEffect, useState } from "react";
/**
 * Circular confidence gauge — stroke arc, centre label.
 * Colour scales green (high) → gold (mid) → grey (low).
 */
export function ConfidenceRing({
  value,             // 0..1
  size = 64,
  stroke = 6,
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = c * clamped;

  const colour =
    clamped >= 0.65 ? "#2FCC7F" :
    clamped >= 0.45 ? "#F0C34A" :
                      "#676C74";

  const pct = Math.round(clamped * 100);

  // Draw on mount rather than appearing filled. Without this the ring only
  // animates when the value CHANGES, so the first render — the one people
  // actually see — pops in complete. Two frames of delay lets the browser
  // paint the empty ring first so the transition has somewhere to travel
  // from. Under reduced motion the transition is ~0ms, so it simply appears.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setDrawn(true)));
    return () => cancelAnimationFrame(id);
  }, []);
  const shown = drawn ? dash : 0;

  return (
    <div
      className="relative inline-grid place-items-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={label ? `${label} ${pct}%` : `${pct}% estimated chance`}
    >
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#232830"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={colour}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${shown} ${c - shown}`}
          // Tokenised so reduced-motion applies; 600ms was also the slowest
          // thing in the UI by 3x.
          style={{ transition: "stroke-dasharray var(--motion-slow) var(--ease)" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span
          className="font-display font-bold tabular-nums"
          style={{ fontSize: Math.max(11, size * 0.28), color: colour }}
        >
          {pct}%
        </span>
      </div>
    </div>
  );
}
