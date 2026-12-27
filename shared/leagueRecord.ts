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

/** The record in one line, for a pick or an accumulator leg. */
export function recordLine(r: LeagueRecord | undefined, leagueName: string): string {
  if (!r || r.n === 0) return `No settled ${leagueName} picks yet`;
  const counted = `Our ${leagueName} picks: ${r.correct} of ${r.n} correct`;
  return r.rated ? `${counted} (${(r.rate * 100).toFixed(1)}%)` : `${counted}, too few for a rate`;
}

/** Said once per page, not on every pick. */
export const RECORD_NOTE =
  "The league record counts our settled published picks there. It is not this pick's chance, and a higher rate can "
  + "simply mean we published safer picks in that league. Past results don't promise the next one.";

export interface RecordState {
  records: ReadonlyMap<string, LeagueRecord> | null;
  /** True only when there is nothing to show. */
  failed: boolean;
}

const MAX_AGE_MS = 5 * 60_000;
const FAILED_WAIT_MS = 10_000;

/** One request shared by every pick on a page, and kept between pages. */
export function createRecordStore(load: () => Promise<LeagueRecord[]>, now: () => number = Date.now) {
  let state: RecordState = { records: null, failed: false };
  let settledAt = 0;
  let inFlight: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: RecordState) => {
    state = next;
    settledAt = now();
    listeners.forEach((tell) => tell());
  };
  const retry = (): Promise<void> => {
    inFlight ??= load()
      .then((rows) => set({ records: new Map(rows.map((r) => [r.league, r])), failed: false }))
      .catch(() => set({ records: state.records, failed: !state.records }))
      .finally(() => { inFlight = null; });
    return inFlight;
  };
  return {
    get: () => state,
    subscribe: (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; },
    retry,
    ensure: (): Promise<void> => {
      const age = now() - settledAt;
      if (state.records ? age < MAX_AGE_MS : state.failed && age < FAILED_WAIT_MS) return Promise.resolve();
      return retry();
    },
  };
}
