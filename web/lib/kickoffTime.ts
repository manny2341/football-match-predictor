/**
 * Kick-off times in a chosen time zone: the formatter behind KickoffTime.
 *
 * Every kick-off used to be rendered in Lagos time, which is right for
 * Nigeria and an hour or two off for the Ghana, Kenya, Uganda and South
 * Africa readers the country pages invite. Server-rendered pages cannot know
 * the reader's zone, so the server formats in Lagos time with a "WAT" label
 * and the browser re-formats in the reader's own zone after hydration
 * (components/KickoffTime.tsx). Days that decide what counts as "today" stay
 * on the Lagos calendar; this file only changes how a time is written.
 *
 * Pure and free of runtime imports so it can be unit-tested with node --test.
 */
export const LAGOS_ZONE = "Africa/Lagos";

/**
 * time       "20:00"                         (a weekday is added if the
 *                                             reader's day differs from Lagos)
 * dayTime    "Sat 21 Nov, 20:00"
 * relDayTime "Today 20:00", "Tomorrow 20:00", "Sat 21 Nov 20:00"
 * full       "Sat, 21 Nov 2026 · 20:00"
 * long       "Saturday 21 November, 20:00"
 */
export type KickoffShow = "time" | "dayTime" | "relDayTime" | "full" | "long";

export interface KickoffInput {
  /** ISO string (a zone-less one is UTC, as the API sends it), epoch ms, or null. */
  value: string | number | null | undefined;
  /** "date" when the feed kept the day but not the hour. */
  precision?: "date" | "datetime";
}

export interface KickoffText {
  /** null when the value is missing or unreadable; the caller shows its fallback. */
  text: string | null;
  /** Calendar days between the reader's date and the Lagos date (-1, 0, 1). */
  dayShift: number;
  dateOnly: boolean;
}

/** What to show for a published pick: the scheduled kick-off when the API has
 *  one, otherwise the ledger's day. */
export function pickKickoff(p: {
  date: string | null; kickoff_precision?: "date" | "datetime"; kickoff_at?: string | null;
}): KickoffInput {
  return p.kickoff_at
    ? { value: p.kickoff_at, precision: "datetime" }
    : { value: p.date, precision: p.kickoff_precision };
}

/** Whether a match is today, tomorrow or later on the Lagos calendar, the one
 *  that decides "today" everywhere else on the site. */
export function matchDay(input: KickoffInput, now = Date.now()): "today" | "tomorrow" | "later" | null {
  const parsed = parseKickoff(input);
  if (!parsed) return null;
  const diff = dayDiff(zoneDay(parsed.t, parsed.dateOnly ? "UTC" : LAGOS_ZONE), zoneDay(now, LAGOS_ZONE));
  return diff <= 0 ? "today" : diff === 1 ? "tomorrow" : "later";
}

interface Parsed { t: number; dateOnly: boolean }

export function parseKickoff({ value, precision }: KickoffInput): Parsed | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? { t: value, dateOnly: precision === "date" } : null;
  }
  const raw = value.trim();
  const dateOnly = precision === "date" || /^\d{4}-\d{2}-\d{2}$/.test(raw);
  if (dateOnly) {
    // A day without an hour is a calendar date, not an instant: read it at
    // noon UTC so no zone can move it to a neighbouring day.
    const ymd = raw.slice(0, 10);
    const t = Date.parse(`${ymd}T12:00:00Z`);
    return Number.isNaN(t) ? null : { t, dateOnly: true };
  }
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`;
  const t = Date.parse(zoned);
  return Number.isNaN(t) ? null : { t, dateOnly: false };
}

/** A schedule row's time. When only the day is known, `t` is noon UTC so it
 *  stays on that day in every zone, and the match counts as upcoming until
 *  the day is over. */
export function scheduleTime(date: string | null | undefined, now: number):
  { t: number; dateOnly: boolean; upcoming: boolean } | null {
  const p = parseKickoff({ value: date });
  return p && { ...p, upcoming: (p.dateOnly ? p.t + 12 * 3_600_000 : p.t) > now };
}

function parts(t: number, zone: string, options: Intl.DateTimeFormatOptions, locale = "en-GB"): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: zone }).format(t);
}

/** Calendar day "YYYY-MM-DD" of instant t in zone. */
export function zoneDay(t: number, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(t);
}

/** "WAT", "GMT", "EAT", "SAST"; other zones read "GMT+4" and so on. */
export function zoneName(t: number, zone: string): string {
  const name = new Intl.DateTimeFormat("en-NG", { timeZone: zone, timeZoneName: "short", hour: "2-digit" })
    .formatToParts(t)
    .find((p) => p.type === "timeZoneName")?.value;
  return name || zone;
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

export function formatKickoff(
  input: KickoffInput,
  opts: { show: KickoffShow; zone?: string; now?: number; zoneLabel?: boolean },
): KickoffText {
  const parsed = parseKickoff(input);
  if (!parsed) return { text: null, dayShift: 0, dateOnly: false };
  const { t, dateOnly } = parsed;
  // Date-only rows are calendar dates: format them in UTC, never shifted.
  const zone = dateOnly ? "UTC" : (opts.zone || LAGOS_ZONE);
  const label = opts.zoneLabel !== false && !dateOnly ? ` ${zoneName(t, zone)}` : "";
  const hhmm = parts(t, zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const shortDay = `${parts(t, zone, { weekday: "short" })} ${parts(t, zone, { day: "numeric" })} ${parts(t, zone, { month: "short" })}`;
  const dayShift = dateOnly ? 0 : dayDiff(zoneDay(t, zone), zoneDay(t, LAGOS_ZONE));

  switch (opts.show) {
    case "time": {
      if (dateOnly) return { text: "time TBC", dayShift: 0, dateOnly };
      // A converted time can land on the next or previous day; with a label
      // there is room to say which day, so say it.
      const prefix = dayShift !== 0 && opts.zoneLabel !== false ? `${parts(t, zone, { weekday: "short" })} ` : "";
      return { text: `${prefix}${hhmm}${label}`, dayShift, dateOnly };
    }
    case "dayTime":
      return { text: dateOnly ? shortDay : `${shortDay}, ${hhmm}${label}`, dayShift, dateOnly };
    case "relDayTime": {
      const now = opts.now ?? Date.now();
      const diff = dayDiff(zoneDay(t, zone), zoneDay(now, dateOnly ? "UTC" : zone));
      const day = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : shortDay;
      return { text: dateOnly ? `${day}, time TBC` : `${day} ${hhmm}${label}`, dayShift, dateOnly };
    }
    case "full": {
      const day = `${parts(t, zone, { weekday: "short" })}, ${parts(t, zone, { day: "numeric" })} `
        + `${parts(t, zone, { month: "short" })} ${parts(t, zone, { year: "numeric" })}`;
      return { text: dateOnly ? `${day} · time TBC` : `${day} · ${hhmm}${label}`, dayShift, dateOnly };
    }
    case "long": {
      const day = `${parts(t, zone, { weekday: "long" })} ${parts(t, zone, { day: "numeric" })} `
        + `${parts(t, zone, { month: "long" })}`;
      return { text: dateOnly ? day : `${day}, ${hhmm}${label}`, dayShift, dateOnly };
    }
  }
}
