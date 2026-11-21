/**
 * Fixture date windows and kickoff checks, shared so the app and the website
 * agree on what "Today" and "this weekend" mean.
 *
 * The rules mirror web/lib/format.ts (matchesFixtureDateFilter) and
 * web/lib/api.ts (parsePickDate / dropKickedOff). The app's accumulator had
 * no date window at all, so a "5-fold" mixed tonight's games with fixtures in
 * January — a slip nobody can place today.
 */

export type FixtureDateFilter = "today" | "tomorrow" | "weekend" | "all";

/** The API sends UTC, sometimes without a designator. A naive string is UTC,
 *  not local time. A midnight time means the feed gave a date and no kickoff. */
export function parsePickDate(iso: string): { t: number; dateOnly: boolean } {
  const hasTz = /(Z|[+-]\d{2}:?\d{2})$/.test(iso);
  const bare = iso.replace(/(Z|[+-]\d{2}:?\d{2})$/, "");
  const dateOnly = !bare.includes("T") || /T00:00(:00)?(\.0+)?$/.test(bare);
  return { t: new Date(hasTz ? iso : `${iso}Z`).getTime(), dateOnly };
}

/** Day offsets from today (0 = today), in the reader's local timezone.
 *  "Weekend" is this Saturday and Sunday: on Saturday that is today and
 *  tomorrow, on Sunday it is today. */
export function fixtureDateOffsets(
  filter: Exclude<FixtureDateFilter, "all">,
  now: Date = new Date(),
): number[] {
  if (filter === "today") return [0];
  if (filter === "tomorrow") return [1];
  const dow = now.getDay();
  if (dow === 0) return [0];
  if (dow === 6) return [0, 1];
  return [6 - dow, 7 - dow];
}

function dayDiff(t: number, now: Date): number {
  const d = new Date(t);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.round((day(d) - day(now)) / 86400000);
}

/** Whether a fixture falls in the window. Undated rows match only "all". */
export function matchesFixtureDateFilter(
  iso: string | null | undefined,
  filter: FixtureDateFilter,
  now: Date = new Date(),
): boolean {
  if (filter === "all") return true;
  if (!iso) return false;
  const { t } = parsePickDate(iso);
  if (isNaN(t)) return false;
  return fixtureDateOffsets(filter, now).includes(dayDiff(t, now));
}

/** True once a fixture has started and can no longer be backed.
 *  A date with no kickoff time counts as "some time that day" and is kept
 *  until the day ends: hiding a whole league's games at 00:00 is the bigger
 *  error than showing a started match a few hours too long. */
export function hasKickedOff(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false;
  const { t, dateOnly } = parsePickDate(iso);
  if (isNaN(t)) return false;
  if (dateOnly) return dayDiff(t, now) < 0;
  return t <= now.getTime();
}

/** Short tab label: "Sat 21", or "21–22" for a two-day weekend. */
export function fixtureDateFilterLabel(
  filter: Exclude<FixtureDateFilter, "all">,
  now: Date = new Date(),
): string {
  const days = fixtureDateOffsets(filter, now).map(
    (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n),
  );
  if (days.length === 1) {
    return days[0].toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
  }
  return `${days[0].getDate()}–${days[days.length - 1].getDate()}`;
}

/** "Today 15:00", "Tomorrow", "Sat 28 Nov 20:00" — local time. The time is
 *  omitted when the feed gave only a date. */
export function formatKickoff(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "Date TBC";
  const { t, dateOnly } = parsePickDate(iso);
  if (isNaN(t)) return "Date TBC";
  const d = new Date(t);
  const diff = dayDiff(t, now);
  const day = diff === 0 ? "Today"
    : diff === 1 ? "Tomorrow"
    : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  if (dateOnly) return day;
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} ${time}`;
}
