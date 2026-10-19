"use client";

import { Bell, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { track } from "@vercel/analytics";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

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
          preferences.weekly_recap_enabled || preferences.match_ready_enabled
            ? "hidden"
            : "visible",
        );
      })
      // A failed preference check must not produce an inaccurate opt-in
      // prompt for somebody whose choices are merely unavailable.
      .catch(() => { if (!cancelled) setState("hidden"); });
    return () => { cancelled = true; };
  }, [identity, sessionLoading]);

  const dismiss = () => {
    snoozePrompt();
    setState("hidden");
    track("notification_prompt_deferred", { surface: "ai_picks" });
  };

  const openChoices = () => {
    track("notification_prompt_opened", {
      surface: "ai_picks",
      signed_in: Boolean(identity),
    });
  };

  if (state !== "visible") return null;

  const href = identity ? "/notifications" : "/login?next=/notifications";

  return (
    <section
      aria-labelledby="notification-opt-in-title"
      className="motion-rise rounded-2xl border border-ds-accent/35 bg-ds-accent/10 p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-ds-accent/35 bg-ds-raised text-ds-accent">
          <Bell size={20} strokeWidth={2} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="notification-opt-in-title" className="font-display text-ds-lg font-bold text-ds-fg">
            Don&apos;t miss the next relevant match
          </h2>
          <p className="mt-1 text-ds-sm leading-relaxed text-ds-muted">
            Choose optional email reminders for a favourite upcoming fixture or a weekly recap
            of settled wins and losses. BankerAI sends at most one return email in seven days.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <Link
            href={href}
            onClick={openChoices}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-110"
          >
            {identity ? "Choose notifications" : "Sign in and choose"}
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
          <Button type="button" variant="ghost" size="sm" onClick={dismiss}>
            Maybe later
          </Button>
        </div>
      </div>
    </section>
  );
}
