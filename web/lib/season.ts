export type SeasonStatus = "in_season" | "off_season";

// European domestic top flights that break in summer (May–July, resume Aug).
// Nordic (SWE/NOR), Americas (MLS/BRA/MEX/ARG), Asia (JPN), and UEFA qualifiers
// all run through the European off-season, so they stay "in_season".
const EURO_OFF_SEASON_CODES = new Set([
  "E0", "E1", "D1", "I1", "SP1", "F1", "N1", "P1", "B1", "SC0",
  "T1", "POL", "SWZ", "AUT", "DNK",
]);
const EURO_OFF_MONTHS = new Set([5, 6, 7]); // May, June, July (UTC)

export function seasonStatus(code: string, date: Date = new Date()): SeasonStatus {
  const month = date.getUTCMonth() + 1;
  if (EURO_OFF_SEASON_CODES.has(code) && EURO_OFF_MONTHS.has(month)) return "off_season";
  return "in_season";
}

export function seasonResumeLabel(code: string): string | null {
  return EURO_OFF_SEASON_CODES.has(code) ? "Aug" : null;
}
