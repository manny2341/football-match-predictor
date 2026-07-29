/**
 * Player props (goalscorer probabilities) + injuries lookup.
 *
 * Currently EPL-only via free FPL API snapshots. Mirrors the client-side
 * fallback pattern — everything from bundled JSON, so it works on Vercel
 * with no backend.
 */

interface Player {
  name: string;
  position: string;
  goals: number;
  minutes: number;
  goals_per_90: number;
  penalty_taker: boolean;
  expected_minutes: number;
  status: string;
}

interface InjuryEntry {
  name: string;
  position: string;
  status: string;
  status_label: string;
  severity: number;                // 0 available, 1 doubtful, 2 out
  news: string;
  chance_of_playing: number | null;
  goals: number;
  minutes: number;
}

interface ScorersFile { teams: Record<string, Player[]>; }
interface InjuriesFile { teams: Record<string, InjuryEntry[]>; updated?: string; source?: string; }

let scorersCache: Promise<ScorersFile | null> | null = null;
let injuriesCache: Promise<InjuriesFile | null> | null = null;

async function loadScorers(): Promise<ScorersFile | null> {
  if (!scorersCache) {
    scorersCache = fetch("/data/fpl-scorers.json", { cache: "force-cache" })
      .then((r) => r.ok ? r.json() as Promise<ScorersFile> : null)
      .catch(() => null);
  }
  return scorersCache;
}

async function loadInjuries(): Promise<InjuriesFile | null> {
  if (!injuriesCache) {
    injuriesCache = fetch("/data/fpl-injuries.json", { cache: "force-cache" })
      .then((r) => r.ok ? r.json() as Promise<InjuriesFile> : null)
      .catch(() => null);
  }
  return injuriesCache;
}

/** Return anytime-scorer probabilities for both teams in an EPL match. */
export async function goalscorerProbs(
  home: string, away: string, homeExpectedGoals = 1.5, awayExpectedGoals = 1.1,
): Promise<{ home: {name: string; prob: number; per90: number}[]; away: typeof _empty }> {
  const _empty: {name: string; prob: number; per90: number}[] = [];
  const f = await loadScorers();
  if (!f) return { home: _empty, away: _empty };

  // For each team, compute per-player probability = 1 − e^−λ where
  // λ = per_90 × (expected_minutes/90) × team_xg_ratio_to_league_avg (~1.3).
  const LEAGUE_AVG_XG = 1.3;
  function build(teamName: string, teamXg: number): typeof _empty {
    const roster = f?.teams?.[teamName];
    if (!roster) return _empty;
    const teamFactor = Math.max(0.5, Math.min(2.0, teamXg / LEAGUE_AVG_XG));
    return roster
      .filter((p) => p.status === "a" || p.status === "n")     // exclude injured
      .map((p) => {
        const mins = p.expected_minutes || 70;
        const lam = p.goals_per_90 * (mins / 90) * teamFactor;
        return {
          name: p.name,
          prob: 1 - Math.exp(-lam),
          per90: p.goals_per_90,
        };
      })
      .sort((a, b) => b.prob - a.prob)
      .slice(0, 5);
  }
  return {
    home: build(home, homeExpectedGoals),
    away: build(away, awayExpectedGoals),
  };
}

/** Return injury/suspension list for both teams. */
export async function teamInjuries(
  home: string, away: string,
): Promise<{ home: InjuryEntry[]; away: InjuryEntry[] }> {
  const f = await loadInjuries();
  const empty: InjuryEntry[] = [];
  if (!f) return { home: empty, away: empty };
  return {
    home: f.teams?.[home] || empty,
    away: f.teams?.[away] || empty,
  };
}

/** All injuries across the league (for the browse page). */
export async function allInjuries(): Promise<Record<string, InjuryEntry[]>> {
  const f = await loadInjuries();
  return f?.teams || {};
}

export type { InjuryEntry, Player };


/** ISO timestamp of the last FPL sync, or null if unavailable.
 *  The file used to store a player count in this field; it now holds a real
 *  UTC time, so consumers can show honest freshness instead of guessing. */
export async function injuriesUpdatedAt(): Promise<string | null> {
  const f = await loadInjuries();
  return typeof f?.updated === "string" ? f.updated : null;
}
