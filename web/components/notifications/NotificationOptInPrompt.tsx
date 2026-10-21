"use client";

import { Bell, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import {
  FAVOURITE_PICK_NOTIFICATION_PROMPT,
  type FavouritePickNotificationDetail,
} from "@/lib/notificationPrompt";

const DISMISSED_UNTIL_KEY = "bankerai_notification_prompt_dismissed_until";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

type PromptState = "checking" | "hidden" | "visible";

function isSnoozed(): boolean {
  try {
    const until = Number(window.localStorage.getItem(DISMISSED_UNTIL_KEY) || 0);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function snoozePrompt(): void {
  try {
    window.localStorage.setItem(DISMISSED_UNTIL_KEY, String(Date.now() + SEVEN_DAYS_MS));
  } catch {
    // Storage can be unavailable in private browsing. The button must still
    // dismiss the current prompt even when the preference cannot persist.
  }
}

export function NotificationOptInPrompt({
  identity,
  sessionLoading,
}: {
  identity: string | null | undefined;
  sessionLoading: boolean;
}) {
  const [state, setState] = useState<PromptState>("checking");
  const [favourite, setFavourite] = useState<FavouritePickNotificationDetail | null>(null);
  const promptRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onFavourite = (event: Event) => {
      const detail = (event as CustomEvent<FavouritePickNotificationDetail>).detail;
      if (!detail || typeof detail.home !== "string" || typeof detail.away !== "string") return;
      previousFocusRef.current = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      setFavourite({ home: detail.home, away: detail.away });
      setState("checking");
    };
    window.addEventListener(FAVOURITE_PICK_NOTIFICATION_PROMPT, onFavourite);
    return () => window.removeEventListener(FAVOURITE_PICK_NOTIFICATION_PROMPT, onFavourite);
  }, []);

  useEffect(() => {
    if (sessionLoading) return;
    if (isSnoozed()) {
      setState("hidden");
      return;
    }
    if (!identity) {
      setState("visible");
      return;
    }

    let cancelled = false;
    api.notificationPreferences()
      .then((preferences) => {
        if (cancelled) return;
        setState(
          favourite
            ? preferences.match_ready_enabled ? "hidden" : "visible"
            : preferences.weekly_recap_enabled || preferences.match_ready_enabled
              ? "hidden"
              : "visible",
        );
      })
      // A failed preference check must not produce an inaccurate opt-in
      // prompt for somebody whose choices are merely unavailable.
      .catch(() => { if (!cancelled) setState("hidden"); });
    return () => { cancelled = true; };
  }, [favourite, identity, sessionLoading]);

  useEffect(() => {
    if (state !== "visible" || !favourite) return;
    const frame = window.requestAnimationFrame(() => promptRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [favourite, state]);

  const dismiss = () => {
    snoozePrompt();
    setState("hidden");
    setFavourite(null);
    track("notification_prompt_deferred", {
      surface: favourite ? "favourite_pick" : "ai_picks",
    });
    const previousFocus = previousFocusRef.current;
    previousFocusRef.current = null;
    window.requestAnimationFrame(() => previousFocus?.focus());
  };

  const openChoices = () => {
    track("notification_prompt_opened", {
      surface: favourite ? "favourite_pick" : "ai_picks",
      signed_in: Boolean(identity),
    });
  };

  if (state !== "visible") return null;

  const href = identity ? "/notifications" : "/login?next=/notifications";

  return (
    <section
      ref={promptRef}
      tabIndex={favourite ? -1 : undefined}
      aria-labelledby="notification-opt-in-title"
      aria-live={favourite ? "polite" : undefined}
      className={`motion-rise rounded-2xl border border-ds-accent/35 bg-ds-raised p-4 shadow-xl sm:p-5 ${
        favourite
          ? "fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+6rem)] z-50 mx-auto max-w-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent sm:bottom-6"
          : "bg-ds-accent/10 shadow-none"
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-ds-accent/35 bg-ds-raised text-ds-accent">
          <Bell size={20} strokeWidth={2} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="notification-opt-in-title" className="font-display text-ds-lg font-bold text-ds-fg">
            {favourite ? "Pick saved as a favourite" : "Don&apos;t miss the next relevant match"}
          </h2>
          <p className="mt-1 text-ds-sm leading-relaxed text-ds-muted">
            {favourite ? (
              <>
                You favourited {favourite.home} v {favourite.away}. Turn on favourite-match email
                reminders to hear when one accountable fixture from your saved leagues is ready.
              </>
            ) : (
              <>
                Choose optional email reminders for a favourite upcoming fixture or a weekly recap
                of settled wins and losses. BankerAI sends at most one return email in seven days.
              </>
            )}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <Link
            href={href}
            onClick={openChoices}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-110"
          >
            {identity
              ? favourite ? "Turn on email alerts" : "Choose email reminders"
              : favourite ? "Sign in to turn on alerts" : "Sign in and choose"}
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
          <Button type="button" variant="ghost" size="sm" onClick={dismiss}>
            {favourite ? "Not now" : "Maybe later"}
          </Button>
        </div>
      </div>
    </section>
  );
}
