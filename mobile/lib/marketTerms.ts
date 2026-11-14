export {
  bookmakerMarketLabel,
  bookmakerSelectionLabel,
  describePick,
} from "../../shared/markets";

import { bookmakerMarketLabel, describePick } from "../../shared/markets";

export function displayPickTerms(pick: {
  pick_label?: string; home: string; away: string; market?: string;
  selection?: string; pick_team?: string;
}): { selection: string; market: string } {
  const decoded = describePick(pick.pick_label || "", pick.home, pick.away);
  return {
    market: decoded.market || bookmakerMarketLabel(pick.market),
    selection: decoded.market
      ? decoded.selection
      : pick.selection || (pick.pick_team ? `${pick.pick_team} to win` : "Selection"),
  };
}
