/**
 * The day pages' routes and labels, with no imports, so client components
 * (the homepage, the nav) can link them without pulling in server reads.
 */
export type DayKind = "today" | "tomorrow" | "weekend";

export const DAY_PAGES: { kind: DayKind; path: string; label: string; short: string }[] = [
  { kind: "today", path: "/predictions/today", label: "Today", short: "Today" },
  { kind: "tomorrow", path: "/predictions/tomorrow", label: "Tomorrow", short: "Tomorrow" },
  { kind: "weekend", path: "/predictions/weekend", label: "This weekend", short: "Weekend" },
];

/** Matches still to kick off on each day page, for the links' counts. */
export type DayCounts = Record<DayKind, number>;
