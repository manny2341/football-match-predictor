/**
 * URL slugs for fixture pages.
 *
 * The target query is "arsenal vs chelsea prediction", so the URL is
 * /predictions/arsenal-vs-chelsea — no date, no league code. A dated URL
 * would split authority across every meeting. One URL per ordered pairing
 * avoids duplicate preview pages when teams meet again.
 *
 * Ordered, not unordered: Arsenal at home to Chelsea is a different fixture
 * from Chelsea at home to Arsenal, and both are separately searched.
 */

/** Lower-case, ASCII, hyphenated. Accents are folded rather than dropped so
 *  "Bodø/Glimt" and "Atlético" survive as readable slugs. */
export function slugifyTeam(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")   // strip combining accents
    .replace(/['’.]/g, "")             // O'Brien -> obrien, St. -> st
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function fixtureSlug(home: string, away: string): string {
  return `${slugifyTeam(home)}-vs-${slugifyTeam(away)}`;
}

/**
 * Split a slug back into its two halves.
 *
 * Team names contain "vs" only as a whole word after slugification, but a
 * club could in principle slugify to something containing "-vs-"; splitting
 * on the LAST occurrence would break "a-vs-b-vs-c" differently from the
 * first. We split on the first, which matches how fixtureSlug builds it.
 */
export function parseFixtureSlug(slug: string): { home: string; away: string } | null {
  const i = slug.indexOf("-vs-");
  if (i <= 0) return null;
  const home = slug.slice(0, i);
  const away = slug.slice(i + 4);
  if (!home || !away) return null;
  return { home, away };
}

/** Does this fixture match the slug? Compared on slugs, so the caller does not
 *  need the feed's exact punctuation. */
export function fixtureMatchesSlug(
  slug: string, home: string, away: string,
): boolean {
  return fixtureSlug(home, away) === slug;
}

/**
 * The public URL slug for a fixture: built from the names people search for.
 *
 * The API sends `home_display` / `away_display` ("Manchester City") beside
 * the feed names ("Man City") that every model and grade is keyed on. Pages
 * are addressed by the searched name; the feed-name slug they used before
 * 9 Nov 2026 redirects permanently (see legacyFixtureSlug).
 */
export function fixturePageSlug(f: {
  home: string; away: string; home_display?: string; away_display?: string;
}): string {
  return fixtureSlug(f.home_display || f.home, f.away_display || f.away);
}

/** The slug a fixture page had before display names: feed names. */
export function legacyFixtureSlug(f: { home: string; away: string }): string {
  return fixtureSlug(f.home, f.away);
}

/** One URL per competition hub: /predictions/league/premier-league. */
export function competitionSlug(name: string): string {
  return slugifyTeam(name);
}
