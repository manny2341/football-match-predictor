import type { StandingRow } from "./api";

/** Where the two sides of a match stand in their league table. */
export interface TableComparison {
  home: StandingRow | null;
  away: StandingRow | null;
  /** The gap in one sentence, or which team the table does not hold. */
  summary: string;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function compareInTable(table: StandingRow[], home: string, away: string): TableComparison {
  // Table and fixtures share the football-data club names, so this is an exact
  // match. A name that is absent (a promoted club before its first game) is
  // said to be absent rather than matched to something similar.
  const h = table.find((row) => row.team === home) ?? null;
  const a = table.find((row) => row.team === away) ?? null;
  if (!h || !a) {
    const missing = [!h && home, !a && away].filter(Boolean).join(" and ");
    return { home: h, away: a, summary: `${missing} are not in this table yet.` };
  }
  const [upper, lower] = h.position < a.position ? [h, a] : [a, h];
  const places = count(lower.position - upper.position, "place");
  const points = upper.points - lower.points;
  return {
    home: h,
    away: a,
    summary: points === 0
      ? `${upper.team} are ${places} above ${lower.team}, level on points.`
      : `${upper.team} are ${places} and ${count(points, "point")} above ${lower.team}.`,
  };
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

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
