/** Device-local tracker storage is isolated by the verified Supabase user ID. */
export function trackerStorageKey(base: string, ownerId: string): string {
  const owner = ownerId.trim();
  if (!owner) throw new Error("tracker owner is required");
  return `${base}:${owner}`;
}

export interface TrackerDraft {
  selection: string;
  odds: string;
  stake: string;
  bookmaker: string;
}

/** A fresh owner-scoped draft; drafts never follow an account switch. */
export function createEmptyTrackerDraft(): TrackerDraft {
  return { selection: "", odds: "", stake: "", bookmaker: "" };
}

/** Prevents a slower load for a previous account from replacing the active account's state. */
export function createTrackerLoadGuard() {
  let generation = 0;
  return {
    begin(): number {
      generation += 1;
      return generation;
    },
    isCurrent(token: number): boolean {
      return token === generation;
    },
    invalidate(token: number): void {
      if (token === generation) generation += 1;
    },
  };
}
