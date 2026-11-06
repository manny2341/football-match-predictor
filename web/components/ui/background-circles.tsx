"use client";

import { motion, useReducedMotion } from "motion/react";

/**
 * Background Circles (adapted from Kokonut UI).
 *
 * Changes from the pasted original, each for a reason:
 * - `motion/react` (the package installed) instead of `framer-motion`, and a
 *   plain class join instead of `clsx`, so no second dependency.
 * - The ring glows were built as Tailwind classes at runtime and the
 *   section glows used "#0F766E/30%"; neither renders. Both are real CSS now.
 * - Default variant is "primary" (teal, the brand colour). The original
 *   defaulted to red, which on a picks site reads as "loss".
 * - The heading renders as h2 by default: a page has one h1, and this would
 *   sit inside a page that already has one. Pass `as="h1"` for a page where
 *   this is the hero.
 * - The hard-coded "Kokonut UI" credit text is removed from the visible copy.
 * - Motion stops for prefers-reduced-motion, and the full-screen height is
 *   a default the caller can override through className.
 *
 * Not used anywhere yet. It is a decorative section background, not a
 * control, so it is not exported from components/ui/index.ts.
 */

const COLOR_VARIANTS = {
  primary:    { border: ["border-emerald-500/60", "border-cyan-400/50", "border-slate-600/30"], gradient: "from-emerald-500/30", glow: "rgba(16, 185, 129, 0.10)" },
  secondary:  { border: ["border-violet-500/60", "border-fuchsia-400/50", "border-slate-600/30"], gradient: "from-violet-500/30", glow: "rgba(139, 92, 246, 0.10)" },
  tertiary:   { border: ["border-orange-500/60", "border-yellow-400/50", "border-slate-600/30"], gradient: "from-orange-500/30", glow: "rgba(249, 115, 22, 0.10)" },
  quaternary: { border: ["border-purple-500/60", "border-pink-400/50", "border-slate-600/30"], gradient: "from-purple-500/30", glow: "rgba(168, 85, 247, 0.10)" },
  quinary:    { border: ["border-red-500/60", "border-rose-400/50", "border-slate-600/30"], gradient: "from-red-500/30", glow: "rgba(239, 68, 68, 0.10)" },
  senary:     { border: ["border-blue-500/60", "border-sky-400/50", "border-slate-600/30"], gradient: "from-blue-500/30", glow: "rgba(59, 130, 246, 0.10)" },
  septenary:  { border: ["border-gray-500/60", "border-gray-400/50", "border-slate-600/30"], gradient: "from-gray-500/30", glow: "rgba(107, 114, 128, 0.10)" },
  octonary:   { border: ["border-red-500/60", "border-rose-400/50", "border-slate-600/30"], gradient: "from-red-500/30", glow: "rgba(239, 68, 68, 0.10)" },
} as const;

export type BackgroundCirclesVariant = keyof typeof COLOR_VARIANTS;

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

function AnimatedGrid({ still }: { still: boolean }) {
  return (
    <motion.div
      className="absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,transparent_30%,black)]"
      animate={still ? undefined : { backgroundPosition: ["0% 0%", "100% 100%"] }}
      transition={{ duration: 40, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
    >
      <div className="h-full w-full [background-image:repeating-linear-gradient(100deg,#64748B_0%,#64748B_1px,transparent_1px,transparent_4%)] opacity-20" />
    </motion.div>
  );
}

interface BackgroundCirclesProps {
  title?: string;
  description?: string;
  className?: string;
  variant?: BackgroundCirclesVariant;
  as?: "h1" | "h2";
}

export function BackgroundCircles({
  title = "Background Circles",
  description = "Optional Description",
  className,
  variant = "primary",
  as: Heading = "h2",
}: BackgroundCirclesProps) {
  const styles = COLOR_VARIANTS[variant];
  const still = useReducedMotion() ?? false;

  return (
    <div
      className={cx(
        "relative flex h-screen w-full items-center justify-center overflow-hidden",
        "bg-white dark:bg-black/5",
        className,
      )}
    >
      <AnimatedGrid still={still} />
      <div className="absolute h-[min(480px,90vw)] w-[min(480px,90vw)]" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <motion.div
            key={i}
            className={cx(
              "absolute inset-0 rounded-full",
              "border-2 bg-gradient-to-br to-transparent",
              styles.border[i],
              styles.gradient,
            )}
            animate={still ? undefined : { rotate: 360, scale: [1, 1.05 + i * 0.05, 1], opacity: [0.8, 1, 0.8] }}
            transition={{ duration: 5, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
          >
            <div
              className="absolute inset-0 rounded-full mix-blend-screen"
              style={{ background: `radial-gradient(ellipse at center, ${styles.glow}, transparent 70%)` }}
            />
          </motion.div>
        ))}
      </div>

      <motion.div
        className="relative z-10 px-4 text-center"
        initial={still ? false : { opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
      >
        <Heading
          className={cx(
            "text-5xl font-bold tracking-tight md:text-7xl",
            "bg-gradient-to-b from-slate-950 to-slate-700 bg-clip-text text-transparent dark:from-slate-100 dark:to-slate-300",
            "drop-shadow-[0_0_32px_rgba(94,234,212,0.4)]",
          )}
        >
          {title}
        </Heading>
        {description && (
          <motion.p
            className="mt-6 text-lg text-slate-950 dark:text-white md:text-xl"
            initial={still ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2 }}
          >
            {description}
          </motion.p>
        )}
      </motion.div>

      <div className="absolute inset-0 [mask-image:radial-gradient(90%_60%_at_50%_50%,#000_40%,transparent)]" aria-hidden="true">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(15,118,110,0.3),transparent_70%)] blur-[120px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(45,212,191,0.15),transparent)] blur-[80px]" />
      </div>
    </div>
  );
}
