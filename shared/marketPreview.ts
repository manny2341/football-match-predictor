/**
 * What a free reader sees in place of the paid market grid: each market's
 * name, one plain line on what it means, and its selections with the chance
 * hidden. Shared by the website and the app so both explain the same markets
 * in the same words.
 *
 * No numbers. The API sends a free reader no market chances, and the preview
 * shows "••%" rather than a blurred figure, so there is nothing to uncover.
 * The selections are the ones the paid grid really lists (web
 * components/predict/Predictor.tsx MarketGrid, mobile app/predict.tsx).
 */

export interface PreviewMarket {
  title: string;
  explain: string;
  options: string[];
  /** Shown after the options, e.g. "+ 5 more lines". */
  more?: string;
}

export function lockedMarketPreview(home: string, away: string): PreviewMarket[] {
  const H = home || "Home";
  const A = away || "Away";
  return [
    {
      title: "Both teams to score (GG / NG)",
      explain: "Will each side score at least once?",
      options: ["Yes (GG)", "No (NG)"],
    },
    {
      title: "Total goals — Over/Under",
      explain: "Over 2.5 means three or more goals in the match; Under 2.5 means two or fewer.",
      options: ["Over 2.5", "Under 2.5"],
      more: "+ lines from 0.5 to 5.5",
    },
    {
      title: "Half-time result (HT 1X2)",
      explain: "Who is ahead at the break.",
      options: [`${H} (1)`, "Draw (X)", `${A} (2)`],
    },
    {
      title: "Result & goals combos",
      explain: `One selection on the result and goals together: "1 & GG" means ${H} win and both teams score.`,
      options: [`${H} & GG (1 & GG)`, `Draw or ${A} & Over 1.5 (X2 & Over 1.5)`],
      more: "+ more combinations",
    },
    {
      title: "Team goals",
      explain: `How many goals one side scores: "${H} Over 1.5" means ${H} score two or more.`,
      options: [`${H} Over 1.5`, `${H} Under 1.5`],
      more: `+ more lines, and the same for ${A}`,
    },
    {
      title: "First team to score",
      explain: "Which side scores the opening goal, or no goal at all.",
      options: [H, "None", A],
    },
    {
      title: "Asian handicap",
      explain: `A half-goal start: "${H} +0.5" wins if ${H} win or draw; "${H} −0.5" only if they win.`,
      options: [`${H} −0.5`, `${H} +0.5`],
      more: "+ more lines",
    },
    {
      title: "Winning margin",
      explain: "Who wins, and by how many goals.",
      options: [`${H} by 1`, `${H} by 2`, `${H} by 3+`],
      more: `+ ${A} by 1, 2, 3+`,
    },
    {
      title: "Clean sheet",
      explain: "Does a side keep the other off the scoresheet?",
      options: [`${H} clean sheet`, `${A} clean sheet`],
    },
  ];
}

/** The hidden chance shown in each selection. */
export const HIDDEN_CHANCE = "••%";
