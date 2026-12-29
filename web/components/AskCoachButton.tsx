"use client";

import { Bot } from "lucide-react";
/**
 * Contextual entry point for "Ask the Coach". Sits on any pick card / slip
 * leg — clicking opens a modal with a chat preloaded with that match's
 * context so the first question is naturally about that pairing.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import type { MatchContext } from "./CoachChat";

/**
 * The chat is loaded only when the modal opens.
 *
 * CoachChat pulls react-markdown (with remark/micromark/mdast) and the AI SDK
 * — a 144KB markdown chunk plus a 168KB SDK chunk. This button sits on every
 * pick card, so importing it statically meant every visitor to /picks
 * downloaded a markdown parser and an LLM client to render a button they may
 * never press. /picks was 303KB of First Load JS on that account.
 *
 * ssr:false because the chat is interactive-only and has no meaningful
 * server-rendered form.
 */
const CoachChat = dynamic(
  () => import("./CoachChat").then((m) => m.CoachChat),
  {
    ssr: false,
    loading: () => (
      <div className="flex-1 min-h-0 grid place-items-center text-caption text-ink-tertiary">
        Loading coach…
      </div>
    ),
  },
);

interface AskCoachButtonProps {
  matchContext: MatchContext;
  /** Compact = icon-only chip, full = "Ask about this pick". */
  variant?: "compact" | "full";
}

export function AskCoachButton({ matchContext, variant = "compact" }: AskCoachButtonProps) {
  const [open, setOpen] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  // This effect runs after React commits. Restoring focus from the click or
  // key handler itself races the modal unmount; the disappearing close button
  // can win that race and leave focus on <body>.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const frame = requestAnimationFrame(() => launcherRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Keep keyboard focus inside the modal and restore it to the launcher when
  // the modal closes. A visually modal sheet must behave modally too.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, open]);

  // Prevent body scroll while modal open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  const starters = matchContext.home && matchContext.away ? (() => {
    const { home, away, pickLabel, market, pickProb } = matchContext;
    const conf = pickProb != null ? Math.round(pickProb * 100) : null;
    if (pickLabel) {
      return [
        `Why does the model back ${pickLabel}${conf != null ? ` at ${conf}%` : ""}?`,
        `What could go wrong with this ${market || "pick"}?`,
        `How have ${home} and ${away} played recently?`,
      ];
    }
    return [
      `Is ${home} the safer bet here?`,
      `How have ${home} and ${away} played recently?`,
      `What's the H2H story between them?`,
    ];
  })() : undefined;

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        onClick={() => setOpen(true)}
        className={
          variant === "compact"
            ? "inline-flex min-h-11 items-center gap-1.5 text-caption bg-surface-hover border border-outline-subtle hover:border-ng-green text-ink-secondary hover:text-ink-primary px-3 rounded-xl font-semibold transition-colors"
            : "inline-flex min-h-11 items-center gap-1.5 bg-gradient-brand text-white font-semibold px-3 rounded-md text-body-sm hover:brightness-110 transition-all"
        }
      >
        <Bot size={16} strokeWidth={2} aria-hidden="true" /> Ask the Coach
      </button>

      {/* Into <body>: inside a glass panel, `position: fixed` resolves against
          the panel rather than the screen. See SlipAuditModal. */}
      {open && createPortal(
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={close}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="coach-dialog-title"
            className="w-full max-w-2xl bg-surface-raised rounded-t-2xl sm:rounded-2xl border border-outline-strong shadow-card-hover max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-outline-subtle">
              <div>
                <h2 id="coach-dialog-title" className="text-caption text-ds-accent font-bold tracking-widest uppercase"><Bot size={16} strokeWidth={2} aria-hidden="true" /> THE COACH</h2>
                {matchContext.home && matchContext.away && (
                  <div className="text-ink-primary font-semibold text-body-sm">
                    {matchContext.home} vs {matchContext.away}
                  </div>
                )}
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                className="inline-grid h-11 w-11 place-items-center rounded-lg text-ink-tertiary hover:bg-surface-hover hover:text-ink-primary text-2xl leading-none"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            {/* min-h-0 is doing real work here. A flex child defaults to
                min-height:auto, which refuses to shrink below its content —
                so the chat kept its full height, the modal clipped the
                overflow, and the bottom of a long answer sat permanently
                below the fold with no way to reach it. The scroll container
                was scrolling; its lower portion was simply outside the box.

                The chat is now sized BY the space available (flex-1 min-h-0)
                rather than asserting 55vh and hoping it fits, so the answer
                scrolls to its end and the composer stays on screen at every
                viewport height. */}
            <div className="flex-1 min-h-0 overflow-hidden p-3 sm:p-4 flex flex-col">
              <CoachChat
                matchContext={matchContext}
                starterPrompts={starters}
                heightClass="flex-1 min-h-0"
              />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
