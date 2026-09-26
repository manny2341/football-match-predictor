/**
 * Player props (goalscorer probabilities) + injuries lookup.
 *
 * EPL-only, from the free FPL API. Injuries are read live from our own
 * /injuries endpoint and fall back to the bundled snapshot, because a file
 * that changes only on deploy cannot track availability that changes weekly.
 */

const API_BASE =
  (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app")
    .trim()
    .replace(/\/+$/, "");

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
export interface InjuriesFile {
  teams: Record<string, InjuryEntry[]>;
  updated?: string;
  source?: string;
  stale?: boolean;
  fallback?: boolean;
}

let scorersCache: Promise<ScorersFile | null> | null = null;
let injuriesCache: Promise<InjuriesFile> | null = null;

async function loadScorers(): Promise<ScorersFile | null> {
  if (!scorersCache) {
    scorersCache = fetch("/data/fpl-scorers.json", { cache: "force-cache" })
      .then((r) => r.ok ? r.json() as Promise<ScorersFile> : null)
      .catch(() => null);
  }
  return scorersCache;
}

async function loadInjuries(force = false): Promise<InjuriesFile> {
  if (force) injuriesCache = null;
  if (!injuriesCache) {
    // Live first, bundled file second.
    //
    // /data/fpl-injuries.json ships with the deploy, so it can only be as
    // current as the last one. It was generated on 2026-07-29 and still had 24
    // players listed as injured or suspended six weeks later who had already
    // returned — Timber, White, Abraham, Kamara, Fofana. Availability changes
    // several times a week; a file that changes on deploy cannot track it.
    //
    // The static copy stays as the fallback: stale availability is worse than
    // fresh, but far better than a blank panel implying a full squad.
    injuriesCache = (async () => {
      try {
        const r = await fetch(`${API_BASE}/injuries`, { cache: "no-store" });
        if (r.ok) return (await r.json()) as InjuriesFile;
      } catch { /* fall through to the bundled snapshot */ }
      try {
        const r = await fetch("/data/fpl-injuries.json", { cache: "force-cache" });
        if (r.ok) {
          const snapshot = (await r.json()) as InjuriesFile;
          return { ...snapshot, stale: true, fallback: true };
        }
      } catch {
        // Throw below so the page can distinguish a failed feed from a real
        // empty result and offer a retry.
      }
      throw new Error("Player availability is unavailable");
    })();
  }
  const pending = injuriesCache!;
  try {
    return await pending;
  } catch (error) {
    // A failed first request must not poison the module cache forever. Retry
    // should perform real network work rather than replaying the same rejection.
    if (injuriesCache === pending) injuriesCache = null;
    throw error;
  }
}

/** Full availability envelope for the browse page, with freshness metadata. */
export async function injuryFeed(force = false): Promise<InjuriesFile> {
  return loadInjuries(force);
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
  const empty: InjuryEntry[] = [];
  try {
    const f = await loadInjuries();
    return {
      home: f.teams?.[home] || empty,
      away: f.teams?.[away] || empty,
    };
  } catch {
    return { home: empty, away: empty };
  }
}

/** All injuries across the league (for the browse page). */
export async function allInjuries(): Promise<Record<string, InjuryEntry[]>> {
  try {
    return (await loadInjuries()).teams || {};
  } catch {
    return {};
  }
}

export type { InjuryEntry, Player };


/** ISO timestamp of the last FPL sync, or null if unavailable.
 *  The file used to store a player count in this field; it now holds a real
 *  UTC time, so consumers can show honest freshness instead of guessing. */
export async function injuriesUpdatedAt(): Promise<string | null> {
  try {
    const f = await loadInjuries();
    return typeof f.updated === "string" ? f.updated : null;
  } catch {
    return null;
  }
}
