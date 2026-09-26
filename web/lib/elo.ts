/**
 * Elo lookup for the reasoning panel.
 *
 * Phase 0 finding: ratings are exported for only 12 of the 34 modelled
 * leagues (B1 D1 E0 E1 F1 I1 MLS N1 P1 SC0 SP1 T1). This returns null for the
 * other 22 rather than a default or an interpolation — a reasoning panel that
 * invents a rating is worse than one with three lines instead of four.
 */
export interface EloPair {
  home: number;
  away: number;
  diff: number;
}

const CACHE = new Map<string, Record<string, { elo: number }> | null>();
const EXPORTED_LEAGUES = new Set([
  "B1", "D1", "E0", "E1", "F1", "I1", "MLS", "N1", "P1", "SC0", "SP1", "T1",
]);

async function loadLeague(league: string) {
  // Missing files are known at build time. Avoid a noisy 404 every time a
  // reader selects one of the other covered leagues.
  if (!EXPORTED_LEAGUES.has(league)) return null;
  if (CACHE.has(league)) return CACHE.get(league)!;
  try {
    const r = await fetch(`/data/ratings-${league}.json`, { cache: "force-cache" });
    if (!r.ok) { CACHE.set(league, null); return null; }
    const j = await r.json();
    const teams = (j?.teams ?? null) as Record<string, { elo: number }> | null;
    CACHE.set(league, teams);
    return teams;
  } catch {
    CACHE.set(league, null);
    return null;
  }
}

/** null when the league has no exported ratings, or either team is absent. */
export async function eloFor(
  league: string, home: string, away: string,
): Promise<EloPair | null> {
  const teams = await loadLeague(league);
  if (!teams) return null;
  const h = teams[home]?.elo;
  const a = teams[away]?.elo;
  if (typeof h !== "number" || typeof a !== "number") return null;
  return { home: h, away: a, diff: h - a };
}
