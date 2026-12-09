/**
 * Written preview for a match page, built only from the numbers on the page.
 *
 * Search Console, 16 Nov 2026: 142 pages "crawled, currently not indexed",
 * most of them match pages that were the same ~440-word template with the
 * names swapped. This turns each page's own data (the model's home, draw
 * and away chances, both teams' recent form and the head-to-head record)
 * into prose that differs from page to page. Goals and scorelines are
 * deliberately absent: public match pages carry 1X2 only
 * (tests/test_fixture_pages_seo.py).
 *
 * Rules: every sentence states a number we hold. Nothing is guessed or
 * dressed up: no "in-form", "must-win" or "banker" claims, no injuries we do
 * not have, and the uncertainty is stated beside the favourite. Pure: no
 * fetching, so the page decides what data exists and this only words it.
 */

export interface PreviewChances {
  p_home: number; p_draw: number; p_away: number;
}
export interface PreviewForm {
  record?: { W: number; D: number; L: number };
  goals_for?: number; goals_against?: number;
  matches?: { date: string; opponent: string; venue: "H" | "A"; score: string; result: "W" | "D" | "L" }[];
}
export interface PreviewH2H {
  total: number; home_team_wins: number; away_team_wins: number; draws: number;
  avg_goals?: number; btts_pct?: number;
  meetings?: { date: string; home: string; away: string; score: string }[];
}
export interface PreviewInput {
  home: string; away: string;
  leagueName?: string;
  /** ISO kickoff; a 10-character value is a date with no confirmed time. */
  kickoff?: string | null;
  chances?: PreviewChances | null;
  homeForm?: PreviewForm | null;
  awayForm?: PreviewForm | null;
  h2h?: PreviewH2H | null;
}
export interface MatchPreview {
  paragraphs: string[];
  faq: { q: string; a: string }[];
}

const pct = (p: number) => `${Math.round(p * 100)}%`;
const odds = (p: number) => (p > 0 ? (1 / p).toFixed(2) : "–");
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const dash = (score: string) => score.replace("-", "–");
/** "2026-02-11" -> "11 February 2026"; anything else is shown as given. */
function longDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}/.test(iso) && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : iso;
}

function when(kickoff?: string | null): string {
  if (!kickoff) return "";
  const dateOnly = kickoff.length === 10;
  const d = new Date(dateOnly ? `${kickoff}T12:00:00Z` : kickoff);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", timeZone: dateOnly ? "UTC" : "Africa/Lagos",
  });
  if (dateOnly) return ` on ${day}`;
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
  return ` on ${day}, kicking off at ${time} Lagos time`;
}

function modelSentences(i: PreviewInput, c: PreviewChances): string[] {
  const rows: [string, number][] = [[i.home, c.p_home], ["a draw", c.p_draw], [i.away, c.p_away]];
  const [label, top] = rows.reduce((a, b) => (b[1] > a[1] ? b : a));
  const out: string[] = [];
  if (label === "a draw") {
    out.push(`BankerAI's model rates a draw as the single most likely result at ${pct(c.p_draw)}, `
      + `with ${i.home} on ${pct(c.p_home)} and ${i.away} on ${pct(c.p_away)}.`);
  } else if (top < 0.45) {
    out.push(`BankerAI's model sees a close match: ${i.home} ${pct(c.p_home)}, draw ${pct(c.p_draw)}, `
      + `${i.away} ${pct(c.p_away)}. No result is above ${pct(top)}.`);
  } else {
    const other = label === i.home ? [i.away, c.p_away] as const : [i.home, c.p_home] as const;
    out.push(`BankerAI's model makes ${label} the favourite with a ${pct(top)} chance of winning. `
      + `${other[0]} win ${pct(other[1])} of the time and the draw ${pct(c.p_draw)}.`);
    const misses = Math.round((1 - top) * 10);
    if (misses >= 1) {
      out.push(`Even so, a ${pct(top)} favourite fails to win about ${misses} times in 10.`);
    }
  }
  out.push(`As fair odds (1 ÷ probability) that is ${odds(c.p_home)} ${i.home}, ${odds(c.p_draw)} the draw `
    + `and ${odds(c.p_away)} ${i.away}.`);
  return out;
}

function formSentence(team: string, f?: PreviewForm | null): string | null {
  const r = f?.record;
  if (!r) return null;
  const played = r.W + r.D + r.L;
  if (!played) return null;
  let s = `${team} have won ${r.W}, drawn ${r.D} and lost ${r.L} of their last ${n(played, "league game", "league games")}`;
  if (typeof f?.goals_for === "number" && typeof f?.goals_against === "number") {
    s += `, scoring ${f.goals_for} and conceding ${f.goals_against}`;
  }
  s += ".";
  const last = f?.matches?.[0];
  if (last) {
    const verb = last.result === "W" ? "won" : last.result === "L" ? "lost" : "drew";
    s += ` Most recently they ${verb} ${dash(last.score)} ${last.venue === "H" ? "at home to" : "away to"} ${last.opponent}.`;
  }
  return s;
}

function h2hSentences(i: PreviewInput, h?: PreviewH2H | null): string[] {
  if (!h) return [];
  if (!h.total) return [`${i.home} and ${i.away} have no previous meeting in our records.`];
  const out = [
    `In ${n(h.total, "meeting", "meetings")} in our records, ${i.home} have won ${h.home_team_wins}, `
    + `${i.away} ${h.away_team_wins}, and ${h.draws ? `${n(h.draws, "game", "games")} ended` : "none ended"} level.`,
  ];
  const m = h.meetings?.[0];
  if (h.total === 1) {
    if (m) out.push(`That game, on ${longDate(m.date)}, finished ${m.home} ${dash(m.score)} ${m.away}.`);
    return out;
  }
  if (typeof h.avg_goals === "number") {
    out.push(`Those games averaged ${h.avg_goals.toFixed(1)} goals`
      + (typeof h.btts_pct === "number" ? ` and both teams scored in ${Math.round(h.btts_pct)}% of them.` : "."));
  }
  if (m) out.push(`The most recent, on ${longDate(m.date)}, finished ${m.home} ${dash(m.score)} ${m.away}.`);
  return out;
}

/**
 * "the Premier League" but "La Liga", "Serie A", "MLS": the preview read "in
 * the La Liga" on every Spanish page. Competitions named without an article
 * in English, plus qualifying rounds, take none.
 */
const NO_ARTICLE = /^(La Liga|Liga MX|Liga |Ligue |Serie |Bundesliga|2\. Bundesliga|Eredivisie|Primeira Liga|Segunda División|Allsvenskan|Eliteserien|Ekstraklasa|Veikkausliiga|SuperLiga|MLS|Brasileirão)|Qualifying/;

export function competitionPhrase(name: string): string {
  return NO_ARTICLE.test(name) ? name : `the ${name}`;
}

export function buildMatchPreview(i: PreviewInput): MatchPreview {
  const paragraphs: string[] = [];
  paragraphs.push(`${i.home} host ${i.away}${i.leagueName ? ` in ${competitionPhrase(i.leagueName)}` : ""}${when(i.kickoff)}.`);
  if (i.chances) paragraphs.push(modelSentences(i, i.chances).join(" "));
  const form = [formSentence(i.home, i.homeForm), formSentence(i.away, i.awayForm)].filter(Boolean) as string[];
  if (form.length) paragraphs.push(form.join(" "));
  const h2h = h2hSentences(i, i.h2h);
  if (h2h.length) paragraphs.push(h2h.join(" "));

  const faq: MatchPreview["faq"] = [];
  if (i.chances) {
    const c = i.chances;
    const rows: [string, number][] = [[i.home, c.p_home], ["A draw", c.p_draw], [i.away, c.p_away]];
    const [label, top] = rows.reduce((a, b) => (b[1] > a[1] ? b : a));
    faq.push({
      q: `Who will win ${i.home} vs ${i.away}?`,
      a: `No one can know for certain. BankerAI's model rates ${label === "A draw" ? "a draw" : label} as the most `
        + `likely result at ${pct(top)}: ${i.home} ${pct(c.p_home)}, draw ${pct(c.p_draw)}, ${i.away} ${pct(c.p_away)}.`,
    });
  }
  if (i.h2h && i.h2h.total) {
    faq.push({
      q: `What is the head-to-head record between ${i.home} and ${i.away}?`,
      a: `${n(i.h2h.total, "meeting", "meetings")} in our records: ${i.home} ${n(i.h2h.home_team_wins, "win", "wins")}, `
        + `${i.away} ${n(i.h2h.away_team_wins, "win", "wins")}, ${n(i.h2h.draws, "draw", "draws")}.`,
    });
  }
  faq.push({
    q: `Where can I see the ${i.home} vs ${i.away} result?`,
    a: "On this page. After full time it shows the final score and, if BankerAI published a pick on the match, "
      + "that pick graded as won or lost.",
  });
  return { paragraphs, faq };
}
