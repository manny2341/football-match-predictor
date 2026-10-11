import { bookmakerMarketLabel } from "@/lib/marketTerms";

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

  if (l === "H") return { selection: `${home} to win (1)`, market: "Full-time result (1X2)" };
  if (l === "A") return { selection: `${away} to win (2)`, market: "Full-time result (1X2)" };
  if (l === "D") return { selection: "Draw (X)", market: "Full-time result (1X2)" };

  if (l === "1X") return { selection: `${home} or Draw (1X)`, market: "Double chance (1X / 12 / X2)" };
  if (l === "X2") return { selection: `Draw or ${away} (X2)`, market: "Double chance (1X / 12 / X2)" };
  if (l === "12") return { selection: "No draw — either team wins (12)", market: "Double chance (1X / 12 / X2)" };

  if (l === "DNB_H" || l === "DNBH") return { selection: `${home} — stake returned on draw`, market: "Draw no bet (DNB / 2Way)" };
  if (l === "DNB_A" || l === "DNBA") return { selection: `${away} — stake returned on draw`, market: "Draw no bet (DNB / 2Way)" };

  if (l === "BTTS_Y" || l === "BTTSY") return { selection: "Yes (GG)", market: "Both teams to score (BTTS / GG–NG)" };
  if (l === "BTTS_N" || l === "BTTSN") return { selection: "No (NG)", market: "Both teams to score (BTTS / GG–NG)" };

  if (l.startsWith("AH_")) {
    const side = l[3];
    const line = l.slice(4);
    const team = side === "H" ? home : away;
    const signed = line.startsWith("+") || line.startsWith("-") ? line : `+${line}`;
    return { selection: `${team} (${signed})`, market: "Asian handicap" };
  }

  if (/^[OU]\d/.test(l)) {
    const n = l.slice(1);
    return {
      selection: `${l[0] === "O" ? "Over" : "Under"} ${n} goals`,
      market: "Total goals (Over/Under)",
    };
  }

  if (l.startsWith("CS_")) {
    return { selection: l.slice(3).replace("-", "–"), market: "Correct score" };
  }

  return { selection: label, market: "" };
}

export function displayPickTerms(pick: {
  pick_label?: string;
  home: string;
  away: string;
  market?: string;
  selection?: string;
  pick_team?: string;
}): { selection: string; market: string } {
  const decoded = describePick(pick.pick_label || "", pick.home, pick.away);
  return {
    market: decoded.market || bookmakerMarketLabel(pick.market),
    selection: decoded.market
      ? decoded.selection
      : pick.selection || (pick.pick_team ? `${pick.pick_team} to win` : "Selection"),
  };
}
