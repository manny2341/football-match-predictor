/**
 * How two teams compare in their league table. Shared so the website's Match
 * Predictor and the app describe the same table in the same words.
 */
export interface LeagueRow {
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

/** Where the two sides of a match stand in their league table. */
export interface TableComparison {
  home: LeagueRow | null;
  away: LeagueRow | null;
  /** The gap in one sentence, or which team the table does not hold. */
  summary: string;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function compareInTable(table: LeagueRow[], home: string, away: string): TableComparison {
  // Table and fixtures share the football-data club names, so this is an exact
  // match. A name that is absent (a promoted club before its first game) is
  // said to be absent rather than matched to something similar.
  const h = table.find((row) => row.team === home) ?? null;
  const a = table.find((row) => row.team === away) ?? null;
  if (!h || !a) {
    const missing = [!h && home, !a && away].filter(Boolean).join(" and ");
    return { home: h, away: a, summary: `${missing} are not in this table.` };
  }
  const [upper, lower] = h.position < a.position ? [h, a] : [a, h];
  const places = count(lower.position - upper.position, "place");
  const points = upper.points - lower.points;
  return {
    home: h,
    away: a,
    summary: points === 0
      ? `${upper.team} are ${places} above ${lower.team}, level on points.`
      : `${upper.team} are ${places} and ${count(points, "point")} above ${lower.team}.`,
  };
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;

/** The rows of the comparison, top to bottom. Form is drawn by each surface. */
export const COMPARISON_ROWS: { label: string; value: (row: LeagueRow) => string }[] = [
  { label: "Position", value: (r) => ordinal(r.position) },
  { label: "Points", value: (r) => String(r.points) },
  { label: "Played", value: (r) => String(r.played) },
  { label: "Won–drawn–lost", value: (r) => `${r.won}–${r.drawn}–${r.lost}` },
  { label: "Goals for–against", value: (r) => `${r.goals_for}–${r.goals_against}` },
  { label: "Goal difference", value: (r) => signed(r.goal_difference) },
];
export const FORM_LABEL = "Last five, newest last";

/** Club competitions whose two sides usually come from different leagues. */
export const EUROPEAN_COMPETITIONS: ReadonlySet<string> = new Set(["UCL", "UEL", "UECL"]);

/** One club's row in its own league, from GET /teams/domestic-tables. */
export interface DomesticPosition {
  league: string;
  name: string;
  season: string;
  /** Date of the newest result counted, YYYY-MM-DD. */
  updated: string;
  teams: number;
  row: LeagueRow;
}
/** A side is null when no current table holds the club. */
export interface DomesticTables { home: DomesticPosition | null; away: DomesticPosition | null }

const NO_ARTICLE = /^(La|Ligue|Serie|Liga)\b/;

/** Two separate statements: places in different leagues are not a ranking. */
export function describeDomestic(home: string, away: string, tables: DomesticTables): string {
  const one = (team: string, side: DomesticPosition | null) => side
    ? `${team} are ${ordinal(side.row.position)} of ${side.teams} in ${NO_ARTICLE.test(side.name) ? "" : "the "}${side.name}.`
    : `We have no current league table for ${team}.`;
  return `${one(home, tables.home)} ${one(away, tables.away)}`;
}

export const DOMESTIC_NOTE =
  "Each club is shown in its own league. Leagues differ in strength, so the same position does not mean the same level. "
  + "League position is not an input to the prediction.";
