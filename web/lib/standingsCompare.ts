export interface StandingsLink { league: string; home?: string; away?: string }

/** League tables page, opened on this league with both teams marked. */
export function standingsHref({ league, home, away }: StandingsLink): string {
  const search = new URLSearchParams({ league });
  if (home && away) { search.set("home", home); search.set("away", away); }
  return `/standings?${search}`;
}

export function standingsFromSearch(search: URLSearchParams): StandingsLink | null {
  const league = search.get("league")?.trim().toUpperCase() ?? "";
  if (!/^[A-Z0-9_]{1,32}$/.test(league)) return null;
  const home = search.get("home")?.trim().slice(0, 120);
  const away = search.get("away")?.trim().slice(0, 120);
  return home && away ? { league, home, away } : { league };
}
