import { serverAllFixtures, serverFixtureChances, type ApiFixture } from "@/lib/serverApi";
import { fixturePageSlug, competitionSlug } from "@/lib/fixtureSlug";

/**
 * The homepage's prediction board: the next matches with the model's
 * home/draw/away chances, in the server-rendered HTML.
 *
 * A phone visitor used to land on a paragraph of marketing ("Got a match in
 * mind?") and reach the first fixture only after the hero, a pick card, the
 * record strip and "How it works". A football prediction site is expected to
 * open on matches and numbers. These are the same 1X2 chances the public
 * match pages show (owner-approved 9 Nov 2026): model estimates, not
 * published picks, and nothing tier-gated.
 *
 * Built at ISR time (the homepage revalidates every 60s, the underlying
 * fixture and chances reads are cached for an hour), so visitors never wait
 * on it. Any failure yields an empty board and the section is not rendered.
 */

export interface BoardRow {
  slug: string;
  date: string;
  league: string;
  leagueName: string;
  leagueSlug: string;
  flag?: string;
  home: string;
  away: string;
  pHome: number;
  pDraw: number;
  pAway: number;
  /** "Today", "Tomorrow" or "Saturday 21 November", in Lagos time. Worked
   *  out here, on the server, so the client never re-derives it and
   *  disagrees with the HTML across midnight. */
  dayLabel: string;
  /** Kick-off, "15:00", Lagos time. */
  time: string;
}

const LAGOS = "Africa/Lagos";

function lagosDay(t: number): string {
  return new Date(t).toLocaleDateString("en-CA", { timeZone: LAGOS });
}

function dayLabel(date: string, now: number): string {
  const day = lagosDay(new Date(date).getTime());
  if (day === lagosDay(now)) return "Today";
  if (day === lagosDay(now + 86_400_000)) return "Tomorrow";
  return new Date(date).toLocaleDateString("en-NG", {
    weekday: "long", day: "numeric", month: "long", timeZone: LAGOS,
  });
}

/** Big leagues first, so the board leads with matches most visitors know. */
const PRIORITY = [
  "E0", "SP1", "D1", "I1", "F1", "E1", "N1", "P1", "SC0", "T1", "B1",
  "D2", "SP2", "I2", "F2", "E2", "MLS", "BRA", "MEX", "ARG",
];

const WINDOW_HOURS = 48;
const CANDIDATES = 28;
/** Phones only, and the list links to every match: eight keep the pick and
 *  the record within reach. */
export const BOARD_SIZE = 8;

function rank(code: string | undefined): number {
  const i = PRIORITY.indexOf(code ?? "");
  return i === -1 ? PRIORITY.length : i;
}

export async function predictionBoard(now = Date.now()): Promise<BoardRow[]> {
  let fixtures: ApiFixture[];
  try {
    fixtures = await serverAllFixtures();
  } catch {
    return [];
  }
  const upcoming = fixtures.filter((f) => {
    const t = f.date ? new Date(f.date).getTime() : NaN;
    // Elo-only competitions (UEFA, internationals) have no chances to show.
    return Number.isFinite(t) && t > now && f.predictable !== false && !f.elo_only
      && f.league && f.league_name;
  });
  const soon = upcoming.filter((f) => new Date(f.date as string).getTime() <= now + WINDOW_HOURS * 3_600_000);
  // An international break can empty the next two days; then show the
  // soonest matches rather than nothing.
  const byDate = (a: ApiFixture, b: ApiFixture) => String(a.date).localeCompare(String(b.date));
  const byLeague = (a: ApiFixture, b: ApiFixture) => rank(a.league) - rank(b.league) || byDate(a, b);
  // Inside the window, lead with the big leagues. In the fallback the next
  // fixtures may be a fortnight out, so the soonest come first instead.
  const pool = (soon.length >= 6 ? soon.sort(byLeague) : upcoming.sort(byDate))
    .slice(0, CANDIDATES);

  const priced = await Promise.all(pool.map(async (f) => {
    const c = await serverFixtureChances(f.league as string, f.home, f.away);
    if (!c) return null;
    const row: BoardRow = {
      slug: fixturePageSlug(f),
      date: f.date as string,
      league: f.league as string,
      leagueName: f.league_name as string,
      leagueSlug: competitionSlug(f.league_name as string),
      flag: f.flag,
      home: f.home_display || f.home,
      away: f.away_display || f.away,
      pHome: c.p_home,
      pDraw: c.p_draw,
      pAway: c.p_away,
      dayLabel: dayLabel(f.date as string, now),
      time: new Date(f.date as string).toLocaleTimeString("en-GB", {
        hour: "2-digit", minute: "2-digit", timeZone: LAGOS,
      }),
    };
    return row;
  }));

  return priced
    .filter((r): r is BoardRow => r !== null)
    .slice(0, BOARD_SIZE)
    .sort((a, b) => a.date.localeCompare(b.date) || rank(a.league) - rank(b.league));
}
