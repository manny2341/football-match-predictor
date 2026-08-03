/**
 * Human-readable description of a pick_label.
 *
 * The Track Record showed `pick_team` alone, so a Draw No Bet on Krasnodar
 * rendered as just "Krasnodar" — indistinguishable from a straight win bet.
 * That is how a grading bug on DNB and Asian handicap went unnoticed: the
 * market being graded was never on screen, so a "wrong" result on an
 * apparent home win looked like the model erring rather than the grader.
 *
 * Mirrors the families `_decide_correct` in nigeria/refresh.py grades. Any
 * label it can't decode falls back to the raw string rather than guessing —
 * an unknown market shown verbatim is honest; a wrong description isn't.
 */
export function describePick(label: string, home: string, away: string): {
  selection: string;
  market: string;
} {
  const l = (label || "").toUpperCase().trim();

  if (l === "H") return { selection: home, market: "Match result" };
  if (l === "A") return { selection: away, market: "Match result" };
  if (l === "D") return { selection: "Draw", market: "Match result" };

  if (l === "1X") return { selection: `${home} or Draw`, market: "Double chance" };
  if (l === "X2") return { selection: `${away} or Draw`, market: "Double chance" };
  if (l === "12") return { selection: "Either team", market: "Double chance" };

  if (l === "DNB_H" || l === "DNBH") return { selection: home, market: "Draw no bet" };
  if (l === "DNB_A" || l === "DNBA") return { selection: away, market: "Draw no bet" };

  if (l === "BTTS_Y" || l === "BTTSY") return { selection: "Yes", market: "Both teams to score" };
  if (l === "BTTS_N" || l === "BTTSN") return { selection: "No", market: "Both teams to score" };

  if (l.startsWith("AH_")) {
    const side = l[3];
    const line = l.slice(4);
    const team = side === "H" ? home : away;
    const signed = line.startsWith("+") || line.startsWith("-") ? line : `+${line}`;
    return { selection: `${team} ${signed}`, market: "Asian handicap" };
  }

  if (/^[OU]\d/.test(l)) {
    const n = l.slice(1);
    return {
      selection: `${l[0] === "O" ? "Over" : "Under"} ${n}`,
      market: "Total goals",
    };
  }

  if (l.startsWith("CS_")) {
    return { selection: l.slice(3).replace("-", "–"), market: "Correct score" };
  }

  return { selection: label, market: "" };
}
