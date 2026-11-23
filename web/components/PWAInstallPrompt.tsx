"use client";

import { Smartphone, X } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * PWA install prompt — surfaces a small banner when Chrome/Edge fires the
 * `beforeinstallprompt` event so testers can add BankerAI to their home
 * screen. Nigerian users especially love this — saves data vs App Store
 * downloads and gives a native-feeling launcher icon.
 *
 * iOS Safari never fires `beforeinstallprompt`, so we show a lightweight
 * hint banner instructing "Share → Add to Home Screen" on Apple devices.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "bankerai_pwa_prompt_dismissed_until";

export function PWAInstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [iosHint, setIosHint] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Dismissed recently? Skip. Storage can throw (private mode, blocked
    // site data); then the prompt just shows, and dismissing still closes it.
    let until = 0;
    try { until = Number(localStorage.getItem(DISMISS_KEY) || 0); } catch { /* show */ }
    if (Date.now() < until) return;

    // Already installed as PWA? Skip.
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      // @ts-expect-error — Safari-only property
      window.navigator.standalone === true;
    if (isStandalone) { setInstalled(true); return; }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    // Detect iOS Safari (no beforeinstallprompt support) after ~5 seconds
    // browsing so we don't nag first-load.
    const ua = navigator.userAgent;
    const isIOS = /iPhone|iPad|iPod/.test(ua) && !/CriOS|FxiOS/.test(ua);
    if (isIOS) {
      const t = setTimeout(() => setIosHint(true), 8000);
      return () => {
        clearTimeout(t);
        window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      };
    }
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  async function install() {
    if (!deferred) return;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch { /* ignore */ }
    setVisible(false);
    setDeferred(null);
  }

  function dismiss() {
    // Close first: if remembering the choice fails, the banner must still go.
    setVisible(false);
    setIosHint(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + 7 * 24 * 3600 * 1000));
    } catch { /* closes for this visit; may show again next time */ }
  }

  if (installed) return null;
  if (!visible && !iosHint) return null;

  return (
    <div
      role="dialog"
      aria-label="Install BankerAI"
      // z-[35]: above the Guide and WhatsApp corner buttons (z-30), which
      // otherwise sat on top of this prompt's text, and below the tab bar.
      className="fixed z-[35] left-4 right-4 bottom-[80px] md:left-auto md:right-4 md:bottom-6 md:max-w-sm bg-surface-raised border border-outline-strong rounded-2xl shadow-card-hover p-4 animate-slide-up"
    >
      <div className="flex items-start gap-3">
        <div className="w-11 h-11 rounded-xl bg-gradient-brand grid place-items-center text-white font-display font-bold text-lg shadow-glow-brand shrink-0">
          B
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-ink-primary">Install BankerAI</div>
          <div className="text-ink-secondary text-body-sm mt-1 leading-snug">
            {visible
              ? "Add it to your home screen — no App Store, saves data, opens like a real app."
              : "Tap the Share button below, then Add to Home Screen — one tap on your home screen after."}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            {visible ? (
              <button
                type="button"
                onClick={install}
                className="inline-flex min-h-11 items-center gap-2 bg-gradient-brand text-white font-semibold px-4 py-2 rounded-lg shadow-glow-brand hover:brightness-110 transition-all text-body-sm"
              >
                <Smartphone size={16} strokeWidth={2} aria-hidden="true" /> Install
              </button>
            ) : null}
            {/* A real 44px target: as bare underlined text it was ~20px tall,
                and a tap on an iPhone missed it (owner, 23 Nov 2026). */}
            <button
              type="button"
              onClick={dismiss}
              className="-ml-3 inline-flex min-h-11 items-center rounded-lg px-3 text-ink-tertiary hover:text-ink-primary active:bg-ds-hover text-body-sm underline underline-offset-4"
            >
              Not now
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-tertiary hover:text-ink-primary active:bg-ds-hover"
        >
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
