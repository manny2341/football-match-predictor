import {
  serverAllFixturesWithStatus, serverLeagueChances, type ApiFixture, type FixtureChances,
  type UnknownCompetition,
} from "@/lib/serverApi";
import { competitionSlug, fixturePageSlug, slugifyTeam } from "@/lib/fixtureSlug";
import { scheduleTime } from "@/lib/kickoffTime";

/**
 * Fixture lists for the day pages (/predictions/today, /tomorrow, /weekend)
 * and the team pages (/predictions/team/arsenal).
 *
 * "Football predictions today" and "Arsenal prediction" are searched far more
 * than any single pairing, and until 13 Nov 2026 nothing on the site answered
 * them: the match pages answer "X vs Y prediction", the competition hubs
 * answer "Premier League predictions", and the rest went to aggregators.
 *
 * Same public data as the match pages and the homepage board: the schedule
 * and the model's 1X2 chances (owner-approved 9 Nov 2026), which are
 * estimates, not published picks. Nothing tier-gated. UEFA and national-team
 * games are elo_only and get no chances here, as on their match pages, while
 * the international model is under review.
 */

export const LAGOS = "Africa/Lagos";

export function lagosDay(t: number): string {
  return new Date(t).toLocaleDateString("en-CA", { timeZone: LAGOS });
}

/** "Saturday 14 November", Lagos time. */
export function longDay(t: number): string {
  return new Date(t).toLocaleDateString("en-NG", {
    weekday: "long", day: "numeric", month: "long", timeZone: LAGOS,
  });
}

export function relativeDay(t: number, now: number): string {
  const day = lagosDay(t);
  if (day === lagosDay(now)) return "Today";
  if (day === lagosDay(now + 86_400_000)) return "Tomorrow";
  return longDay(t);
}

// The short day and kick-off time beside each row are written by
// components/KickoffTime in the reader's own zone, from `t`.

import { DAY_PAGES, type DayCounts, type DayKind } from "@/lib/dayPages";
export { DAY_PAGES, type DayKind };

/** The Lagos calendar days a day page covers. The weekend is this Saturday
 *  and Sunday; on a Sunday it is just today, since Saturday has been played. */
export function daysFor(kind: DayKind, now = Date.now()): string[] {
  if (kind === "today") return [lagosDay(now)];
  if (kind === "tomorrow") return [lagosDay(now + 86_400_000)];
  // Weekday in Lagos: 0 Sunday ... 6 Saturday. Lagos is UTC+1 all year.
  const weekday = new Date(now + 3_600_000).getUTCDay();
  if (weekday === 0) return [lagosDay(now)];
  const toSaturday = 6 - weekday;
  return [lagosDay(now + toSaturday * 86_400_000), lagosDay(now + (toSaturday + 1) * 86_400_000)];
}

export interface ListedFixture {
  slug: string;
  t: number;
  /** Only the day is known: show "time TBC", never an hour. */
  dateOnly: boolean;
  dayLabel: string;
  league?: string;
  competition: string;
  competitionSlug: string;
  flag?: string;
  home: string;
  away: string;
  homeSlug: string;
  awaySlug: string;
  /** Feed names: what /team/form and every model read are keyed on. */
  homeFeed: string;
  awayFeed: string;
  /** The model's 1X2 chances, or null when there are none to show. */
  chances: { home: number; draw: number; away: number } | null;
  /** Why there are no chances, when there are none. */
  note?: "national-or-uefa" | "preview-only" | "unpriced" | "loading";
}

export interface FixtureList {
  fixtures: ListedFixture[];
  /** The schedule service answered at all. */
  reachable: boolean;
  /** Every competition's schedule that was asked for loaded. */
  complete: boolean;
  /** Competitions whose live feed is down (see FixtureIndexResult). */
  unknown: UnknownCompetition[];
  /** Set only when the chances missed `chanceBudgetMs`: the same list once
   *  they have arrived. Until then priceable fixtures carry note "loading". */
  pending?: Promise<FixtureList>;
}

/** How long a page rendered per request waits for chances before it is sent
 *  without them. Normally they are already priced and arrive well inside this. */
export const CHANCE_BUDGET_MS = 1200;

function joinAnd(parts: string[]): string {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** What to tell a reader when some competitions' feeds are down, or null.
 *  Names them rather than calling the whole list incomplete. */
export function unknownScheduleNote(unknown: UnknownCompetition[]): string | null {
  if (!unknown.length) return null;
  const parts = unknown.filter((u) => !u.international).map((u) => u.name);
  if (unknown.some((u) => u.international)) parts.push("national-team competitions");
  return `The schedules for ${joinAnd(parts)} could not be loaded just now, so those matches may be missing.`;
}

/** Big leagues first within a day, so the list leads with matches most
 *  readers know. Same order as the homepage board. */
const PRIORITY = [
  "E0", "SP1", "D1", "I1", "F1", "UCL", "UEL", "UECL", "E1", "N1", "P1", "SC0", "T1", "B1",
  "D2", "SP2", "I2", "F2", "E2", "MLS", "BRA", "MEX", "ARG",
];
export function competitionRank(code: string | undefined): number {
  const i = PRIORITY.indexOf(code ?? "");
  return i === -1 ? PRIORITY.length : i;
}

/** Chances keyed "LEAGUE|home|away" on feed names. */
type ChanceIndex = Map<string, FixtureChances>;
const chanceKey = (league: string, home: string, away: string) => `${league}|${home}|${away}`;

/** The furthest ahead a list prices: the API's own cap. Fixtures further out
 *  are listed without numbers. */
const CHANCE_DAYS = 28;

async function chanceIndex(fixtures: ApiFixture[], now: number): Promise<ChanceIndex> {
  const leagues = new Set<string>();
  let furthest = now;
  for (const f of fixtures) {
    if (f.elo_only || f.predictable === false || !f.league) continue;
    leagues.add(f.league);
    furthest = Math.max(furthest, new Date(f.date as string).getTime());
  }
  // Two fixed windows, so the day pages share one cached read per league
  // (and the team pages another) instead of one per distinct horizon.
  const days = furthest - now <= 6 * 86_400_000 ? 7 : CHANCE_DAYS;
  const index: ChanceIndex = new Map();
  const reads = await Promise.all([...leagues].map((code) => serverLeagueChances(code, days)));
  for (const read of reads) {
    for (const c of read?.fixtures ?? []) index.set(chanceKey(c.league, c.home, c.away), c);
  }
  return index;
}

/** `index` is null while the chances are still on their way. */
function listed(f: ApiFixture, t: number, dateOnly: boolean, now: number, index: ChanceIndex | null): ListedFixture {
  const home = f.home_display || f.home;
  const away = f.away_display || f.away;
  let chances: ListedFixture["chances"] = null;
  let note: ListedFixture["note"];
  if (f.elo_only) note = "national-or-uefa";
  else if (f.predictable === false || !f.league) note = "preview-only";
  else if (!index) note = "loading";
  else {
    const c = index.get(chanceKey(f.league, f.home, f.away));
    if (c) chances = { home: c.p_home, draw: c.p_draw, away: c.p_away };
    else note = "unpriced";
  }
  return {
    slug: fixturePageSlug(f),
    t,
    dateOnly,
    dayLabel: relativeDay(t, now),
    league: f.league,
    competition: f.league_name as string,
    competitionSlug: competitionSlug(f.league_name as string),
    flag: f.flag,
    home,
    away,
    homeSlug: slugifyTeam(home),
    awaySlug: slugifyTeam(away),
    homeFeed: f.home,
    awayFeed: f.away,
    chances,
    note,
  };
}

/**
 * Every upcoming fixture that passes `keep`, with chances where there are
 * any. Filtered first, then priced: only the leagues of the fixtures that
 * will be shown are read, one /fixtures/chances/league call each (cached for
 * an hour; the API shares its cache with the match pages).
 *
 * With `chanceBudgetMs` the caller gets the fixtures without waiting longer
 * than that for the numbers, and `pending` for the rest. A league page used
 * to hold its whole response for them: with the API busy after a restart one
 * league took a median 15 s to price (24 Dec 2026), and tapping Premier League
 * on /predictions did nothing visible until it had.
 */
export async function listFixtures(
  keep: (f: ApiFixture, t: number) => boolean,
  now = Date.now(),
  chanceBudgetMs?: number,
): Promise<FixtureList> {
  const result = await serverAllFixturesWithStatus();
  const chosen = result.fixtures
    .filter((f) => f.league_name)
    .flatMap((f) => {
      const when = scheduleTime(f.date, now);
      return when?.upcoming && keep(f, when.t) ? [{ f, ...when }] : [];
    })
    .sort((a, b) => a.t - b.t || competitionRank(a.f.league) - competitionRank(b.f.league));
  const build = (index: ChanceIndex | null): FixtureList => ({
    fixtures: chosen.map(({ f, t, dateOnly }) => listed(f, t, dateOnly, now, index)),
    reachable: result.reachable,
    complete: result.reachable && result.failedLeagues.length === 0,
    unknown: result.unknownLeagues,
  });
  const chances = chanceIndex(chosen.map(({ f }) => f), now);
  if (chanceBudgetMs === undefined) return build(await chances);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), chanceBudgetMs); });
  const index = await Promise.race([chances, late]);
  clearTimeout(timer);
  return index ? build(index) : { ...build(null), pending: chances.then(build) };
}

export function dayFixtures(kind: DayKind, now = Date.now(), chanceBudgetMs?: number): Promise<FixtureList> {
  const days = daysFor(kind, now);
  return listFixtures((_, t) => days.includes(lagosDay(t)), now, chanceBudgetMs);
}

/** A team's upcoming fixtures, matched on the searched name's slug. */
export function teamFixtures(teamSlug: string, now = Date.now()): Promise<FixtureList> {
  return listFixtures(
    (f) => [f.home_display || f.home, f.away_display || f.away].some((n) => slugifyTeam(n) === teamSlug),
    now,
  );
}

/** Group by competition, competitions in priority order then by first
 *  kick-off. Used for one day's list, where "which league" is the question. */
export function byCompetition(list: ListedFixture[]): { name: string; slug: string; flag?: string; fixtures: ListedFixture[] }[] {
  const groups = new Map<string, { name: string; slug: string; flag?: string; fixtures: ListedFixture[] }>();
  for (const f of list) {
    const g = groups.get(f.competition) ?? { name: f.competition, slug: f.competitionSlug, flag: f.flag, fixtures: [] };
    g.fixtures.push(f);
    groups.set(f.competition, g);
  }
  const rankOf = (g: { fixtures: ListedFixture[] }) => competitionRank(g.fixtures[0].league);
  return [...groups.values()].sort((a, b) => rankOf(a) - rankOf(b) || a.fixtures[0].t - b.fixtures[0].t);
}

/** Group by Lagos day, in order. */
export function byDay(list: ListedFixture[]): { day: string; fixtures: ListedFixture[] }[] {
  const groups = new Map<string, ListedFixture[]>();
  for (const f of list) {
    const key = longDay(f.t);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  return [...groups.entries()].map(([day, fixtures]) => ({ day, fixtures }));
}

/** How many matches are still to kick off on each day page, every
 *  competition included: the homepage's links show these. Schedule only, no
 *  chances read. Null when the schedule cannot be read, so a dead feed never
 *  shows as "0 matches". */
export async function dayCounts(now = Date.now()): Promise<DayCounts | null> {
  const result = await serverAllFixturesWithStatus();
  if (!result.reachable) return null;
  const days = Object.fromEntries(DAY_PAGES.map((p) => [p.kind, daysFor(p.kind, now)])) as Record<DayKind, string[]>;
  const counts: DayCounts = { today: 0, tomorrow: 0, weekend: 0 };
  for (const f of result.fixtures) {
    const when = scheduleTime(f.date, now);
    if (!when?.upcoming || !f.league_name) continue;
    const day = lagosDay(when.t);
    for (const p of DAY_PAGES) if (days[p.kind].includes(day)) counts[p.kind] += 1;
  }
  return counts;
}
