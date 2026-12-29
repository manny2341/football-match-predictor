/**
 * API client with static-JSON fallback.
 *
 * Behaviour:
 *   1. Try the live FastAPI (NEXT_PUBLIC_API_URL, defaults to localhost:8080).
 *   2. If it fails, fall back to snapshotted JSON in /public/data/.
 *   3. Expose isPrototypeMode() so the UI can show a "sample data" banner.
 *
 * This means the site works standalone on Vercel with zero backend.
 */
import type { WidenedFeed } from "../../shared/widenedFeed";
import type { LeagueRecord } from "../../shared/leagueRecord";
import type { DomesticTables } from "../../shared/leagueTable";
import { authHeader } from "@/lib/supabase";
import type { Bet } from "@/lib/tracker";
import type { UserPreferences } from "@/lib/preferences";
import { UEFA_COMPETITIONS } from "@/lib/competitions";

// .trim() is not defensive padding — NEXT_PUBLIC_API_URL currently carries a
// trailing newline in production, so every request URL was built as
// "https://…up.railway.app\n/predict". Browsers strip newlines while parsing a
// URL, which is the only reason the site worked; anything that compares,
// logs or forwards the string sees the whitespace. Trailing slashes go too,
// so "…app/" and "…app" cannot produce a double slash.
const API_BASE =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").trim().replace(/\/+$/, "");

/**
 * Global confidence band for surfaced picks. Applied centrally in api.picks()
 * and api.picksPool() so every consumer respects the same band.
 *
 * Below 45% is too risky to recommend. The upper bound is 99%, not 90%: it was
 * raised deliberately in da52c9a ("surface banker picks") because 0.90 was
 * cutting the model's strongest selections. The comment here kept saying 90%
 * for months afterwards, which is the kind of disagreement that gets "fixed"
 * in the wrong direction by whoever reads it next — on a recent pool, 8 of 47
 * picks sat between 0.90 and 0.99, including Real Madrid v Malaga at 0.963.
 * Restoring 0.90 would delete exactly the picks the change existed to surface.
 *
 * The upper bound is close to a no-op by design: its only job is to catch a
 * degenerate ~1.0 probability, not to second-guess a confident model.
 *
 * NOTE ON ORDERING: this runs client-side, AFTER the server has already capped
 * the response to the caller's tier. So it can only ever shrink a paid slate —
 * a Diamond member asking for 25 would receive fewer if any were out of band.
 * Nothing is currently dropped (a recent pool ranged 0.518-0.934), but if the
 * band is ever tightened, move it server-side ahead of the tier cap first.
 */
export const CONFIDENCE_MIN = 0.45;
export const CONFIDENCE_MAX = 0.99;

// Cache the "is API up?" answer for one page-load. `false` expires quickly so
// a single timeout doesn't pin the whole session to prototype mode when the
// API is actually just warming up.
let apiUpCache: boolean | null = null;
let apiUpCacheAt = 0;
const API_DOWN_TTL_MS = 20_000;  // Retry after 20s if we saw a failure.

function apiKnownDown(): boolean {
  return apiUpCache === false && Date.now() - apiUpCacheAt < API_DOWN_TTL_MS;
}
function markApiDown(): void { apiUpCache = false; apiUpCacheAt = Date.now(); }
function markApiUp(): void { apiUpCache = true; apiUpCacheAt = Date.now(); }

async function pingRoot(timeoutMs: number): Promise<boolean> {
  try {
    const r = await fetch(`${API_BASE}/`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function isApiUp(): Promise<boolean> {
  // A confirmed `true` sticks for the page-load — the API rarely goes down
  // mid-session. A `false` is treated as "let's re-check soon" because
  // Railway cold-starts routinely take 10-15s the first hit of an idle
  // container, and pinning the whole app to prototype mode over one slow
  // request is worse than showing a brief empty state.
  const now = Date.now();
  if (apiUpCache === true) return true;
  if (apiUpCache === false && now - apiUpCacheAt < API_DOWN_TTL_MS) return false;
  // First attempt: 15s (covers most Railway cold starts). Retry once at 8s
  // if the first fetch throws — sometimes network hiccups.
  let ok = await pingRoot(15_000);
  if (!ok) ok = await pingRoot(8_000);
  apiUpCache = ok;
  apiUpCacheAt = now;
  return ok;
}

/**
 * Public helper — components use this to render the "prototype mode" banner.
 * Undefined during SSR (unknown yet); false once we've confirmed live.
 */
export async function isPrototypeMode(): Promise<boolean> {
  return !(await isApiUp());
}

async function tryApiThenStatic<T>(
  apiPath: string,
  staticPath: string,
  init?: RequestInit,
  timeoutMs?: number,
): Promise<T> {
  // No pre-flight ping. isApiUp() fired a separate request to `/` before the
  // real one, adding a full round trip to the critical path — measured at
  // 257ms on a throttled phone, ahead of every first call on a page. The
  // request itself tells us everything the probe did: if it fails we fall
  // through to the static file exactly as before. Only the failure path is
  // slower now, and only once.
  if (!apiKnownDown()) {
    try {
      const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
      const r = await fetch(`${API_BASE}${apiPath}`, {
        ...init,
        headers: { "Content-Type": "application/json", ...(await authHeader()), ...(init?.headers || {}) },
        cache: "no-store",
        ...(signal ? { signal } : {}),
      });
      if (r.ok) { markApiUp(); return r.json(); }
      markApiDown();
    } catch { markApiDown(); /* fall through to static */ }
  }
  const r = await fetch(staticPath, { cache: "no-store" });
  if (!r.ok) {
    // Static fallback intentionally removed (e.g. picks-upcoming.json used
    // to contain stale synthetic 'TBD' fixtures) → return a shape the
    // caller can treat as 'no picks' rather than throwing an error.
    return ([] as unknown) as T;
  }
  return r.json();
}

// ---- Types -----------------------------------------------------------------
export interface League {
  code: string;
  name: string;
  country: string;
  flag: string;
  /** Placeholder league listed in the UI but not yet predictable. */
  coming_soon?: boolean;
  /** Whether we currently hold an upcoming schedule for this league. False
   *  means no fixture feed — the model is still trained and able to price a
   *  match, we just don't know what they play next, so a fixture-first picker
   *  has nothing to offer. Computed live, so a league reappears on its own.
   *  Null while a live feed (European or international) is down: unknown,
   *  not "no fixtures", so pages keep treating it as active. */
  has_fixtures?: boolean | null;
  /** Priced from Elo rather than a per-league model. True for UEFA club
   *  competitions and supported international competitions. The exact Elo
   *  model is identified by `Prediction.model_kind`. */
  elo_only?: boolean;
}
export interface StandingRow {
  position: number;
  team: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals_for: number;
  goals_against: number;
  goal_difference: number;
  points: number;
  form: ("W" | "D" | "L")[];
}
export interface StandingsEnvelope {
  league: string;
  name: string;
  country: string;
  flag: string;
  season: string;
  updated: string;
  source: "reconstructed_results";
  provisional: boolean;
  note: string;
  table: StandingRow[];
}
export interface PredictionMarkets {
  btts_yes: number; btts_no: number;
  btts_2plus?: number;
  over_0_5?: number; under_0_5?: number;
  over_1_5: number; under_1_5: number;
  over_2_5: number; under_2_5: number;
  over_3_5: number; under_3_5: number;
  over_4_5?: number; under_4_5?: number;
  over_5_5?: number; under_5_5?: number;
  over_1?: number; under_1?: number;
  over_2?: number; under_2?: number;
  over_3?: number; under_3?: number;
  over_4?: number; under_4?: number;
  over_5?: number; under_5?: number;
  draw_at_90: number;
  clean_sheet_home: number; clean_sheet_away: number;
  home_margin_1: number; home_margin_2: number; home_margin_3plus: number;
  away_margin_1: number; away_margin_2: number; away_margin_3plus: number;
  ht_home: number; ht_draw: number; ht_away: number;
  // European handicap
  handicap_home_minus_1?: { home: number; draw: number; away: number };
  handicap_home_minus_2?: { home: number; draw: number; away: number };
  handicap_home_plus_1?:  { home: number; draw: number; away: number };
  handicap_home_plus_2?:  { home: number; draw: number; away: number };
  // Asian handicap
  asian_home_minus_2_5?: { home: number; away: number };
  asian_home_minus_1_5?: { home: number; away: number };
  asian_home_minus_0_5?: { home: number; away: number };
  asian_home_plus_0_5?:  { home: number; away: number };
  asian_level?:          { home: number; away: number };
  // 1st Goal
  first_home?: number; first_none?: number; first_away?: number;
  // Team to lead by N at any time
  home_lead_1?: number; home_lead_2?: number; home_lead_3?: number;
  away_lead_1?: number; away_lead_2?: number; away_lead_3?: number;
  any_team_lead_1?: number; any_team_lead_2?: number; any_team_lead_3?: number;
  // Early goals (first ~20 minutes)
  early_over_1_5?: number; early_over_2_5?: number; early_over_3_5?: number;
  // Result & goals combinations ("1 & GG", "X2 & Over 1.5"). Served only for
  // the combinations that passed the held-out calibration audit
  // (club/predict.py COMBO_MARKET_KEYS), so a missing key means "not offered".
  home_and_gg?: number; home_and_ng?: number; home_and_over_1_5?: number;
  home_and_over_2_5?: number; home_and_under_2_5?: number; home_and_under_3_5?: number;
  draw_and_gg?: number; draw_and_ng?: number; draw_and_over_1_5?: number;
  draw_and_over_2_5?: number; draw_and_under_2_5?: number; draw_and_under_3_5?: number;
  away_and_gg?: number; away_and_ng?: number; away_and_over_1_5?: number;
  away_and_over_2_5?: number; away_and_under_2_5?: number; away_and_under_3_5?: number;
  dc_1x_and_over_1_5?: number; dc_1x_and_over_2_5?: number; dc_1x_and_gg?: number;
  dc_x2_and_over_1_5?: number; dc_x2_and_over_2_5?: number; dc_x2_and_gg?: number;
  dc_12_and_over_1_5?: number; dc_12_and_over_2_5?: number; dc_12_and_gg?: number;
  gg_and_over_2_5?: number; gg_and_under_2_5?: number;
  // Team goals ("Home Over 1.5")
  home_over_0_5?: number; home_over_1_5?: number; home_over_2_5?: number;
  away_over_0_5?: number; away_over_1_5?: number; away_over_2_5?: number;
}
/* ---- Phase 3 contracts. Every field below was confirmed present in a live
   response during the Phase 0 audit; nothing is aspirational. ------------- */

/** Response from GET /picks/history.
 *
 *  The grading-state fields are computed server-side across the WHOLE table,
 *  not the page of rows returned, so the banner stays correct whatever `n` is
 *  and can never imply the record is more current than it is. */
export interface SavedSlip {
  id: number;
  legs: {
    league: string; home: string; away: string; pick_label: string;
    match_date: string; fair_odds?: number | null;
    /** Resolved on read from picks_history — null while the leg is ungraded. */
    correct?: number | null;
    actual_h?: number | null;
    actual_a?: number | null;
  }[];
  leg_count: number;
  combined_odds: number;
  combined_prob: number | null;
  stake: number | null;
  tier_label: string | null;
  /** null while any leg is ungraded. */
  won: number | null;
  settled_at: string | null;
  created_at: string;
}

export interface SlipsResponse {
  slips: SavedSlip[];
  returned: number;
  settled: number;
  won: number;
  /** null rather than 0 when nothing has settled. */
  hit_rate: number | null;
  totals: { total: number; settled: number; won: number; open: number };
}

export interface TrackerSnapshot {
  bets: Bet[];
  bankroll: number;
  auto_settled: number;
  storage: "account";
}

export interface CoachConversationSummary {
  id: string;
  title: string;
  context: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface CoachConversation extends CoachConversationSummary {
  messages: unknown[];
}

export interface PicksHistoryResponse {
  picks: Pick[];
  graded: number;
  hits: number;
  hit_rate: number;
  /** Newest match_date that actually has a result. null when nothing is graded. */
  latest_graded_date?: string | null;
  /** Stored picks with a valid date still awaiting an official result. */
  pending_count?: number;
  unresolvable_count?: number;
  /** Everything ever stored, graded or not. */
  stored_total?: number;
  /** The whole settled record. `picks` is capped at 500 rows, so its own
   *  hit rate is a recent window; an "overall" figure must use this.
   *  Null when the server could not compute it. */
  all_time?: { graded: number; hits: number; first_graded: string | null } | null;
  /** True when the request failed rather than the record being empty. An
   *  empty success and an unreachable API mean very different things. */
  unavailable?: boolean;
}

const EMPTY_HISTORY: PicksHistoryResponse = {
  picks: [], graded: 0, hits: 0, hit_rate: 0,
  latest_graded_date: null, pending_count: 0, stored_total: 0,
};

export interface Fixture {
  date: string;              // ISO 8601 UTC, includes kick-off time
  home: string;
  away: string;
  /** True for tournament fixtures played at a neutral venue. */
  neutral_site?: boolean;
  /** Present only where the feed carries prices. null is a real answer. */
  book_home: number | null;
  book_draw: number | null;
  book_away: number | null;
  /**
   * False when the match is scheduled but at least one side has no history in
   * this league's model — almost always a just-promoted club. The fixture is
   * real and must still be listed; it just cannot be priced.
   */
  predictable?: boolean;
  /** The specific club(s) with no history in this competition. */
  unpriced_teams?: string[];
  /** Club(s) priceable only from a lower division. The fixture can be
   *  predicted on request, but the result is an estimate and is excluded
   *  from the automated picks. */
  provisional_teams?: string[];
}

export interface FixtureList {
  league: string;
  league_name?: string;
  flag?: string;
  /** fixtures.csv mtime — the ACTUAL last sync, not the request time. */
  updated: string | null;
  count: number;
  fixtures: Fixture[];
  /** "no_feed" = we have no schedule source for this league, which is our gap
   *  rather than a fact about the competition. */
  reason?: string;
  /** The request failed, so an empty list says nothing about the schedule. */
  unavailable?: boolean;
}

export interface TeamForm {
  team: string;
  league: string;
  last_n: number;
  record: { W: number; D: number; L: number };
  goals_for: number;
  goals_against: number;
  goal_diff: number;
  streak: string;
  form_string: string;
  matches: { date: string; opponent: string; venue: string; score: string; result: string }[];
}

export interface H2H {
  home: string; away: string; league: string;
  total: number;
  home_team_wins: number;
  away_team_wins: number;
  draws: number;
  avg_goals: number;
  btts_pct: number;
  meetings: { date: string; home: string; away: string; score: string }[];
}

export interface ScoreBreakdown {
  /** grid[home][away] for 0-5 goals each side. */
  grid: number[][];
  /** Any score with a side above 5. */
  other: number;
  top: { h: number; a: number; p: number; fair_odds: number }[];
  exact_goals: { goals: string; p: number; fair_odds: number }[];
}

export interface Prediction {
  /** True when a temperature calibrator shipped with this league's model.
   *  Present in every live response; was missing from this interface. */
  calibrated?: boolean;
  home: string; away: string; league: string;
  /** Domestic league match whose result can be emailed (nigeria/result_followups.py). */
  followable?: boolean;
  /** The signed-in caller already follows it. */
  followed?: boolean;
  p_home: number; p_draw: number; p_away: number;
  odds_home: number; odds_draw: number; odds_away: number;
  /** Null on the Elo path — there is no Poisson model behind a European tie,
   *  so there are no expected goals to report. */
  lambda_home: number | null; lambda_away: number | null;
  /** Null on the Elo path for the same reason. */
  most_likely_score: { home: number; away: number } | null;
  top_scores: { h: number; a: number; p: number }[];
  /** Priced from an Elo-only path, not a per-league model. 1X2 and Double
   *  Chance are real; Poisson markets are absent rather than zero-valued. */
  elo_only?: boolean;
  /** Identifies the calculation behind this response. `elo_only` alone is
   *  insufficient because both European club ties and national-team games
   *  have that capability while requiring different explanations. */
  model_kind?: "domestic_model" | "cross_league_elo" | "international_elo";
  /** International launch state, decided by the server. A model that is
   *  stale or under validation is never allowed into automated picks. */
  model_status?: "ready" | "under_validation" | "stale" | null;
  model_warning?: string | null;
  model_fresh?: boolean | null;
  neutral_site?: boolean;
  markets?: PredictionMarkets;         // Silver+ only
  markets_locked?: boolean;             // True when the caller is Free tier
  /** Today's open match: the full grid is sent to every reader. */
  open_match?: boolean;
  /** The caller's first match: the full grid is sent once, so a new
   *  visitor sees what a paid plan holds. Decided by the server. */
  first_look?: boolean;
  /** Diamond only: the full correct-score breakdown, from the same grid as
   *  top_scores. Absent below Diamond, where score_breakdown_locked is set. */
  score_breakdown?: ScoreBreakdown;
  score_breakdown_locked?: boolean;
  /** Club(s) with no matches in this competition, priced from a lower
   *  division. Non-empty means these numbers are an estimate. */
  provisional_teams?: string[];
  tier?: string;                        // Free / Silver / Gold / Diamond
  tier_label?: string;
  used_today?: number | null;
  daily_limit?: number | null;
  remaining?: number | null;
  allowance_scope?: "daily" | "per_league" | "unlimited";
  allowance_league?: string | null;
  already_counted?: boolean;
  resets_at?: string;
  grandfathered_until?: string | null;
  is_sample?: boolean;                  // Static fallback
}

/** Thrown by api.predict() when the backend returns HTTP 429 (rate limit). */
/** Thrown when /predict rejects an unauthenticated caller. Separate from the
 *  quota error so the UI can offer sign-in rather than an upgrade. */
export class PredictLoginRequiredError extends Error {
  constructor(
    public readonly loginUrl = "/login",
    /** How many of the anonymous allowance were used, and out of how many.
     *  Carried so the UI can say "that was your 2" rather than a bare
     *  "sign in", which reads as a wall rather than the end of a trial. */
    public readonly usedToday = 0,
    public readonly dailyLimit = 0,
    public readonly serverMessage = "",
    /** What an account buys — read from the server so the prompt can never
     *  promise a number the config no longer holds. */
    public readonly upgradeLimit = 0,
  ) {
    super("Sign in to run predictions.");
    this.name = "PredictLoginRequiredError";
  }
}

/**
 * The request never completed — DNS, offline, blocked, timed out.
 *
 * Distinct from every other error here because it is NOT a verdict about the
 * prediction. The browser's own wording for this is "Load failed" (Safari) or
 * "Failed to fetch" (Chrome), and the predictor was printing that raw, which
 * tells a user nothing they can act on and tells us nothing we can debug.
 */
/** Competitions priced only on the server, from the calibrated cross-league
 *  registry. The browser has no ratings file for these and never will. */
/**
 * Leagues the browser can price without the API.
 *
 * MUST match the ratings files actually shipped in web/public/data — one
 * entry per `ratings-<CODE>.json`. predictOffline() reads those files, so a
 * code missing here has no offline path and must not be answered with a
 * substituted sample. tests/test_offline_fallback.py asserts the two agree.
 */
export const BROWSER_PRICEABLE_LEAGUES = new Set([
  "B1", "D1", "E0", "E1", "F1", "I1", "MLS", "N1", "P1", "SC0", "SP1", "T1",
]);

/**
 * Domestic leagues only, for anywhere that says "N leagues".
 *
 * /leagues returns domestic leagues plus competitions that are not leagues:
 * the Champions League, Europa League and Conference League, and the
 * international competitions (World Cup qualifying, the Nations League,
 * AFCON and AFCON qualifying). Counting those made the homepage claim 38
 * while every other surface — metadata, the flyer, /pricing — said 35. Same
 * word, several definitions, so the numbers could never agree.
 *
 * Filters on `elo_only`, not on a list of codes. The code list had to be
 * edited every time a competition was added, and was not: adding the six
 * international competitions would have made this read 41. `elo_only` is
 * already set by the API for exactly the rows that have no per-league model,
 * which is the same set, so a new competition is excluded automatically.
 * The code set remains as the fallback for any caller that passes rows
 * without the flag.
 */
export function domesticLeagueCount(
  rows: { code: string; elo_only?: boolean }[],
): number {
  return rows.filter(
    (l) => (l.elo_only === undefined ? !UEFA_COMPETITIONS.has(l.code) : !l.elo_only),
  ).length;
}

export class ApiUnreachableError extends Error {
  constructor(public readonly cause_?: unknown) {
    super("Could not reach the model. Check your connection and try again.");
    this.name = "ApiUnreachableError";
  }
}

export class PredictLimitReachedError extends Error {
  constructor(
    public readonly tier: string,
    public readonly used_today: number,
    public readonly daily_limit: number,
    public readonly upgrade_url: string | null,
    public readonly upgrade_tier: string | null,
    public readonly upgrade_limit: number | null,
    public readonly server_message: string,
    public readonly allowance_scope: "daily" | "per_league" | "unlimited" = "daily",
    public readonly allowance_league: string | null = null,
  ) {
    super("predict_limit_reached");
  }
}
export interface Pick {
  /** Stable public fixture identity shared by every market for one match. */
  fixture_id: string;
  /** Stable public identity for this market selection inside the fixture. */
  selection_id: string;
  league: string; league_name: string; flag: string; date: string | null;
  /** `date` means the source did not preserve a trustworthy kickoff time. */
  kickoff_precision?: "date" | "datetime";
  /** Scheduled kick-off, when a schedule gives the hour. Display only: `date`
   *  stays the ledger's day, which IDs and grading are built from. */
  kickoff_at?: string | null;
  home: string; away: string;
  // New multi-market fields — old picks kept `pick_label: "H" | "D" | "A"`
  // but the new engine may put "BTTS_Y", "O2.5", "1X", etc. here.
  pick_team: string; pick_label: string;
  market?: string;                  // e.g. "1X2", "BTTS", "Over/Under 2.5", "Double Chance"
  selection?: string;               // human-readable ("Both teams to score", "Over 2.5 goals")
  pick_prob: number; fair_odds: number; book_odds: number | null;
  /** How often picks at this chance have landed (settled picks). Accumulators
   *  multiply this; pick_prob stays the published figure. */
  calibrated_prob?: number | null;
  edge: number; confidence: number;
  expected_score: { home: number; away: number };
  actual_score: { home: number; away: number } | null;
  correct: boolean | null;
  status?: "pending" | "won" | "lost" | "void";
  void_reason?: string | null;
  reasons: string[];
}
export interface UpgradePreview {
  tier: "silver";
  /** First match day of the slate, YYYY-MM-DD, and Silver's picks on it. */
  day: string | null;
  day_picks: number;
  /** Silver's picks over the whole upcoming slate (several days). */
  slate_picks: number;
  matches: { league_name: string; home: string; away: string; date: string | null; kickoff_precision?: "date" | "datetime"; kickoff_at?: string | null }[];
}

export interface PicksEnvelope {
  tier:        string;   // "free" | "waitlist" | "silver" | "gold" | "diamond"
  tier_label:  string;
  tier_limit:  number;   // max picks this tier can see
  /** Saturday/Sunday allowance per match day (paid plans). */
  tier_limit_weekend?: number;
  /** "per_day" for paid plans on the upcoming slate, "total" otherwise. */
  limit_scope?: "per_day" | "total";
  asked:       number;   // what the client requested
  returned:    number;   // how many picks in .picks
  /** Free and signed-out readers only: what a Silver member is served from
   *  the same slate. Matches only, never the selection. */
  upgrade_preview?: UpgradePreview | null;
  /** Set when the reader's saved leagues and markets matched nothing. */
  preferences_widened?: WidenedFeed;
  picks:       Pick[];
  /** True when the model could not be reached. An empty list then means
   *  "we don't know", not "no games" — the UI must say so rather than
   *  present it as a quiet matchday. */
  unavailable?: boolean;
}

export interface SavedPick extends Pick {
  saved_id: number;
  saved_at: string;
}

export interface SavedPicksResponse {
  picks: SavedPick[];
  returned: number;
  total: number;
  limit: number;
  offset: number;
}

/**
 * Drop anything that has already kicked off.
 *
 * "Upcoming" has to mean upcoming whatever the source. A bundled snapshot of
 * upcoming picks went stale and served 23 already-played July fixtures as
 * today's slate — matches a reader could have staked on believing they had not
 * started. Any cached or mirrored response can do the same, so the guarantee
 * belongs here rather than at one call site.
 *
 * Dateless picks are kept: we cannot prove they are stale, and hiding a valid
 * pick is its own failure.
 */
/**
 * Parse a fixture timestamp the way the API means it.
 *
 * The API sends timezone-NAIVE strings like "2026-08-10T00:00:00", and they
 * are UTC. `new Date()` parses a naive datetime as LOCAL time, so at UTC+1 —
 * Nigeria, the entire target market — that became 2026-08-09T23:00Z. The
 * date-only check then read 23:00 instead of midnight, the fixture looked
 * like it had kicked off an hour ago, and every date-only pick (FIN, POL,
 * SWZ, UCLQ, UELQ) was filtered away. The earlier midnight fix worked only at
 * UTC+0, which is why it tested clean and still failed in production.
 *
 * Date-only is decided from the STRING, before any timezone maths can move it.
 */
export function parsePickDate(iso: string): { t: number; dateOnly: boolean } {
  const hasTz = /(Z|[+-]\d{2}:?\d{2})$/.test(iso);
  const bare = iso.replace(/(Z|[+-]\d{2}:?\d{2})$/, "");
  const dateOnly = !bare.includes("T") || /T00:00(:00)?(\.0+)?$/.test(bare);
  // Treat a naive string as UTC, which is what the server meant.
  return { t: new Date(hasTz ? iso : `${iso}Z`).getTime(), dateOnly };
}

function dropKickedOff(picks: Pick[]): Pick[] {
  const now = Date.now();
  return picks.filter((p) => {
    if (!p.date) return true;
    const { t, dateOnly } = parsePickDate(p.date);
    if (isNaN(t)) return true;

    // A fixture whose feed gives a DATE but no kickoff time serialises as
    // midnight. Comparing that against `now` said every one of them kicked
    // off at 00:00 and hid them for the rest of the day — which is all of
    // FIN, POL, SWZ, UCLQ and UELQ, because their fixture source carries no
    // time. On 8 Aug the free tier's three picks were all Swiss, so the
    // Picks page went empty while the accumulator still showed 33 games.
    //
    // Midnight is treated as "some time that day" and kept until the day
    // ends. A genuine 00:00 kickoff stays visible a few hours too long,
    // which is the right way round: showing a started match briefly is a
    // smaller error than hiding five leagues daily.
    if (dateOnly) return t + 24 * 3600_000 >= now;
    return t >= now;
  });
}

/** Fetch the API directly, with one retry on a shorter budget. Used where a
 *  bundled fallback would be worse than an honest failure. */
async function fetchApiOnly<T>(
  path: string,
  budgets: number[] = [30_000, 20_000, 20_000],
): Promise<T | null> {
  for (let i = 0; i < budgets.length; i++) {
    // Back off before retrying, and try a third time.
    //
    // Measured on production: the FIRST request from a freshly loaded page
    // fails with "TypeError: Failed to fetch" in ~350ms — a dropped
    // connection, not a timeout — and all nine after it succeed in ~400ms.
    // Retrying instantly just repeats the same bad moment, so both attempts
    // failed together and the page announced "Couldn't reach the model" while
    // the API was answering fine. The previous code never surfaced this
    // because it fell back to a bundled snapshot instead.
    //
    // Budgets are also sized from measurement: /picks answers in ~15.5s warm
    // and /picks/pool in ~50s cold, so the old 15s/8s pair could not have
    // succeeded on a cold pool no matter how many times it retried.
    if (i > 0) await new Promise((r) => setTimeout(r, 500 * i));
    try {
      const r = await fetch(`${API_BASE}${path}`, {
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        cache: "no-store",
        signal: AbortSignal.timeout(budgets[i]),
      });
      if (r.ok) return (await r.json()) as T;
    } catch { /* fall through to the next attempt */ }
  }
  return null;
}

export interface Leaderboard {
  total: number; correct: number; rate: number;
  per_league: LeagueRecord[];
  per_bucket: {
    label: string; n: number; correct: number; rate: number;
    rated?: boolean; min_sample?: number;
  }[];
  source?: "live" | "empty";
}

export interface PreferencesEnvelope {
  preferences: UserPreferences;
  updated_at: string | null;
}

export interface NotificationPreferences {
  weekly_recap_enabled: boolean;
  match_ready_enabled: boolean;
  /** Gold+ early pick alert. */
  picks_alert_enabled?: boolean;
  /** Server's answer to "may this account switch the alert on". */
  picks_alert_available?: boolean;
  /** Silver+ Monday review of the member's own saved picks and bets. */
  weekly_review_enabled?: boolean;
  weekly_review_available?: boolean;
  /** Email the result of every match this account checks. */
  result_emails_enabled?: boolean;
  updated_at: string | null;
  confirmation_sent?: boolean;
}

// ---- Endpoints -------------------------------------------------------------
export interface OpenMatch {
  league: string;
  league_name: string;
  flag: string;
  home: string;
  away: string;
  home_display: string;
  away_display: string;
  date: string | null;
}

export const api = {
  preferences: async (): Promise<PreferencesEnvelope> => {
                 const r = await fetch(`${API_BASE}/preferences`, {
                   cache: "no-store",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not load preferences (${r.status}).`);
                 return await r.json() as PreferencesEnvelope;
               },

  savePreferences: async (preferences: UserPreferences): Promise<PreferencesEnvelope> => {
                 const r = await fetch(`${API_BASE}/preferences`, {
                   method: "PUT",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify(preferences),
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not sync preferences (${r.status}).`);
                 return await r.json() as PreferencesEnvelope;
               },

  notificationPreferences: async (): Promise<NotificationPreferences> => {
                 const r = await fetch(`${API_BASE}/notification-preferences`, {
                   cache: "no-store",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not load notification preferences (${r.status}).`);
                 return await r.json() as NotificationPreferences;
               },

  saveNotificationPreferences: async (
                 preferences: {
                   weekly_recap_enabled: boolean;
                   match_ready_enabled: boolean;
                   picks_alert_enabled?: boolean;
                   weekly_review_enabled?: boolean;
                   result_emails_enabled?: boolean;
                 },
               ): Promise<NotificationPreferences> => {
                 const r = await fetch(`${API_BASE}/notification-preferences`, {
                   method: "PUT",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify(preferences),
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not save notification preferences (${r.status}).`);
                 return await r.json() as NotificationPreferences;
               },

  /** "Email me the result": the server computes and stores the chances. */
  followMatch: async (match: { league: string; home: string; away: string; use_draw_boost?: boolean }): Promise<void> => {
                 const r = await fetch(`${API_BASE}/follow-match`, {
                   method: "POST",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify(match),
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not follow this match (${r.status}).`);
               },

  // 10s, then the bundled list: with no limit a slow /leagues left every
  // competition picker on its loading skeleton for as long as it took.
  leagues:     () => tryApiThenStatic<League[]>("/leagues", "/data/leagues.json", undefined, 10_000),

  /** Each side of a European tie in its own league's table. */
  domesticTables: async (home: string, away: string): Promise<DomesticTables> => {
                 const r = await fetch(`${API_BASE}/teams/domestic-tables?${new URLSearchParams({ home, away })}`, {
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`League positions unavailable (${r.status}).`);
                 return r.json() as Promise<DomesticTables>;
               },

  standings:   async (league: string): Promise<StandingsEnvelope> => {
                 const r = await fetch(`${API_BASE}/standings/${encodeURIComponent(league)}`, {
                   cache: "no-store",
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) {
                   const body = await r.json().catch(() => ({}));
                   throw new Error(body?.detail || `Could not load league table (${r.status}).`);
                 }
                 return await r.json() as StandingsEnvelope;
               },

  /** Today's open match: one fixture whose every market a free reader can
   *  see. Null when there is none today or the API cannot be reached; the
   *  locked preview then stands on its own. */
  openMatch:   async (): Promise<OpenMatch | null> => {
                 try {
                   const r = await fetch(`${API_BASE}/predict/open-match`, {
                     signal: AbortSignal.timeout(8_000),
                   });
                   if (!r.ok) return null;
                   const body = await r.json() as { match: OpenMatch | null };
                   return body.match ?? null;
                 } catch {
                   return null;
                 }
               },

  teams:       (league: string) =>
                 tryApiThenStatic<string[]>(
                   `/teams?league=${league}`, `/data/teams-${league}.json`,
                 ),

  /** Real upcoming fixtures for a league, optionally one team's.
   *
   *  No static fallback: a stale bundled schedule would quietly present
   *  finished or cancelled matches as upcoming. If the API is unreachable the
   *  caller gets an empty list marked `unavailable` and says so.
   *
   *  Asks for 200, the server's ceiling. Its default of 60 is about half a
   *  season's remaining games, and the picker counts what it is given: it said
   *  "Showing 10 of 60 fixtures" for leagues with more. */
  fixtures:    async (params: { league: string; team?: string; days?: number }) => {
                 const q = new URLSearchParams({ league: params.league, limit: "200" });
                 if (params.team) q.set("team", params.team);
                 if (params.days) q.set("days", String(params.days));
                 try {
                   const r = await fetch(`${API_BASE}/fixtures?${q.toString()}`, {
                     signal: AbortSignal.timeout(12_000),
                   });
                   if (!r.ok) throw new Error(String(r.status));
                   return await r.json() as FixtureList;
                 } catch {
                   return { league: params.league, updated: null, count: 0,
                            fixtures: [], unavailable: true } as FixtureList;
                 }
               },

  teamForm:    async (league: string, team: string) => {
                 try {
                   const r = await fetch(
                     `${API_BASE}/team/form?league=${encodeURIComponent(league)}&team=${encodeURIComponent(team)}`,
                     { signal: AbortSignal.timeout(12_000) });
                   return r.ok ? (await r.json() as TeamForm) : null;
                 } catch { return null; }
               },

  h2h:         async (league: string, home: string, away: string) => {
                 try {
                   const r = await fetch(
                     `${API_BASE}/h2h?league=${encodeURIComponent(league)}&home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}`,
                     { signal: AbortSignal.timeout(12_000) });
                   return r.ok ? (await r.json() as H2H) : null;
                 } catch { return null; }
               },

  predict:     async (payload: { league: string; home: string; away: string; email?: string; neutral_site?: boolean }) => {
                 // 1. Try the live API.
                 //
                 // No pre-flight ping. This used to be `if (await isApiUp())`,
                 // which fired a separate GET / and skipped the real request
                 // entirely when that probe failed — and a `false` sticks for
                 // 20s without re-checking. A Railway cold start, a redeploy or
                 // one network blip therefore took the model out of the loop
                 // while it was up and answering 200, and the caller was told
                 // "could not reach the model" about a request never made.
                 //
                 // tryApiThenStatic() had this removed for the same reason and
                 // records the verdict: "The request itself tells us everything
                 // the probe did." predict() was simply never migrated.
                 //
                 // Nor is it gated on apiKnownDown(). Predicting is a button the
                 // user deliberately pressed, and the down-cache lasts 20s: one
                 // failed attempt made the NEXT press skip the request without
                 // trying, so it failed identically and instantly. Waiting out
                 // the 20s made it work — which is exactly how this was
                 // reported: "first and second try fail, leave it a bit and it
                 // then works." The cache exists to spare wasted calls on a page
                 // load, not to refuse someone asking again.
                 {
                   // The auth header is resolved BEFORE the request, not inside
                   // its argument list. Built inline, a failure reading the
                   // Supabase session rejected the whole call and surfaced as
                   // the browser's raw "Load failed" — indistinguishable from
                   // the API being down, and impossible to tell apart in a bug
                   // report. A missing header is not a reason to fail: the
                   // server treats an unauthenticated caller as anonymous.
                   let auth: Record<string, string> = {};
                   try {
                     auth = await authHeader();
                   } catch { /* anonymous is a valid caller */ }

                   let r: Response;
                   try {
                     r = await fetch(`${API_BASE}/predict`, {
                       method: "POST",
                       headers: { "Content-Type": "application/json", ...auth },
                       body: JSON.stringify(payload),
                       cache: "no-store",
                       // Bounded so a hung request fails in 25s instead of
                       // hanging on a spinner. Generous enough for a Railway
                       // cold start, which is the usual cause of the first
                       // attempt being the slow one.
                       signal: AbortSignal.timeout(25_000),
                     });
                   } catch (e) {
                     // A transport failure is not a verdict. Do NOT fall
                     // through to the offline chain: that would answer an
                     // unreachable server with a sample prediction presented
                     // as real. Say we could not reach it.
                     //
                     // And do NOT markApiDown() here: that is what made the
                     // retry pointless. One blip — a container waking, a
                     // dropped connection — locked out the next 20 seconds of
                     // attempts, turning a transient failure into a run of
                     // them. Pressing the button again now really does try
                     // again.
                     throw new ApiUnreachableError(e);
                   }
                   if (r.status === 429) {
                     const body = await r.json().catch(() => ({}));
                     const d = body.detail || body;
                     throw new PredictLimitReachedError(
                       d.tier || "waitlist",
                       d.used_today ?? 1,
                       d.daily_limit ?? 1,
                       d.upgrade_url || null,
                       d.upgrade_tier || null,
                       d.upgrade_limit ?? null,
                       d.message || "",
                       d.allowance_scope || "daily",
                       d.allowance_league || null,
                     );
                   }
                   if (r.status === 401) {
                     // Do NOT fall through. The steps below compute a full
                     // prediction in the browser from cached ratings, so
                     // falling through would hand a signed-out visitor the
                     // exact thing the server just refused — the gate would
                     // exist only on paper. Same shape as the stale
                     // picks-upcoming fallback: a rejection resolving to
                     // serving the content anyway.
                     const body = await r.json().catch(() => ({}));
                     const d = body.detail || body;
                     throw new PredictLoginRequiredError(
                       d.login_url || "/login",
                       d.used_today ?? 0,
                       d.daily_limit ?? 0,
                       d.message || "",
                       d.upgrade_limit ?? 0,
                     );
                   }
                   if (r.ok) {
                     markApiUp();
                     return r.json() as Promise<Prediction>;
                   }
                   // The server answered and refused. Say what it said.
                   //
                   // Anything that was not 401/429 used to fall out of this
                   // block into the offline chain, where it became either a
                   // substituted sample or "could not reach the model" — so a
                   // deliberate, explained refusal ("not enough senior-match
                   // history") was reported to the
                   // user as a connection problem. A reachable server that
                   // says no is not an unreachable server.
                   markApiUp();
                   const body = await r.json().catch(() => ({}));
                   const detail = body?.detail ?? body;
                   const msg = typeof detail === "string" ? detail : detail?.message;
                   if (msg) throw new Error(msg);
                 }
                 // Can this competition honestly be priced in the browser?
                 //
                 // Everything below prices from cached per-league ratings. A
                 // competition with no ratings file fell through every step to
                 // the generic sample at the end — which is a Man City v
                 // Arsenal prediction with the two team names substituted in.
                 // Andorra v Malta was served 52/30/18 because that is Man
                 // City at home to Arsenal. It carries a "sample" banner, but
                 // it is still a fabricated number attached to a real fixture
                 // that people bet on.
                 //
                 // This guard used to name only the UEFA competitions, so it
                 // covered 3 of the 32 competitions that have no ratings file.
                 // The other 29 — every league outside the cached twelve, and
                 // all international competitions — still reached the
                 // sample. Driving it off the ratings we actually ship means a
                 // competition added later is covered without anyone
                 // remembering to add it here.
                 //
                 // The honest answer is short: we could not reach the model.
                 if (!BROWSER_PRICEABLE_LEAGUES.has(payload.league)) {
                   throw new ApiUnreachableError();
                 }

                 // 2. Exact matchup snapshot (from the 10 pre-computed pairs)
                 const key = `${payload.league}_${payload.home}_${payload.away}`.replace(/[ '']/g, "_");
                 try {
                   const r = await fetch(`/data/predict-${key}.json`, { cache: "no-store" });
                   if (r.ok) {
                     const p = (await r.json()) as Prediction;
                     return { ...p, is_sample: false };
                   }
                 } catch {}
                 // 3. Client-side compute from cached team ratings — this is
                 //    the real prediction in prototype mode for any team pair.
                 try {
                   const { predictOffline } = await import("@/lib/predictOffline");
                   const p = await predictOffline(payload.league, payload.home, payload.away);
                   if (p) return p;
                 } catch {}
                 // 4. Last resort — generic sample with substituted team names.
                 // Wrapped: an unguarded fetch here rejected with the browser's
                 // own wording ("Load failed" / "Failed to fetch") and that
                 // string went straight to the user as though the model had
                 // spoken.
                 let s: Prediction;
                 try {
                   const res = await fetch("/data/sample-predict.json", { cache: "no-store" });
                   if (!res.ok) throw new Error(`sample ${res.status}`);
                   s = (await res.json()) as Prediction;
                 } catch (e) {
                   throw new ApiUnreachableError(e);
                 }
                 return {
                   ...s,
                   home: payload.home,
                   away: payload.away,
                   league: payload.league,
                   is_sample: true,
                 };
               },

  picks:       async (params: { mode?: "backtest" | "upcoming"; n?: number; edge?: number;
                                minConf?: number; minOdds?: number; maxOdds?: number;
                                email?: string } = {}) => {
                 const q = new URLSearchParams();
                 if (params.mode)  q.set("mode",  params.mode);
                 if (params.n)     q.set("n",     String(params.n));
                 if (params.edge)  q.set("edge",  String(params.edge));
                 // Sent to the server, not applied here, because the tier cap
                 // is applied server-side. Filtering in the browser meant
                 // filtering AFTER the cap had already chosen which picks the
                 // reader was allowed — so "80%+" could empty a free user's
                 // three picks while dozens of qualifying ones went unseen.
                 if (params.minConf) q.set("min_conf", String(params.minConf));
                 // The risk band travels as raw numbers so the thresholds stay
                 // declared once, in accumulator.ts. The server applies what it
                 // is given rather than keeping its own copy to drift from.
                 if (params.minOdds) q.set("min_odds", String(params.minOdds));
                 if (params.maxOdds) q.set("max_odds", String(params.maxOdds));
                 if (params.email) q.set("email", params.email);
                 // Upcoming picks have NO bundled fallback. A snapshot of
                 // "upcoming" is wrong the moment it is written: the shipped
                 // file went stale and served 23 already-played July fixtures
                 // as the current slate, under a heading reading "Upcoming
                 // Picks". Saying "we could not reach the model" costs a
                 // reader nothing; showing them a finished match as bettable
                 // costs them a stake.
                 const isUpcoming = params.mode !== "backtest";
                 const raw = isUpcoming
                   ? await fetchApiOnly<PicksEnvelope | Pick[]>(`/picks?${q.toString()}`)
                   : await tryApiThenStatic<PicksEnvelope | Pick[]>(
                       `/picks?${q.toString()}`, "/data/picks-backtest.json",
                     );
                 if (raw == null) {
                   return {
                     tier: "waitlist", tier_label: "Free", tier_limit: 3,
                     asked: params.n ?? 10, returned: 0, picks: [], unavailable: true,
                   } as PicksEnvelope;
                 }
                 const envelope = Array.isArray(raw)
                   ? {
                       tier: "waitlist",
                       tier_label: "Free",
                       tier_limit: 3,
                       asked: params.n ?? 10,
                       returned: raw.length,
                       picks: raw,
                     } as PicksEnvelope
                   : raw as PicksEnvelope;
                 // Global confidence band — drop picks below CONFIDENCE_MIN
                 // (45%, too risky to recommend) or above CONFIDENCE_MAX (99%,
                 // a degenerate near-certainty). Applies once here so every
                 // downstream consumer (picks list, accumulator, dream payout
                 // builder, banker surfacing) respects the same rule.
                 envelope.picks = envelope.picks.filter(
                   (p) => p.pick_prob >= CONFIDENCE_MIN && p.pick_prob <= CONFIDENCE_MAX,
                 );
                 if (isUpcoming) envelope.picks = dropKickedOff(envelope.picks);
                 envelope.returned = envelope.picks.length;
                 return envelope;
               },

  /** Picks we actually published, graded after kickoff.
   *
   *  This is the real record, as opposed to `picks({mode:"backtest"})` which
   *  recomputes the model over historical fixtures. Returns an empty list
   *  (never throws) while live history is still filling up, so callers can
   *  fall back to the backtest without special-casing errors. No static
   *  fallback file — a stale snapshot of "our real results" would be worse
   *  than showing nothing. */
  /** Record a built slip so it can be graded later. Explicit, not automatic:
   *  auto-saving every slip the builder generates would fill the record with
   *  bets the user never intended to take, and a record of hypotheticals is
   *  worth less than no record. */
  saveSlip:    async (body: {
                 email: string;
                 legs: { league: string; home: string; away: string; pick_label: string;
                         match_date: string; fair_odds?: number | null; pick_prob?: number | null }[];
                 combined_odds: number;
                 combined_prob?: number | null;
                 stake?: number | null;
                 tier_label?: string | null;
               }) => {
                 const r = await fetch(`${API_BASE}/accumulator/slips`, {
                   method: "POST",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify(body),
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) {
                   const d = await r.json().catch(() => ({}));
                   throw new Error(d.detail || `Could not save slip (${r.status}).`);
                 }
                 return await r.json() as { ok: boolean; id: number };
               },

  /** A user's saved slips with their outcome. `won` is null while any leg
   *  is still open — a slip is decided by its last leg. */
  slips:       async (email: string) => {
                 try {
                   const r = await fetch(
                     `${API_BASE}/accumulator/slips?email=${encodeURIComponent(email)}`,
                     {
                       cache: "no-store",
                       headers: { ...(await authHeader()) },
                       signal: AbortSignal.timeout(15_000),
                     },
                   );
                   if (!r.ok) return null;
                   return await r.json() as SlipsResponse;
               } catch { return null; }
               },

  savedPicks:  async (params: { limit?: number; offset?: number } = {}): Promise<SavedPicksResponse> => {
                 const q = new URLSearchParams({
                   limit: String(params.limit ?? 20),
                   offset: String(params.offset ?? 0),
                 });
                 const r = await fetch(`${API_BASE}/saved-picks?${q.toString()}`, {
                   cache: "no-store",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 const body = await r.json().catch(() => ({}));
                 if (!r.ok) throw new Error(String(body.detail?.message || body.detail || `Could not load saved picks (${r.status}).`));
                 return body as SavedPicksResponse;
               },

  savePick:    async (pick: Pick): Promise<SavedPick> => {
                 if (!pick.date) throw new Error("This pick has no ledger date and cannot be saved.");
                 const r = await fetch(`${API_BASE}/saved-picks`, {
                   method: "POST",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify({
                     match_date: pick.date,
                     league: pick.league,
                     home: pick.home,
                     away: pick.away,
                     pick_label: pick.pick_label,
                   }),
                   signal: AbortSignal.timeout(15_000),
                 });
                 const body = await r.json().catch(() => ({}));
                 if (!r.ok) throw new Error(String(body.detail?.message || body.detail || `Could not save pick (${r.status}).`));
                 return (body as { pick: SavedPick }).pick;
               },

  deleteSavedPick: async (savedId: number): Promise<void> => {
                 const r = await fetch(`${API_BASE}/saved-picks/${savedId}`, {
                   method: "DELETE",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not remove saved pick (${r.status}).`);
               },

  tracker:     async (): Promise<TrackerSnapshot> => {
                 const r = await fetch(`${API_BASE}/tracker`, {
                   cache: "no-store",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not load tracker (${r.status}).`);
                 return await r.json() as TrackerSnapshot;
               },

  /** The model's chance for each leg of a slip the member reviewed. One
   *  Match Predictor analysis per distinct match; nothing is published. */
  checkSlip: async (legs: SlipCheckLegInput[]): Promise<SlipCheckResult> => {
                 const r = await fetch(`${API_BASE}/slip/check`, {
                   method: "POST",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify({ legs }),
                   signal: AbortSignal.timeout(45_000),
                 });
                 const body = await r.json().catch(() => ({}));
                 if (!r.ok) {
                   throw new Error(String(body.detail?.message || body.detail || `Could not check this slip (${r.status}).`));
                 }
                 return body as SlipCheckResult;
               },

  saveTrackedBet: async (bet: Bet): Promise<Bet> => {
                 const r = await fetch(`${API_BASE}/tracker/bets`, {
                   method: "POST",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify(bet),
                   signal: AbortSignal.timeout(15_000),
                 });
                 const body = await r.json().catch(() => ({}));
                 if (!r.ok) throw new Error(String(body.detail?.message || body.detail || `Could not save bet (${r.status}).`));
                 return (body as { bet: Bet }).bet;
               },

  importTrackedBets: async (bets: Bet[]) => {
                 const r = await fetch(`${API_BASE}/tracker/import`, {
                   method: "POST",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify({ bets }),
                   signal: AbortSignal.timeout(30_000),
                 });
                 if (!r.ok) throw new Error(`Could not import tracker (${r.status}).`);
                 return await r.json() as {
                   imported: number; existing: number; rejected: number;
                   errors: { index: number; error: string }[];
                 };
               },

  updateTrackedBet: async (id: string, status: Bet["status"]): Promise<Bet> => {
                 const r = await fetch(`${API_BASE}/tracker/bets/${encodeURIComponent(id)}`, {
                   method: "PATCH",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify({ status }),
                   signal: AbortSignal.timeout(15_000),
                 });
                 const body = await r.json().catch(() => ({}));
                 if (!r.ok) throw new Error(String(body.detail || `Could not update bet (${r.status}).`));
                 return (body as { bet: Bet }).bet;
               },

  deleteTrackedBet: async (id: string): Promise<void> => {
                 const r = await fetch(`${API_BASE}/tracker/bets/${encodeURIComponent(id)}`, {
                   method: "DELETE",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not delete bet (${r.status}).`);
               },

  saveTrackerBankroll: async (bankroll: number): Promise<number> => {
                 const r = await fetch(`${API_BASE}/tracker/bankroll`, {
                   method: "PUT",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify({ bankroll }),
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not save bankroll (${r.status}).`);
                 return ((await r.json()) as { bankroll: number }).bankroll;
               },

  coachConversations: async (): Promise<CoachConversationSummary[]> => {
                 const r = await fetch(`${API_BASE}/coach/conversations`, {
                   cache: "no-store",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not load Coach history (${r.status}).`);
                 return ((await r.json()) as { conversations: CoachConversationSummary[] }).conversations;
               },

  coachConversation: async (id: string): Promise<CoachConversation> => {
                 const r = await fetch(`${API_BASE}/coach/conversations/${encodeURIComponent(id)}`, {
                   cache: "no-store",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not load conversation (${r.status}).`);
                 return ((await r.json()) as { conversation: CoachConversation }).conversation;
               },

  saveCoachConversation: async (id: string, body: {
                 title: string; context: Record<string, unknown>; messages: unknown[];
               }): Promise<CoachConversation> => {
                 const r = await fetch(`${API_BASE}/coach/conversations/${encodeURIComponent(id)}`, {
                   method: "PUT",
                   headers: { "Content-Type": "application/json", ...(await authHeader()) },
                   body: JSON.stringify(body),
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not save conversation (${r.status}).`);
                 return ((await r.json()) as { conversation: CoachConversation }).conversation;
               },

  deleteCoachConversation: async (id: string): Promise<void> => {
                 const r = await fetch(`${API_BASE}/coach/conversations/${encodeURIComponent(id)}`, {
                   method: "DELETE",
                   headers: { ...(await authHeader()) },
                   signal: AbortSignal.timeout(15_000),
                 });
                 if (!r.ok) throw new Error(`Could not delete conversation (${r.status}).`);
               },

  /** Delete the signed-in account. Google Play requires an in-app path for
   *  this, and the NDPR requires it regardless of platform. Identity comes
   *  from the bearer token — the server never accepts a supplied email. */
  deleteAccount: async () => {
                 const r = await fetch(`${API_BASE}/account`, {
                   method: "DELETE",
                   headers: { ...(await authHeader()) },
                   cache: "no-store",
                 });
                 if (!r.ok) {
                   const b = await r.json().catch(() => ({}));
                   throw new Error((b.detail?.error || b.detail || `HTTP ${r.status}`).toString());
                 }
                 return r.json() as Promise<{
                   deleted: boolean; users: string; auth_identity: string;
                 }>;
               },

  picksHistory: async (params: { n?: number } = {}) => {
                 const q = new URLSearchParams();
                 if (params.n) q.set("n", String(params.n));
                 const url = `${API_BASE}/picks/history?${q.toString()}`;
                 // 12s was under Railway's own cold-start window (isApiUp above
                 // allows 15s then retries at 8s). A cold container therefore
                 // timed out here, returned an EMPTY success, and callers read
                 // that as "nothing has settled" — so the picks page fell back
                 // to backtest figures and labelled them as settled picks while
                 // 31 real graded picks sat in the database. Match the same
                 // budget, and mark failure as failure so a caller can tell it
                 // apart from a genuinely empty record.
                 for (const ms of [15_000, 8_000]) {
                   try {
                     const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
                     if (r.ok) return await r.json() as PicksHistoryResponse;
                     // Rate limited: asking again now is refused too, and
                     // uses up more of the same address's allowance.
                     if (r.status === 429) break;
                   } catch { /* try the shorter budget, then give up */ }
                 }
                 return { ...EMPTY_HISTORY, unavailable: true } as PicksHistoryResponse;
               },

  /** Diverse pool for the accumulator builder — mixes bankers + value picks
   *  so the "Go big" tier has high-odds candidates to draw from. Silver+ only
   *  on the server; anonymous callers fall back to /picks. */
  picksPool:   async (params: { mode?: "backtest" | "upcoming"; email?: string } = {}) => {
                 const q = new URLSearchParams();
                 if (params.mode)  q.set("mode",  params.mode);
                 if (params.email) q.set("email", params.email);
                 // Same rule as picks(): no bundled fallback for a live pool.
                 // The accumulator drew its legs from that stale file too, so a
                 // builder that looked full was offering finished matches.
                 // Longer budget: the pool takes ~50s to build when its cache
                 // is cold (every deploy resets it), and a ceiling below the
                 // endpoint's real latency is a guaranteed failure.
                 const raw = await fetchApiOnly<PicksEnvelope | Pick[]>(
                   `/picks/pool?${q.toString()}`, [75_000, 45_000, 30_000],
                 );
                 if (raw == null) {
                   return {
                     tier: "waitlist", tier_label: "Free", tier_limit: 0,
                     asked: 0, returned: 0, picks: [], unavailable: true,
                   } as PicksEnvelope;
                 }
                 const envelope = Array.isArray(raw)
                   ? {
                       tier: "waitlist",
                       tier_label: "Free",
                       tier_limit: raw.length,
                       asked: raw.length,
                       returned: raw.length,
                       picks: raw,
                     } as PicksEnvelope
                   : raw as PicksEnvelope;
                 envelope.picks = dropKickedOff(envelope.picks.filter(
                   (p) => p.pick_prob >= CONFIDENCE_MIN && p.pick_prob <= CONFIDENCE_MAX,
                 ));
                 envelope.returned = envelope.picks.length;
                 return envelope;
               },

  /** Public performance must come from the current settled ledger. An old
   * bundled snapshot cannot be presented as live when the API is unavailable. */
  /** One competition's row of the leaderboard. Throws when it cannot be read. */
  leagueRecord: async (league: string): Promise<LeagueRecord> => {
                 const r = await fetch(`${API_BASE}/leaderboard/${encodeURIComponent(league)}`, {
                   signal: AbortSignal.timeout(12_000),
                 });
                 if (!r.ok) throw new Error(`Record unavailable (${r.status}).`);
                 return r.json() as Promise<LeagueRecord>;
               },

  leaderboard: async (): Promise<Leaderboard | null> => {
                 try {
                   const r = await fetch(`${API_BASE}/leaderboard`, {
                     cache: "no-store",
                     signal: AbortSignal.timeout(12_000),
                   });
                   if (!r.ok) throw new Error(String(r.status));
                   return await r.json() as Leaderboard;
                 } catch {
                   return null;
                 }
               },

  // Feedback is a write, so it never has an offline fallback. A browser-only
  // record is not saved feedback; claiming otherwise loses the user's message
  // while showing a success state. (The legacy signup() call was removed on
  // 24 Nov 2026 with the API's retired POST /signup.)
  feedback:    async (payload: { email?: string; page: string; rating?: number; comment?: string }) => {
                 try {
                   const r = await fetch(`${API_BASE}/feedback`, {
                     method: "POST",
                     headers: { "Content-Type": "application/json", ...(await authHeader()) },
                     body: JSON.stringify(payload),
                     cache: "no-store",
                     signal: AbortSignal.timeout(15_000),
                   });
                   if (!r.ok) throw new Error(`Feedback was not accepted (${r.status}).`);
                   return r.json();
                 } catch (error) {
                   if (error instanceof Error && error.message.startsWith("Feedback was")) throw error;
                   throw new Error("Feedback could not be saved. Check your connection and try again.");
                 }
               },

  event:       async (payload: { email?: string; event_type: string; event_data?: string }) => {
                 try {
                   const r = await fetch(`${API_BASE}/event`, {
                     method: "POST",
                     headers: { "Content-Type": "application/json", ...(await authHeader()) },
                     body: JSON.stringify(payload),
                     signal: AbortSignal.timeout(8_000),
                   });
                   return { ok: r.ok };
                 } catch { return { ok: false }; }
               },
};


export interface SlipCheckLegInput {
  league_code: string | null;
  home: string;
  away: string;
  market: string;
  selection: string;
  odds: number | null;
}

export type SlipCheckStatus =
  | "priced" | "market_not_modelled" | "fixture_not_found" | "teams_reversed"
  | "ambiguous_team" | "competition_not_covered" | "allowance_reached" | "model_unavailable";

export interface SlipCheckLeg {
  index: number;
  status: SlipCheckStatus;
  message?: string | null;
  home: string;
  away: string;
  market: string;
  selection: string;
  league?: string;
  fixture_home?: string;
  fixture_away?: string;
  kickoff?: string;
  model_selection?: string;
  book_odds: number | null;
  book_implied: number | null;
  model_prob: number | null;
  model_fair_odds: number | null;
  edge: number | null;
}

export interface SlipCheckResult {
  legs: SlipCheckLeg[];
  summary: {
    legs: number;
    priced_legs: number;
    all_priced: boolean;
    model_chance: number | null;
    model_chance_priced_legs: number | null;
    book_total_odds: number | null;
    book_implied_chance: number | null;
    model_fair_total_odds: number | null;
    weakest_leg: number | null;
    chance_without_weakest: number | null;
    same_match_legs: boolean;
  };
  note: string;
}
