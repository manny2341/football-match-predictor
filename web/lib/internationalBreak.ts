import { serverAllFixtures, type ApiFixture } from "@/lib/serverApi";
import { fixturePageSlug } from "@/lib/fixtureSlug";
import { decisionHref } from "@/lib/decision";
import { UEFA_COMPETITIONS } from "@/lib/competitions";

/**
 * What to tell a visitor during an international break.
 *
 * On 12 Nov 2026 the owner asked why the site showed "no games" while the
 * Nations League and AFCON qualifiers were on. There were no league fixtures
 * that day, and national-team picks are withheld from AI Picks while their
 * model is under validation (club/international.py
 * international_model_status, paused since 6 Oct 2026). The picks page said
 * "Today (0)" and the homepage started at tomorrow's single match, with no
 * word on why, which reads as a broken site.
 *
 * This finds the national-team games in the next two days (Lagos time) and
 * the next day league football is back. It publishes no number: these games
 * get no chances here and no pick, only a link to their match page and to the
 * Match Predictor, which rates them with its own "under review" warning.
 *
 * Shown only when it is actually a break: national-team games are on and
 * there are at most a handful of league fixtures in the same two days.
 */

export interface BreakGame {
  slug: string;
  competition: string;
  flag?: string;
  home: string;
  away: string;
  dayLabel: string;
  time: string;
  predictorHref: string;
}

export interface InternationalBreak {
  games: BreakGame[];
  /** Total national-team games in the window; games is capped. */
  total: number;
  /** The next day with league fixtures, and how many. */
  leagueReturns: { dayLabel: string; count: number } | null;
}

const LAGOS = "Africa/Lagos";
/** UEFA club competitions are elo_only too, but they are not a break. */
const CLUB_ELO_ONLY = UEFA_COMPETITIONS;
const MAX_GAMES = 8;
/** "A break" means the league programme is close to empty, not just thin. */
const MAX_LEAGUE_FIXTURES = 3;

function lagosDay(t: number): string {
  return new Date(t).toLocaleDateString("en-CA", { timeZone: LAGOS });
}

function dayLabel(t: number, now: number): string {
  const day = lagosDay(t);
  if (day === lagosDay(now)) return "Today";
  if (day === lagosDay(now + 86_400_000)) return "Tomorrow";
  return new Date(t).toLocaleDateString("en-NG", {
    weekday: "long", day: "numeric", month: "long", timeZone: LAGOS,
  });
}

const time = (t: number) =>
  new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: LAGOS });

const isNational = (f: ApiFixture) => !!f.elo_only && !CLUB_ELO_ONLY.has(f.league ?? "");
const isLeague = (f: ApiFixture) => !f.elo_only && f.predictable !== false;
const involvesNigeria = (f: ApiFixture) => [f.home, f.away].some((n) => /nigeria/i.test(n));

export function buildInternationalBreak(fixtures: ApiFixture[], now = Date.now()): InternationalBreak | null {
  const today = lagosDay(now);
  const tomorrow = lagosDay(now + 86_400_000);
  const upcoming = fixtures
    .map((f) => ({ f, t: f.date ? new Date(f.date).getTime() : NaN }))
    .filter(({ t }) => Number.isFinite(t) && t > now);
  const inWindow = upcoming.filter(({ t }) => [today, tomorrow].includes(lagosDay(t)));

  const national = inWindow.filter(({ f }) => isNational(f) && f.league_name);
  const leagueSoon = inWindow.filter(({ f }) => isLeague(f));
  if (!national.length || leagueSoon.length > MAX_LEAGUE_FIXTURES) return null;

  // Nigeria first (the audience), then kick-off order.
  national.sort((a, b) => Number(involvesNigeria(b.f)) - Number(involvesNigeria(a.f)) || a.t - b.t);
  const games = national.slice(0, MAX_GAMES).map(({ f, t }) => ({
    slug: fixturePageSlug(f),
    competition: f.league_name as string,
    flag: f.flag,
    home: f.home_display || f.home,
    away: f.away_display || f.away,
    dayLabel: dayLabel(t, now),
    time: time(t),
    predictorHref: decisionHref("/predict", {
      league: f.league as string, leagueName: f.league_name, date: f.date ?? undefined,
      home: f.home, away: f.away, source: "predictor",
    }),
  }));

  // The next day with league football after the window, or inside it if the
  // one or two league games there are all there is.
  const league = upcoming.filter(({ f }) => isLeague(f)).sort((a, b) => a.t - b.t);
  const busiest = league.find(({ t }) => {
    const day = lagosDay(t);
    return league.filter((x) => lagosDay(x.t) === day).length > MAX_LEAGUE_FIXTURES;
  }) ?? league[0];
  const leagueReturns = busiest
    ? {
        dayLabel: dayLabel(busiest.t, now),
        count: league.filter((x) => lagosDay(x.t) === lagosDay(busiest.t)).length,
      }
    : null;

  return { games, total: national.length, leagueReturns };
}

export async function internationalBreak(now = Date.now()): Promise<InternationalBreak | null> {
  try {
    return buildInternationalBreak(await serverAllFixtures(), now);
  } catch {
    return null;
  }
}
