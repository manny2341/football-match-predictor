/**
 * Client-side personalization for the Expo app: reranks the picks the API
 * returned for this user. Mirrors web/lib/personalize.ts line for line below
 * the imports, and tests/personalize.test.mjs fails if the two drift.
 *
 * The app's copy had fallen behind: it still treated the risk band as a hard
 * filter, so the default Balanced band (45-75%) hid every free pick on a day
 * when all three were 77-84%, and the Picks screen read "No picks match your
 * filters" to a reader who had never set a filter.
 *
 * Imports point at shared/ directly (not "@/lib/preferences", which pulls in
 * AsyncStorage) so the unit test can load this file under plain Node.
 */
import type { Pick } from "@/lib/api";
import type { UserPreferences } from "../../shared/preferences";
import { RISK_BANDS } from "../../shared/preferences";
import { preferenceMarket } from "../../shared/markets";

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
  { explainBand = true }: { explainBand?: boolean } = {},
): PersonalizedPick[] {
  const band = RISK_BANDS[prefs.risk_tolerance];

  const passesLeagues = (p: Pick) =>
    prefs.favourite_leagues.length === 0 || prefs.favourite_leagues.includes(p.league);
  const passesMarkets = (p: Pick) => {
    if (prefs.preferred_markets.length === 0) return true;
    const marketKey = preferenceMarket(p.market);
    return !marketKey || prefs.preferred_markets.includes(marketKey);
  };
  // Risk tolerance ORDERS picks; it no longer deletes them.
  //
  // It used to be a hard filter on pick_prob, and the default band is
  // balanced = 0.45..0.75. That upper bound removed every high-confidence
  // pick: on a real slate of 7 fixtures today, 5 were cut for being 77-85%
  // likely, leaving 2. The page advertises "highest-confidence picks" while
  // the default setting deleted exactly those, and a user who never opened
  // Settings had no idea a preference was doing it.
  //
  // A ceiling makes sense for someone hunting long-shots, not as a reason to
  // hide bankers from everyone else, so band fit becomes a ranking signal.
  // Aggressive still surfaces long-shots first — it just doesn't erase the
  // rest of the card.
  const bandFit = (p: Pick) =>
    p.pick_prob >= band.min && p.pick_prob <= band.max ? 1.15 : 1.0;

  // Tiered fallback: never return empty when the pool has picks. Off-season
  // leagues used to blank the page; broaden silently so the user always sees
  // best-available picks.
  let filtered = picks.filter((p) => passesLeagues(p) && passesMarkets(p));
  if (filtered.length === 0) {
    filtered = picks.filter(passesMarkets);
  }
  if (filtered.length === 0) {
    filtered = [...picks];
  }

  const scored = filtered.map<PersonalizedPick>((p) => {
    let score = p.confidence * bandFit(p);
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
    // If none of the above, say how it sits against the chosen risk profile.
    // Honest either way: a pick outside the band is still shown, ranked lower.
    // Only for a reader who chose a profile: a visitor on the default was
    // told every banker sat "outside your Balanced band", a band they never
    // picked, under a star that read as praise.
    if (reasons.length === 0 && explainBand) {
      const inBand = p.pick_prob >= band.min && p.pick_prob <= band.max;
      reasons.push(inBand
        ? `Matches your ${band.label} risk profile (${Math.round(p.pick_prob * 100)}% estimated chance)`
        : `${Math.round(p.pick_prob * 100)}% estimated chance — outside your ${band.label} band, shown for completeness`);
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
