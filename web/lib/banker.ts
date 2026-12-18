import { describePick } from "@/lib/pickLabel";
import type { BankerPick } from "@/lib/serverApi";

/**
 * A banker's selection in words. Most rows arrive worded ("Lazio or Draw",
 * "Under 3.5 goals"), but some arrive as the raw pick code: the banker of
 * 17 Dec 2026 read "H" on /banker-of-the-day. describePick decodes the codes
 * and returns anything else unchanged.
 */
export function bankerSelection(b: Pick<BankerPick, "selection" | "home_display" | "away_display">): string {
  return describePick(b.selection, b.home_display, b.away_display).selection;
}

export function bankerPct(p: number | null): string {
  return typeof p === "number" ? `${Math.round(p * 100)}%` : "";
}
