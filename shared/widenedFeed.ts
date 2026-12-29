/** How far GET /picks had to look past a reader's saved favourites to find
 *  them anything. null when their own choices were enough. */
export type WidenedFeed = "leagues" | "all" | null;

/** Says why the feed holds picks the reader did not ask for. Showing them
 *  without a word would look as if their settings had been lost. */
export function widenedFeedNote(widened: WidenedFeed | undefined): string | null {
  if (widened === "leagues") {
    return "None of your favourite leagues has a pick right now, so these are from other leagues.";
  }
  if (widened === "all") {
    return "Nothing matches your saved leagues and markets right now, so these are from all of them.";
  }
  return null;
}

/** The preferences a slip builder should apply to a pool the server widened.
 *  The builders filter by favourites a second time, so without this they threw
 *  away every pick they had just been given and said no slip could be built. */
export function builderPreferences<P extends { favourite_leagues: unknown[]; preferred_markets: unknown[] }>(
  prefs: P, widened: WidenedFeed | undefined,
): P {
  if (!widened) return prefs;
  return widened === "all"
    ? { ...prefs, favourite_leagues: [], preferred_markets: [] }
    : { ...prefs, favourite_leagues: [] };
}
