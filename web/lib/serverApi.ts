/**
 * Server-side reads for the initial render.
 *
 * Why this exists separately from lib/api.ts: that module imports the browser
 * Supabase client and carries the whole client fallback chain. It cannot run
 * in a server component, and it should not — the point here is to have the
 * first useful football data already in the HTML, not to re-run the client's
 * retry logic on the server.
 *
 * Measured on a throttled Pixel 5 (4x CPU, 1.6Mbps): the shell painted at
 * 1.1s but the first API call did not leave until ~2.2s, because nothing is
 * fetched until 404KB of JavaScript has downloaded and hydrated. Fetching
 * here removes that gap entirely for the data the page opens with.
 *
 * Rules:
 *   - Public data only. Anything tier-gated or personal must stay on the
 *     client, where the caller's token is, or be fetched per-request with
 *     that caller's session — never cached across users.
 *   - Never throw. A failed server fetch returns null and the client fetches
 *     as it always did, so a slow API degrades to today's behaviour rather
 *     than a blank page or a 500.
 */

import { serverRenderHeaders } from "@/lib/serverAuth";

const API_BASE =
  (process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

/** Seconds a server-rendered payload may be reused. Picks change on the daily
 *  refresh; a minute of staleness is invisible next to a 2s wait. */
const REVALIDATE_SECONDS = 60;

async function get<T>(path: string, revalidate = REVALIDATE_SECONDS, timeoutMs = 4000): Promise<T | null> {
  try {
    const r = await fetch(`${API_BASE}${path}`, {
      headers: { "Content-Type": "application/json", ...serverRenderHeaders() },
      next: { revalidate },
      // The server render must not hang on a cold Railway container. If this
      // budget is missed the page still ships, just without seeded data.
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export function serverLeaderboard<T>(): Promise<T | null> {
  return get<T>("/leaderboard");
}

export function serverPicksHistory<T>(n = 500, revalidate = REVALIDATE_SECONDS): Promise<T | null> {
  return get<T>(`/picks/history?n=${n}`, revalidate);
}

export function serverLeagues<T>(): Promise<T | null> {
  return get<T>("/leagues", 3600);
}

/** The public (signed-out) slate. Safe to cache — it is the same for everyone.
 *  A signed-in reader's larger slate is fetched on the client with their
 *  token, replacing this one. */
export function serverPublicPicks<T>(n = 25): Promise<T | null> {
  return get<T>(`/picks?mode=upcoming&n=${n}`);
}


/**
 * The caller's own slate, fetched with their token during the server render.
 *
 * NEVER cached. The response is personal — tier-gated pick counts, and soon
 * personalised ordering — so it is fetched per request with `no-store`, and
 * every page using it must be `force-dynamic`. Caching this would serve one
 * subscriber's picks to another.
 *
 * A shorter budget than the client's: the reader is waiting on the HTML, so a
 * slow API must cost the seed, not the page. On timeout the client fetches as
 * it always did and the page is no worse than before this existed.
 */
export async function serverPicksForCaller<T>(
  token: string | null,
  n = 30,
): Promise<T | null> {
  try {
    const r = await fetch(`${API_BASE}/picks?mode=upcoming&n=${n}`, {
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Fixture pages (/predictions/[slug])
// ---------------------------------------------------------------------------
// These render on demand and are cached for an hour, so the fan-out below
// happens once per hour for the whole site rather than once per visitor.
// Everything here is PUBLIC data — schedule, form, head-to-head. Nothing
// tier-gated is fetched, because these pages are served to crawlers and to
// signed-out readers alike.

const FIXTURE_TTL = 3600;

/** A played match, for a fixture page that has outlived its kickoff. */
export interface PlayedFixture {
  league: string;
  league_name: string;
  date: string;
  home: string;
  away: string;
  home_display: string;
  away_display: string;
  home_goals: number;
  away_goals: number;
  /** Picks BankerAI published on the match, as graded in the ledger. */
  published_picks: { selection: string; pick_prob: number | null; result: "won" | "lost" | "void" | "pending" }[];
}

/** null = the lookup failed (not the same as "not a played match"). */
export function serverPlayedFixture(slug: string) {
  return get<{ found: boolean; match: PlayedFixture | null }>(
    `/fixtures/played?slug=${encodeURIComponent(slug)}`, 900,
  );
}

/** A national team's recent internationals, for its team page between
 *  international windows. `ready: false` = the results feed has not loaded
 *  since the API restarted, which is not the same as "no such team". */
export interface NationalTeamResults {
  ready: boolean;
  name: string | null;
  matches: {
    league: string;
    league_name: string;
    date: string;
    home_display: string;
    away_display: string;
    home_goals: number;
    away_goals: number;
    /** The match's own /predictions/<slug> result page. */
    slug: string;
  }[];
}

/** null = the lookup failed. */
export function serverNationalTeamResults(slug: string) {
  return get<NationalTeamResults>(
    `/teams/national/results?slug=${encodeURIComponent(slug)}`, 900,
  );
}

/** Any team's recent results for its page when its schedule is empty: a
 *  national team's internationals, or a club's league games (`kind`). */
export interface TeamResults extends NationalTeamResults {
  kind: "national" | "club" | null;
  league: string | null;
  league_name: string | null;
}

/** null = the lookup failed. */
export function serverTeamResults(slug: string) {
  return get<TeamResults>(`/teams/results?slug=${encodeURIComponent(slug)}`, 900);
}

/** National teams with an international in the results window. */
export function serverNationalTeams() {
  return get<{ ready: boolean; teams: { slug: string; name: string; matches?: number }[] }>("/teams/national", 3600);
}

export interface ApiFixture {
  date: string | null;
  home: string;
  away: string;
  /** The searched name ("Manchester City"); home/away are the feed names. */
  home_display?: string;
  away_display?: string;
  predictable?: boolean;
  league?: string;
  league_name?: string;
  flag?: string;
  /** From /leagues: true for UEFA and international competitions, which are
   *  priced on Elo only and get no 1X2 chances on public pages. */
  elo_only?: boolean;
}

interface LeagueRow { code: string; name: string; country?: string; flag?: string; has_fixtures?: boolean | null; elo_only?: boolean }

/** A competition whose live feed is down, so /leagues cannot say whether it
 *  has fixtures (has_fixtures null). */
export interface UnknownCompetition { code: string; name: string; international: boolean }

export interface FixtureIndexResult {
  fixtures: ApiFixture[];
  reachable: boolean;
  /** Competitions whose /fixtures call failed. */
  failedLeagues: string[];
  /**
   * Competitions /leagues reported as unknown. They are not asked for, and
   * they do not make the index "incomplete" by themselves: each caller decides
   * whether they matter to it (a national-team match page, say).
   *
   * 18 Dec 2026: counted as failures, the 13 national-team competitions put
   * "Some schedules could not be loaded" on every fixture list on the site
   * while ESPN refused the API, and asking for them added a 4 s timeout to
   * every page (18 s on a team page).
   */
  unknownLeagues: UnknownCompetition[];
}

/** Every upcoming fixture we have a schedule for, across all leagues. */
export async function serverAllFixturesWithStatus(): Promise<FixtureIndexResult> {
  const leagues = await get<LeagueRow[]>("/leagues", FIXTURE_TTL);
  if (!leagues) return { fixtures: [], reachable: false, failedLeagues: [], unknownLeagues: [] };
  const active = leagues.filter((l) => l.has_fixtures !== false && l.has_fixtures !== null);
  const unknownLeagues = leagues
    .filter((l) => l.has_fixtures === null)
    .map((l) => ({ code: l.code, name: l.name, international: l.country === "International" }));
  const lists = await Promise.all(
    active.map(async (l) => {
      // European and international football comes in bursts weeks apart, so
      // those competitions are read over the same 90 days /leagues uses for
      // has_fixtures. At the API's default 30 the Champions League round of
      // 19 Jan was invisible on 18 Dec 2026: its page said "no fixtures
      // scheduled" and was noindexed while /leagues listed 26 matches.
      const span = l.elo_only ? "&days=90&limit=200" : "";
      const d = await get<{ fixtures?: ApiFixture[] }>(
        `/fixtures?league=${encodeURIComponent(l.code)}${span}`, FIXTURE_TTL,
      );
      if (!d) return { code: l.code, fixtures: null };
      return {
        code: l.code,
        fixtures: (d.fixtures ?? []).map((f) => ({
          ...f, league: l.code, league_name: l.name, flag: l.flag, elo_only: l.elo_only,
        })),
      };
    }),
  );
  return {
    fixtures: lists.flatMap((item) => item.fixtures ?? []).filter((f) => f.date),
    reachable: true,
    failedLeagues: lists.filter((item) => item.fixtures === null).map((item) => item.code),
    unknownLeagues,
  };
}

export async function serverAllFixtures(): Promise<ApiFixture[]> {
  return (await serverAllFixturesWithStatus()).fixtures;
}

export interface FixtureChances {
  league: string; home: string; away: string;
  p_home: number; p_draw: number; p_away: number;
  provisional_teams: string[];
}

/** The model's home/draw/away chances for a scheduled domestic fixture.
 *  Null when the fixture cannot be priced or the API is unreachable. */
export function serverFixtureChances(league: string, home: string, away: string) {
  return get<FixtureChances>(
    `/fixtures/chances?league=${encodeURIComponent(league)}&home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}`,
    FIXTURE_TTL,
  );
}

/** Every scheduled, priceable fixture's chances in one domestic league over
 *  the next `days`, in one call: what the day and team pages read, so a
 *  weekend page is ~20 requests rather than ~70 against the API's rate limit.
 *  Null when the league cannot be read. */
export function serverLeagueChances(league: string, days = 14) {
  return get<{ league: string; days: number; fixtures: FixtureChances[] }>(
    `/fixtures/chances/league?league=${encodeURIComponent(league)}&days=${days}`,
    FIXTURE_TTL,
    // A cold league is priced fixture by fixture (~1s for 40 on a laptop),
    // and a day page asks for ~20 leagues at once. Waiting longer once an
    // hour beats rendering "Preview" where the numbers belong.
    15_000,
  );
}

export interface TeamForm {
  team: string; form_string?: string; streak?: string;
  record?: { W: number; D: number; L: number };
  goals_for?: number; goals_against?: number; goal_diff?: number;
  /** Newest first. Opponent is the feed name; venue "H" or "A";
   *  score is the team's goals first. */
  matches?: { date: string; opponent: string; venue: "H" | "A"; score: string; result: "W" | "D" | "L" }[];
}

export function serverTeamForm(league: string, team: string) {
  return get<TeamForm>(
    `/team/form?league=${encodeURIComponent(league)}&team=${encodeURIComponent(team)}&last_n=5`,
    FIXTURE_TTL,
  );
}

export interface H2H {
  total: number; home_team_wins: number; away_team_wins: number; draws: number;
  avg_goals?: number; btts_pct?: number;
  meetings?: { date: string; home: string; away: string; score: string }[];
}

export function serverH2H(league: string, home: string, away: string) {
  return get<H2H>(
    `/h2h?league=${encodeURIComponent(league)}&home=${encodeURIComponent(home)}`
    + `&away=${encodeURIComponent(away)}`,
    FIXTURE_TTL,
  );
}

// ---------------------------------------------------------------------------
// Banker of the Day (/banker-of-the-day)
// ---------------------------------------------------------------------------
export interface BankerPick {
  day: string;
  match_date: string;
  league: string;
  league_name: string;
  flag: string;
  home: string;
  away: string;
  home_display: string;
  away_display: string;
  selection: string;
  market: string | null;
  pick_prob: number | null;
  fair_odds: number | null;
  score: string | null;
  result: "won" | "lost" | "void" | "pending";
}

export interface BankerOfTheDay {
  today: string;
  banker: BankerPick | null;
  history: BankerPick[];
}

/** Today's recorded banker and the graded history. null = API unreachable. */
export function serverBankerOfTheDay() {
  return get<BankerOfTheDay>("/banker-of-the-day", 300);
}

