"use client";

import { Children, isValidElement, type ReactNode } from "react";

/**
 * Sequenced entrance for a list of items.
 *
 * Exists so components stop reinventing delay arithmetic. Every list that
 * wanted a staggered entrance was computing `index * 60` inline, which meant
 * the step lived in a dozen places and none of them were reachable from the
 * motion tokens.
 *
 * CSS-only by design. The animation runs from a keyframe with a per-item
 * `animation-delay`; there is no JS timer, no state, and no re-render per
 * item. Under `prefers-reduced-motion` the tokens collapse to 0ms and every
 * item lands at once — visible immediately, which is the point.
 *
 * A hard cap on the delay matters more than it looks: a 25-pick list at 60ms
 * a step would leave the last card blank for a second and a half, which reads
 * as a broken feed rather than a considered entrance.
 */

/** Beyond this many items the delay stops growing. */
const MAX_STEPS = 8;

export function Stagger({
  children,
  className = "",
  step = 1,
}: {
  children: ReactNode;
  className?: string;
  /** Multiplier on --motion-stagger, for lists that want a slower cadence. */
  step?: number;
}) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <div className={className}>
      {items.map((child, i) => (
        <div
          key={child.key ?? i}
          className="motion-rise"
          style={{
            animationDelay: `calc(var(--motion-stagger) * ${Math.min(i, MAX_STEPS) * step})`,
          }}
        >
          {child}
        </div>
      ))}
    </div>
  );
}

/**
 * Single-item version, for content that isn't in a list but should still
 * arrive rather than appear. `delayStep` is in stagger units, not ms, so it
 * scales with the token.
 */
export function Rise({
  children,
  delayStep = 0,
  className = "",
}: {
  children: ReactNode;
  delayStep?: number;
  className?: string;
}) {
  return (
    <div
      className={`motion-rise ${className}`}
      style={{ animationDelay: `calc(var(--motion-stagger) * ${delayStep})` }}
    >
      {children}
    </div>
  );
}
