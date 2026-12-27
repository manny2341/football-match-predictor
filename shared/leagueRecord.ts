/** One competition's settled published picks, from GET /leaderboard/{league}. */
export interface LeagueRecord {
  league: string;
  name: string;
  flag: string;
  correct: number;
  n: number;
  rate: number;
  /** The average chance those picks were published at. */
  avg_conf: number;
  /** False when there are too few settled picks to state a rate. */
  rated: boolean;
}

/**
 * Our record in a competition, for a reader weighing a prediction in it.
 *
 * It counts published picks, which lean towards likelier outcomes, so the text
 * says that and gives the average chance beside the rate: 77% correct means
 * little without knowing those picks were expected to land 74% of the time.
 */
export function describeRecord(r: LeagueRecord): { headline: string; detail: string } {
  if (r.n === 0) return { headline: `We have no settled ${r.name} picks yet.`, detail: "" };
  const counted = `${r.correct} of our ${r.n} published ${r.name} ${r.n === 1 ? "pick was" : "picks were"} correct`;
  const scope = "This counts our published picks, not every Match Predictor result, and past results don't promise the next one.";
  return r.rated
    ? { headline: `${counted} (${(r.rate * 100).toFixed(1)}%).`,
        detail: `On average we gave them a ${Math.round(r.avg_conf * 100)}% chance. ${scope}` }
    : { headline: `${counted}.`, detail: `Too few to give a percentage. ${scope}` };
}
