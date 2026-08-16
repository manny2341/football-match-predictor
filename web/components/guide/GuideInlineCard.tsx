"use client";

import { useEffect, useState } from "react";
import { Compass, X } from "lucide-react";
import { track } from "@vercel/analytics";
import { hasSeenGuide, isDismissed, dismissGuide, markGuideSeen } from "@/lib/guide/state";
import { openGuide } from "./GuideLauncher";

/**
 * First-visit onboarding, in the page's own flow.
 *
 * No fixed positioning, no overlay, no scroll lock. It occupies a row of the
 * landing page between the hero and the next section, so scrolling past it is
 * the natural way to ignore it — which is what most people will do, and should
 * be able to do without dismissing anything.
 *
 * Renders nothing at all for a returning or dismissed visitor. It also renders
 * nothing on the server: the decision depends on localStorage, and guessing
 * during SSR would either flash the card at people who dismissed it or reserve
 * space for a card that never comes. Both are worse than appearing a frame
 * late, and since it sits below the hero there is no LCP cost either way.
 */
export function GuideInlineCard() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!hasSeenGuide() && !isDismissed()) setShow(true);
  }, []);

  if (!show) return null;

  return (
    <section
      aria-labelledby="guide-inline-title"
      className="motion-rise rounded-2xl border border-ds-border bg-ds-raised px-4 py-4 sm:px-5"
    >
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="shrink-0 mt-0.5 w-9 h-9 rounded-ds-md border border-ds-accent/30 bg-ds-accent/10 grid place-items-center"
        >
          <Compass size={16} strokeWidth={2} className="text-ds-accent" />
        </span>

        <div className="flex-1 min-w-0">
          <p className="text-ds-xs font-semibold uppercase tracking-widest text-ds-muted">
            BankerAI Guide
          </p>
          <h2
            id="guide-inline-title"
            className="mt-1 text-ds-sm text-ds-fg leading-relaxed font-normal"
          >
            New here? Take a quick tour of how BankerAI works.
          </h2>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                markGuideSeen();
                track("guide_onboarding_started", { from: "inline" });
                openGuide();
              }}
              className="motion-press inline-flex items-center gap-2 min-h-[44px] px-4 rounded-ds-md bg-ds-accent text-ds-accent-fg text-ds-sm font-semibold hover:brightness-[1.08] active:brightness-95 transition-[filter] duration-ds"
            >
              Show me around
              <span aria-hidden="true">→</span>
            </button>
            <button
              onClick={() => {
                dismissGuide();
                track("guide_dismissed", { from: "inline" });
                setShow(false);
              }}
              className="motion-press inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-ds-md text-ds-sm font-medium text-ds-muted hover:text-ds-fg hover:bg-ds-hover transition-colors"
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
              Not now
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
