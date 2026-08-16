"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { X, ArrowLeft, Compass } from "lucide-react";
import { track } from "@vercel/analytics";
import {
  GUIDE_NODES,
  GUIDE_ROUTES,
  contextFor,
  type GuideAction,
} from "@/lib/guide/content";
import { markGuideSeen, dismissGuide } from "@/lib/guide/state";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { GuideChat } from "./GuideChat";

/**
 * The Guide surface: a drawer on desktop, a bottom sheet on mobile.
 *
 * Everything except free-text is deterministic — a walk over GUIDE_NODES. No
 * network, no tokens, no chance of inventing a fact, and it works before the
 * user has an account. The model is only reached when someone types a
 * question, which is the one part a script cannot do.
 */
export function GuidePanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const panelRef = useRef<HTMLDivElement>(null);

  // null = the route-aware opening card; otherwise a node id.
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [chatting, setChatting] = useState(false);

  useFocusTrap(panelRef, true, onClose);

  useEffect(() => {
    markGuideSeen();
    track("guide_opened", { path: pathname });
  }, [pathname]);

  // Lock the page behind the sheet, matching what the More sheet already does.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const ctx = contextFor(pathname);
  const node = nodeId ? GUIDE_NODES[nodeId] : null;

  function go(a: GuideAction) {
    if (a.route) {
      track("guide_navigation_clicked", { to: a.route, from: nodeId || "context" });
      router.push(GUIDE_ROUTES[a.route]);
      onClose();
      return;
    }
    if (a.chat) {
      track("guide_chat_opened", {});
      setChatting(true);
      return;
    }
    if (a.next) {
      if (a.next.startsWith("tour-1")) track("guide_tour_started", {});
      if (a.next === "done") track("guide_tour_completed", {});
      if (nodeId?.startsWith("i-") || a.next.startsWith("i-")) {
        track("guide_interest_selected", { interest: a.next });
      }
      track("guide_feature_clicked", { node: a.next });
      setHistory((h) => [...h, nodeId ?? "__context__"]);
      setNodeId(a.next);
    }
  }

  function back() {
    setHistory((h) => {
      const prev = h[h.length - 1];
      setNodeId(prev === "__context__" || prev === undefined ? null : prev);
      return h.slice(0, -1);
    });
  }

  function skip() {
    track(node?.id?.startsWith("tour-") ? "guide_tour_skipped" : "guide_dismissed", {});
    dismissGuide();
    onClose();
  }

  const inTour = !!node?.id.startsWith("tour-");
  const title = node ? "BankerAI Guide" : ctx.title;
  const lines = node ? node.body : [ctx.body];
  const actions = node ? node.actions : ctx.actions;

  return (
    <>
      {/* Scrim. Tapping it closes without the fortnight-long dismissal —
          "I'm done reading" is not "stop offering this". */}
      <div
        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        className={[
          "fixed z-50 outline-none",
          // Mobile: bottom sheet, clear of the tab bar.
          "left-0 right-0 bottom-0 rounded-t-3xl max-h-[85svh]",
          // Desktop: right-hand drawer.
          "md:left-auto md:right-5 md:bottom-5 md:w-[380px] md:rounded-2xl md:max-h-[70vh]",
          "bg-ds-raised border border-ds-border shadow-ds-2",
          "flex flex-col motion-rise",
        ].join(" ")}
      >
        {/* Grab handle — mobile affordance only */}
        <div className="md:hidden pt-2.5 pb-1 grid place-items-center shrink-0" aria-hidden="true">
          <div className="h-1 w-9 rounded-full bg-ds-border-strong" />
        </div>

        <header className="flex items-start gap-3 px-4 pt-3 pb-3 border-b border-ds-border shrink-0">
          {history.length > 0 && !chatting && (
            <button
              onClick={back}
              aria-label="Back"
              className="motion-press shrink-0 -ml-1 mt-0.5 w-9 h-9 grid place-items-center rounded-ds-sm text-ds-muted hover:text-ds-fg hover:bg-ds-hover"
            >
              <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <Compass size={14} strokeWidth={2} aria-hidden="true" className="text-ds-accent shrink-0" />
              <span className="text-ds-xs font-semibold uppercase tracking-widest text-ds-muted">
                BankerAI Guide
              </span>
            </div>
            <h2 id="guide-title" className="mt-1 text-ds-base font-semibold text-ds-fg leading-snug">
              {chatting ? "Ask a question" : title}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close guide"
            className="motion-press shrink-0 -mr-1 w-9 h-9 grid place-items-center rounded-ds-sm text-ds-muted hover:text-ds-fg hover:bg-ds-hover"
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {chatting ? (
            <GuideChat onBack={() => setChatting(false)} />
          ) : (
            <>
              {lines.map((line, i) => (
                <p key={i} className={`text-ds-sm text-ds-fg leading-relaxed ${i ? "mt-2.5" : ""}`}>
                  {line}
                </p>
              ))}

              <div className="mt-4 grid gap-2">
                {actions.map((a) => (
                  <button
                    key={a.label}
                    onClick={() => go(a)}
                    className={[
                      "motion-press w-full min-h-[44px] px-4 rounded-ds-md text-ds-sm font-medium",
                      "text-left transition-colors",
                      a.primary
                        ? "bg-ds-accent text-ds-accent-fg hover:brightness-[1.08]"
                        : "bg-transparent text-ds-fg border border-ds-border-strong hover:bg-ds-hover hover:border-ds-accent",
                    ].join(" ")}
                  >
                    {a.label}
                  </button>
                ))}
              </div>

              {!chatting && (
                <button
                  onClick={() => go({ label: "", chat: true })}
                  className="mt-3 w-full min-h-[44px] text-ds-sm text-ds-muted hover:text-ds-fg underline underline-offset-4"
                >
                  Ask something else
                </button>
              )}
            </>
          )}
        </div>

        <footer className="px-4 py-3 border-t border-ds-border shrink-0 flex items-center justify-between gap-3">
          <span className="text-ds-xs text-ds-muted">
            Informational only · not a bookmaker
          </span>
          <button
            onClick={skip}
            className="motion-press min-h-[44px] px-3 -mr-2 text-ds-xs font-medium text-ds-muted hover:text-ds-fg"
          >
            {inTour ? "Skip tour" : "Not now"}
          </button>
        </footer>
      </div>
    </>
  );
}
