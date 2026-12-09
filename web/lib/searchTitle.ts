/**
 * Search-result titles that fit.
 *
 * 9 Dec 2026: 663 of 734 upcoming match pages had titles over 60 characters
 * (median 68, longest 110, with the " · BankerAI" suffix), and Google was
 * rewriting them. "Rayo Vallecano vs Athletic Bilbao Prediction (9 Dec):
 * Athletic Bilbao 43% · BankerAI" (84) showed as "Rayo Vallecano vs Athletic
 * Bilbao Prediction - BankerAI", so the date and the model's lean, added to
 * these titles for clicks, never reached a results page. Match searches sat
 * at positions 8-15 with 0.8% CTR over the 28 days to 7 Dec.
 *
 * So these pages give an ordered list of titles, richest first, and use the
 * first that fits. The brand suffix is dropped (an absolute title): Google
 * prints the site name beside every result already.
 */
export const SEARCH_TITLE_MAX = 60;

/** The first candidate that fits, else the shortest one. */
export function fitTitle(candidates: string[], max = SEARCH_TITLE_MAX): string {
  const list = candidates.filter(Boolean);
  const fits = list.find((t) => t.length <= max);
  if (fits) return fits;
  return list.reduce((a, b) => (b.length < a.length ? b : a));
}

export interface Chances3 { home: number; draw: number; away: number }

function pct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

/**
 * The model's most likely outcome, long and short: "Athletic Bilbao 43%" and
 * "Away win 43%". The short form keeps the lean in the title when the long
 * team names leave no room for it.
 */
export function leanPhrases(c: Chances3, home: string, away: string): { long: string; short: string } {
  const rows: [string, string, number][] = [
    [home, "Home win", c.home], ["Draw", "Draw", c.draw], [away, "Away win", c.away],
  ];
  const [long, short, p] = rows.reduce((a, b) => (b[2] > a[2] ? b : a));
  return { long: `${long} ${pct(p)}`, short: `${short} ${pct(p)}` };
}
