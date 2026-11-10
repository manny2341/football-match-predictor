"use client";

/** Device-local progress for the first-use checklist. */
export type OnboardingStep =
  | "preferences"
  | "predictor"
  | "saved_pick"
  | "accumulator"
  | "notifications";

const STORAGE_KEY = "bankerai_onboarding_steps_v1";
const CHANGE_EVENT = "bankerai:onboarding-progress";

export const ONBOARDING_STEP_ORDER: readonly OnboardingStep[] = [
  "preferences",
  "predictor",
  "saved_pick",
  "accumulator",
  "notifications",
];

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function completedOnboardingSteps(): Set<OnboardingStep> {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    const parsed: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return new Set();
    const allowed = new Set<string>(ONBOARDING_STEP_ORDER);
    return new Set(parsed.filter(
      (value): value is OnboardingStep => typeof value === "string" && allowed.has(value),
    ));
  } catch {
    return new Set();
  }
}

export function markOnboardingStep(step: OnboardingStep): void {
  const target = storage();
  if (!target) return;
  const completed = completedOnboardingSteps();
  if (completed.has(step)) return;
  completed.add(step);
  try {
    target.setItem(STORAGE_KEY, JSON.stringify([...completed]));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Checklist progress must never turn blocked storage into an action failure.
  }
}

export function onOnboardingProgressChange(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}
