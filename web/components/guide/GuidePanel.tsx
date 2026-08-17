"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter, usePathname } from "next/navigation";
import { X, ArrowLeft, Compass } from "lucide-react";
import { track } from "@vercel/analytics";
import {
  GUIDE_NODES,
  GUIDE_ROUTES,
  GUIDE_EXTERNAL,
  contextFor,
  type GuideAction,
} from "@/lib/guide/content";
import { markGuideSeen, dismissGuide } from "@/lib/guide/state";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { GuideChat } from "./GuideChat";

/**
 * The Guide surface: a drawer on desktop, a bottom sheet on mobile.
 *
 * Rendered through a portal to <body>, and it has to be. The launcher now
 * lives in the header, and that header is `backdrop-blur-xl` — a backdrop
 * filter makes an element the containing block for `position: fixed`
 * descendants, so the sheet was laying itself out against the 64px-tall nav
 * instead of the viewport and landing at top: -389px, entirely off-screen.
 * Nothing about the CSS looked wrong; the parent was the problem.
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
    if (a.external) {
      // New tab, and noopener — the Guide should not lose someone's place on
      // the site to send them to WhatsApp.
      track("guide_navigation_clicked", { to: a.external, from: nodeId || "context" });
      window.open(GUIDE_EXTERNAL[a.external], "_blank", "noopener,noreferrer");
      return;
    }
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
  // "01 / 05" — a tour with no visible end is one people abandon.
  const tourStep = inTour ? Number(node!.id.split("-")[1]) : 0;
  const TOUR_TOTAL = 5;
  const title = node ? "BankerAI Guide" : ctx.title;
  const lines = node ? node.body : [ctx.body];
  const actions = node ? node.actions : ctx.actions;

  // Portals need a DOM target, so wait for mount.
  if (typeof document === "undefined") return null;

  return createPortal(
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
        style={{
          // The bottom nav is 72px + the device inset (.pb-tabbar in
          // globals.css). The sheet sits ABOVE it rather than over it, so the
          // tab bar stays reachable while the Guide is open.
          // The fallback is not optional. env() with no fallback makes the
          // whole calc() invalid where the variable is unsupported, `bottom`
          // resolves to auto, and the sheet renders off-screen — measured at
          // -389px in a browser without safe-area support.
          bottom: "calc(72px + env(safe-area-inset-bottom, 0px))",
        }}
        className={[
          "fixed z-50 outline-none",
          // Mobile: a short sheet. 85svh was most of the screen for three
          // sentences and two buttons; 45svh keeps the page visible behind it,
          // which is the difference between a panel and a takeover. It grows
          // only if the content genuinely needs it.
          "left-0 right-0 rounded-t-2xl",
          chatting ? "max-h-[70svh]" : "max-h-[45svh]",
          // Desktop: right-hand drawer, no tab bar to clear.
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
            {inTour && (
              <p className="mt-1 text-ds-xs tabular-nums text-ds-muted">
                {String(tourStep).padStart(2, "0")} / {String(TOUR_TOTAL).padStart(2, "0")}
              </p>
            )}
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
    </>,
    document.body,
  );
}
