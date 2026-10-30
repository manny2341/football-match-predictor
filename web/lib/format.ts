import { parsePickDate } from "@/lib/api";
/**
 * Currency + number formatting helpers.
 *
 * `formatNaira` — compact ₦12.5k / ₦1.2m so bankroll numbers stay readable.
 * `formatOdds`  — 2-dp odds without trailing zeros (2.10 not 2.100).
 * `formatPct`   — 0-100 with % sign.
 * `formatCount` — 1.2k, 3.4m style short counts.
 */

const NAIRA = "₦";

export function formatNaira(value: number, compact = true): string {
  if (!Number.isFinite(value)) return `${NAIRA}0`;
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";

  if (!compact || abs < 1000) {
    return `${sign}${NAIRA}${Math.round(abs).toLocaleString("en-NG")}`;
  }
  if (abs < 1_000_000) {
    return `${sign}${NAIRA}${trim(abs / 1000, 1)}k`;
  }
  if (abs < 1_000_000_000) {
    return `${sign}${NAIRA}${trim(abs / 1_000_000, 2)}m`;
  }
  return `${sign}${NAIRA}${trim(abs / 1_000_000_000, 2)}b`;
}

export function formatOdds(odds: number | null | undefined, digits = 2): string {
  if (odds == null || !Number.isFinite(odds)) return "–";
  return odds.toFixed(digits);
}

export function formatPct(prob: number, digits = 0): string {
  if (!Number.isFinite(prob)) return "–";
  const pct = prob > 1 ? prob : prob * 100;
  return `${pct.toFixed(digits)}%`;
}

export function formatCount(n: number, compact = true): string {
  if (!Number.isFinite(n)) return "0";
  const abs = Math.abs(n);
  if (!compact || abs < 1000) return n.toLocaleString("en-NG");
  if (abs < 1_000_000)        return `${trim(n / 1000, 1)}k`;
  if (abs < 1_000_000_000)    return `${trim(n / 1_000_000, 2)}m`;
  return `${trim(n / 1_000_000_000, 2)}b`;
}

export function formatDelta(pnl: number): { text: string; positive: boolean } {
  const positive = pnl >= 0;
  const sign = positive ? "+" : "-";
  return { text: `${sign}${formatNaira(Math.abs(pnl))}`, positive };
}

function trim(x: number, digits: number): string {
  const s = x.toFixed(digits);
  return s.replace(/\.?0+$/, "");
}

/** Possible date-filter options for the picks + accumulator pages. */
export type FixtureDateFilter = "today" | "tomorrow" | "weekend" | "all";

/** Test whether an ISO fixture date matches a filter (local timezone). Rows
 *  with no date (null / undefined) are excluded from every non-`all` filter. */
export function matchesFixtureDateFilter(
  iso: string | null | undefined,
  filter: FixtureDateFilter,
): boolean {
  if (filter === "all") return true;
  if (!iso) return false;
  // Same naive-string trap as dropKickedOff: the API sends UTC without a
  // designator, and new Date() would read it as local. At UTC+1 a midnight
  // fixture shifted to the previous day, so "Today" counted it as yesterday.
  const { t } = parsePickDate(iso);
  const d = new Date(t);
  if (isNaN(d.getTime())) return false;
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((day(d) - day(now)) / 86400000);
  if (filter === "today")    return diffDays === 0;
  if (filter === "tomorrow") return diffDays === 1;
  if (filter === "weekend") {
    // "Weekend" = the next upcoming Saturday + Sunday. If it's already Sat
    // or Sun, the current weekend still counts.
    const dow = now.getDay();  // 0 = Sun, 6 = Sat
    const daysUntilSat = dow === 6 ? 0 : dow === 0 ? 6 : 6 - dow;
    return diffDays === daysUntilSat || diffDays === daysUntilSat + 1;
  }
  return false;
}

/** Format an ISO fixture date into a compact "Today", "Tomorrow" or "Sat 2 Aug"
 *  style badge, in the user's local timezone. Used on picks + accumulator cards
 *  so users can see when the match is being played. */
export function formatFixtureDate(iso: string | null | undefined): string {
  if (!iso) return "TBD";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "TBD";
  const now = new Date();
  const dDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const nDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((dDay.getTime() - nDay.getTime()) / 86400000);
  if (diffDays === 0)  return "Today";
  if (diffDays === 1)  return "Tomorrow";
  if (diffDays === -1) return "Yesterday";
  return d.toLocaleDateString("en-NG", {
    weekday: "short", day: "numeric", month: "short",
  });
}

/** Format the actual kickoff in the market's timezone when the feed preserved
 * one. The accountable picks ledger currently stores some fixtures as a date
 * only; calling midnight a kickoff would be invented precision, so those rows
 * say plainly that the time is unavailable. */
export function formatFixtureKickoff(
  iso: string | null | undefined,
  precision?: "date" | "datetime",
): string {
  if (!iso) return "Kickoff time unavailable (WAT)";
  const dateOnly = precision === "date" || /^\d{4}-\d{2}-\d{2}$/.test(iso.trim());
  const { t } = parsePickDate(iso);
  const date = new Date(t);
  if (isNaN(date.getTime())) return "Kickoff time unavailable (WAT)";

  const day = new Intl.DateTimeFormat("en-NG", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  }).format(date);
  // The feed knows the day but not the hour. "Kickoff time unavailable (WAT)"
  // after a date read as an error on every such card.
  if (dateOnly) return `${day} · time TBC`;

  const time = new Intl.DateTimeFormat("en-NG", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Lagos",
  }).format(date);
  return `${day} · ${time} WAT`;
}
