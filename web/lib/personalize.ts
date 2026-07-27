/**
 * Client-side personalization — takes the full pool of picks the API/static
 * fallback returns and reranks/filters for the specific user.
 *
 * Same logic mirrored server-side later; keeping it in the client for the
 * prototype means testers get personalization even before we ship the backend.
 */
import type { Pick } from "@/lib/api";
import { RISK_BANDS, type UserPreferences, type Market } from "@/lib/preferences";

// Map the market name emitted by the engine → the preference enum
function normaliseMarket(m: string | undefined): Market | null {
  if (!m) return "1x2";
  const s = m.toLowerCase();
  if (s.includes("1x2") || s === "double chance") return "1x2";
  if (s.includes("btts")) return "btts";
  if (s.includes("over/under") || s.includes("over") || s.includes("under")) return "over_under";
  if (s.includes("correct score")) return "correct_score";
  if (s.includes("clean sheet")) return "1x2";  // treat as 1X2-adjacent
  return null;
}

export interface PersonalizedPick extends Pick {
  personal_score: number;
  personal_reasons: string[];      // why this pick made the user's list
}

/**
 * Rank picks for a specific user.
 *
 * 1. Filter by risk band (confidence range).
 * 2. Filter by favourite leagues (empty list = allow all).
 * 3. Score = confidence × favourite-team boost.
 * 4. Return top N by score.
 */
export function personalizePicks(
  picks: Pick[], prefs: UserPreferences, limit = 10,
): PersonalizedPick[] {
  const band = RISK_BANDS[prefs.risk_tolerance];

  const passesLeagues = (p: Pick) =>
    prefs.favourite_leagues.length === 0 || prefs.favourite_leagues.includes(p.league);
  const passesMarkets = (p: Pick) => {
    if (prefs.preferred_markets.length === 0) return true;
    const marketKey = normaliseMarket(p.market);
    return !marketKey || prefs.preferred_markets.includes(marketKey);
  };
  const passesBand = (p: Pick) =>
    p.pick_prob >= band.min && p.pick_prob <= band.max;

  // Tiered fallback: never return empty when the pool has picks. Off-season
  // leagues + narrow risk bands used to blank the page; broaden silently so
  // the user always sees best-available picks.
  let filtered = picks.filter((p) => passesBand(p) && passesLeagues(p) && passesMarkets(p));
  if (filtered.length === 0) {
    filtered = picks.filter((p) => passesLeagues(p) && passesMarkets(p));
  }
  if (filtered.length === 0) {
    filtered = picks.filter(passesMarkets);
  }
  if (filtered.length === 0) {
    filtered = [...picks];
  }

  const scored = filtered.map<PersonalizedPick>((p) => {
    let score = p.confidence;
    const reasons: string[] = [];

    const teams = new Set([p.home, p.away]);
    const favInMatch = prefs.favourite_teams.filter((t) => teams.has(t));
    if (favInMatch.length > 0) {
      score *= 1.20;
      reasons.push(`Features your team ${favInMatch.join(" & ")}`);
    }
    if (prefs.favourite_teams.includes(p.pick_team)) {
      score *= 1.10;
      reasons.push(`Model backs ${p.pick_team} — your favourite`);
    }
    if (prefs.favourite_leagues.includes(p.league)) {
      score *= 1.05;
      reasons.push(`From your league (${p.flag} ${p.league_name})`);
    }
    // If none of the above, note which risk band this matches
    if (reasons.length === 0) {
      reasons.push(`Matches your ${band.label} risk profile (${Math.round(p.pick_prob * 100)}% confidence)`);
    }

    return { ...p, personal_score: score, personal_reasons: reasons };
  });

  scored.sort((a, b) => b.personal_score - a.personal_score);

  // Diversity: avoid returning 5 straight favourite-team picks — cap at 40% of results.
  const kept: PersonalizedPick[] = [];
  const favTeamCount: Record<string, number> = {};
  const capPerFavTeam = Math.max(2, Math.ceil(limit * 0.4));
  for (const p of scored) {
    const favInMatch = prefs.favourite_teams.filter((t) =>
      p.home === t || p.away === t
    );
    let skip = false;
    for (const t of favInMatch) {
      if ((favTeamCount[t] || 0) >= capPerFavTeam) {
        skip = true; break;
      }
    }
    if (skip) continue;
    kept.push(p);
    for (const t of favInMatch) favTeamCount[t] = (favTeamCount[t] || 0) + 1;
    if (kept.length >= limit) break;
  }

  // If we filtered too aggressively (e.g. small league filter with few picks),
  // pad with the highest-scored remainder so the user always sees `limit` items.
  if (kept.length < limit) {
    for (const p of scored) {
      if (!kept.includes(p)) kept.push(p);
      if (kept.length >= limit) break;
    }
  }

  return kept;
}
