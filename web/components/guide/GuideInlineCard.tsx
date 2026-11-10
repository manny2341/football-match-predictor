"use client";

import { track } from "@vercel/analytics";
import { Bell, Bookmark, Check, ChevronRight, Compass, SlidersHorizontal, Target, Ticket, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { dismissGuide, isDismissed, markGuideSeen } from "@/lib/guide/state";
import {
  completedOnboardingSteps,
  markOnboardingStep,
  onOnboardingProgressChange,
  type OnboardingStep,
} from "@/lib/onboarding";
import { hasPreferences } from "@/lib/preferences";
import { readSlip } from "@/lib/predictorSlip";
import { openGuide } from "./GuideLauncher";

const STEPS: Array<{
  id: OnboardingStep;
  label: string;
  detail: string;
  href: string;
  icon: typeof Target;
}> = [
  { id: "preferences", label: "Choose your football preferences", detail: "Save leagues, teams and markets", href: "/settings", icon: SlidersHorizontal },
  { id: "predictor", label: "Check your first match", detail: "Choose a fixture in Match Predictor", href: "/predict", icon: Target },
  { id: "saved_pick", label: "Save a prediction", detail: "Keep one pick for later", href: "/picks", icon: Bookmark },
  { id: "accumulator", label: "Start your own slip", detail: "Add a selection from Picks or Predictor", href: "/accumulator", icon: Ticket },
  { id: "notifications", label: "Turn on an email alert", detail: "Choose only the reminders you want", href: "/notifications", icon: Bell },
];

/** Persistent, dismissible first-use checklist in the landing-page flow. */
export function GuideInlineCard() {
  const [show, setShow] = useState(false);
  const [completed, setCompleted] = useState<Set<OnboardingStep>>(new Set());

  useEffect(() => {
    // Do not ask established visitors to repeat device choices that already exist.
    if (hasPreferences()) markOnboardingStep("preferences");
    if (readSlip().length > 0) markOnboardingStep("accumulator");

    const refresh = () => {
      const next = completedOnboardingSteps();
      setCompleted(next);
      setShow(!isDismissed() && next.size < STEPS.length);
    };
    refresh();
    return onOnboardingProgressChange(refresh);
  }, []);

  if (!show) return null;

  const dismiss = () => {
    dismissGuide();
    track("onboarding_checklist_dismissed", { completed: completed.size });
    setShow(false);
  };

  return (
    <section
      aria-labelledby="guide-inline-title"
      className="motion-rise rounded-2xl border border-ds-border bg-ds-raised px-4 py-5 shadow-ds-card sm:px-5"
    >
      <div className="flex items-start gap-3 sm:gap-4">
        <span aria-hidden="true" className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-ds-md border border-ds-accent/30 bg-ds-accent/10">
          <Compass size={16} strokeWidth={2} className="text-ds-accent" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-ds-xs font-semibold uppercase tracking-widest text-ds-muted">Start with BankerAI</p>
              <h2 id="guide-inline-title" className="mt-1 font-display text-ds-lg font-bold text-ds-fg">Your quick setup</h2>
            </div>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Hide setup checklist for two weeks"
              className="motion-press -mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-ds-sm text-ds-muted hover:bg-ds-hover hover:text-ds-fg"
            >
              <X size={17} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <p className="mt-2 text-ds-sm leading-relaxed text-ds-muted">
            Complete these actions to make the predictions and reminders fit how you follow football.
          </p>

          <div className="mt-4 flex items-center gap-3">
            <div
              role="progressbar"
              aria-label="BankerAI setup progress"
              aria-valuemin={0}
              aria-valuemax={STEPS.length}
              aria-valuenow={completed.size}
              className="h-2 flex-1 overflow-hidden rounded-ds-full bg-ds-inset"
            >
              <div className="h-full rounded-ds-full bg-ds-accent transition-[width] duration-300" style={{ width: `${(completed.size / STEPS.length) * 100}%` }} />
            </div>
            <span className="shrink-0 text-ds-xs font-semibold tabular-nums text-ds-muted">{completed.size} of {STEPS.length}</span>
          </div>

          <ol className="mt-4 grid gap-2 sm:grid-cols-2" aria-label="Setup actions">
            {STEPS.map((step) => {
              const done = completed.has(step.id);
              const Icon = step.icon;
              return (
                <li key={step.id}>
                  <Link
                    href={step.href}
                    onClick={() => track("onboarding_checklist_step_opened", { step: step.id, completed: done })}
                    className="group flex min-h-[64px] items-center gap-3 rounded-ds-md border border-ds-border bg-ds-inset px-3 py-2.5 transition-colors hover:border-ds-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
                  >
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-ds-sm border ${done ? "border-ds-accent bg-ds-accent text-ds-accent-fg" : "border-ds-border-strong bg-ds-raised text-ds-muted"}`}>
                      {done ? <Check size={17} strokeWidth={3} aria-hidden="true" /> : <Icon size={17} strokeWidth={2} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-ds-sm font-semibold ${done ? "text-ds-muted line-through" : "text-ds-fg"}`}>{step.label}</span>
                      <span className="mt-0.5 block text-ds-xs leading-snug text-ds-subtle">{done ? "Completed" : step.detail}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ds-subtle transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              );
            })}
          </ol>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ds-border pt-4">
            <button
              type="button"
              onClick={() => {
                markGuideSeen();
                track("guide_onboarding_started", { from: "checklist" });
                openGuide();
              }}
              className="motion-press inline-flex min-h-[44px] items-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg transition-[filter] duration-ds hover:brightness-[1.08] active:brightness-95"
            >
              Take the product tour <span aria-hidden="true">→</span>
            </button>
            <button type="button" onClick={dismiss} className="motion-press inline-flex min-h-[44px] items-center px-3 text-ds-sm font-medium text-ds-muted hover:text-ds-fg">
              Remind me later
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
