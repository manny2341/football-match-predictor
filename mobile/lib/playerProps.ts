/**
 * Player props for mobile — bundled from mobile/data JSON files.
 */
import injuriesFile from "@/data/fpl-injuries.json";
import scorersFile from "@/data/fpl-scorers.json";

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
  severity: number;
  news: string;
  chance_of_playing: number | null;
  goals: number;
  minutes: number;
}

const scorers = (scorersFile as any)?.teams || {};
const injuries = (injuriesFile as any)?.teams || {};

export function goalscorerProbs(
  home: string, away: string, homeXg = 1.5, awayXg = 1.1,
): { home: {name: string; prob: number; per90: number}[]; away: {name: string; prob: number; per90: number}[] } {
  const LEAGUE_AVG_XG = 1.3;
  function build(team: string, xg: number) {
    const roster: Player[] = scorers[team] || [];
    const teamFactor = Math.max(0.5, Math.min(2.0, xg / LEAGUE_AVG_XG));
    return roster
      .filter((p) => p.status === "a" || p.status === "n")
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
  return { home: build(home, homeXg), away: build(away, awayXg) };
}

export function teamInjuries(home: string, away: string): { home: InjuryEntry[]; away: InjuryEntry[] } {
  return {
    home: (injuries[home] as InjuryEntry[]) || [],
    away: (injuries[away] as InjuryEntry[]) || [],
  };
}

export function allInjuries(): Record<string, InjuryEntry[]> {
  return injuries;
}

export type { InjuryEntry, Player };
