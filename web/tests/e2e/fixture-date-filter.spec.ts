import { expect, test } from "playwright/test";
import { fixtureDateFilterLabel, fixtureDateOffsets, matchesFixtureDateFilter } from "../../lib/format";

// Local-time dates in the week of Mon 9 – Sun 15 Nov 2026.
const at = (day: number, hour = 12) => new Date(2026, 10, day, hour, 0, 0);

test.describe("fixture date filter", () => {
  test("Weekend is this Saturday and Sunday, whatever day it is", () => {
    expect(fixtureDateOffsets("weekend", at(13))).toEqual([1, 2]);   // Fri → Sat, Sun
    expect(fixtureDateOffsets("weekend", at(9))).toEqual([5, 6]);    // Mon
    expect(fixtureDateOffsets("weekend", at(14))).toEqual([0, 1]);   // Sat → today, tomorrow
    // The bug: Sunday sent Weekend to the NEXT weekend, six days out.
    expect(fixtureDateOffsets("weekend", at(15))).toEqual([0]);
  });

  test("a Sunday match is in Weekend on that Sunday", () => {
    const sunday = at(15, 9);
    expect(matchesFixtureDateFilter("2026-11-15T15:00:00", "weekend", sunday)).toBe(true);
    expect(matchesFixtureDateFilter("2026-11-21T15:00:00", "weekend", sunday)).toBe(false);
    expect(matchesFixtureDateFilter("2026-11-15T15:00:00", "today", sunday)).toBe(true);
  });

  test("Today and Tomorrow, and rows with no date", () => {
    const friday = at(13, 9);
    expect(matchesFixtureDateFilter("2026-11-13T19:00:00", "today", friday)).toBe(true);
    expect(matchesFixtureDateFilter("2026-11-14T19:00:00", "tomorrow", friday)).toBe(true);
    expect(matchesFixtureDateFilter("2026-11-14T19:00:00", "today", friday)).toBe(false);
    expect(matchesFixtureDateFilter(null, "today", friday)).toBe(false);
    expect(matchesFixtureDateFilter(null, "all", friday)).toBe(true);
  });

  test("tab dates agree with what each tab filters", () => {
    const friday = at(13);
    expect(fixtureDateFilterLabel("today", friday)).toBe("Fri 13");
    expect(fixtureDateFilterLabel("tomorrow", friday)).toBe("Sat 14");
    expect(fixtureDateFilterLabel("weekend", friday)).toBe("14–15");
    expect(fixtureDateFilterLabel("weekend", at(15))).toBe("Sun 15");
  });
});
