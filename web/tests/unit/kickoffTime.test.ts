import assert from "node:assert/strict";
import test from "node:test";

import { formatKickoff, matchDay, parseKickoff, pickKickoff, scheduleTime } from "../../lib/kickoffTime.ts";

// 19:30 UTC on Saturday 21 November 2026 = 20:30 in Lagos.
const SAT_1930Z = "2026-11-21T19:30:00";

const fmt = (zone: string | undefined, show: Parameters<typeof formatKickoff>[1]["show"], value: string | number = SAT_1930Z) =>
  formatKickoff({ value }, { show, zone }).text;

test("a zone-less ISO string is read as UTC, as the API sends it", () => {
  assert.equal(parseKickoff({ value: SAT_1930Z })?.t, Date.parse("2026-11-21T19:30:00Z"));
  assert.equal(parseKickoff({ value: "2026-11-21T20:30:00+01:00" })?.t, Date.parse("2026-11-21T19:30:00Z"));
});

test("the server default is Lagos time, labelled WAT", () => {
  assert.equal(fmt(undefined, "time"), "20:30 WAT");
  assert.equal(fmt(undefined, "full"), "Sat, 21 Nov 2026 · 20:30 WAT");
  assert.equal(fmt(undefined, "long"), "Saturday 21 November, 20:30 WAT");
});

test("each country page's reader sees their own clock and zone", () => {
  assert.equal(fmt("Africa/Accra", "time"), "19:30 GMT");
  assert.equal(fmt("Africa/Nairobi", "time"), "22:30 EAT");
  assert.equal(fmt("Africa/Kampala", "dayTime"), "Sat 21 Nov, 22:30 EAT");
  assert.equal(fmt("Africa/Johannesburg", "time"), "21:30 SAST");
});

test("a time that crosses midnight says which day it is", () => {
  // 22:30 UTC Saturday = 23:30 Saturday in Lagos = 01:30 Sunday in Nairobi.
  const late = "2026-11-21T22:30:00";
  assert.equal(fmt("Africa/Nairobi", "time", late), "Sun 01:30 EAT");
  const r = formatKickoff({ value: late }, { show: "time", zone: "Africa/Nairobi", zoneLabel: false });
  assert.equal(r.text, "01:30");
  assert.equal(r.dayShift, 1);
  assert.equal(formatKickoff({ value: late }, { show: "time", zone: "Africa/Lagos" }).dayShift, 0);
});

test("relative days are counted in the reader's zone", () => {
  const now = Date.parse("2026-11-21T10:00:00Z");
  assert.equal(formatKickoff({ value: SAT_1930Z }, { show: "relDayTime", zone: "Africa/Accra", now }).text, "Today 19:30 GMT");
  assert.equal(formatKickoff({ value: "2026-11-22T13:00:00Z" }, { show: "relDayTime", zone: "Africa/Lagos", now }).text, "Tomorrow 14:00 WAT");
  assert.equal(formatKickoff({ value: "2026-11-24T13:00:00Z" }, { show: "relDayTime", zone: "Africa/Lagos", now }).text, "Tue 24 Nov 14:00 WAT");
});

test("a date without an hour never moves to another day or gains a time", () => {
  for (const zone of ["Africa/Lagos", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    assert.equal(formatKickoff({ value: "2026-11-21" }, { show: "full", zone }).text, "Sat, 21 Nov 2026 · time TBC");
    assert.equal(formatKickoff({ value: "2026-11-21T00:00:00", precision: "date" }, { show: "long", zone }).text, "Saturday 21 November");
  }
  assert.equal(formatKickoff({ value: "2026-11-21" }, { show: "time" }).text, "time TBC");
});

test("missing or unreadable values return null for the caller's fallback", () => {
  assert.equal(formatKickoff({ value: null }, { show: "time" }).text, null);
  assert.equal(formatKickoff({ value: "not a date" }, { show: "time" }).text, null);
});

test("epoch milliseconds work as well as strings", () => {
  assert.equal(fmt("Africa/Johannesburg", "time", Date.parse("2026-11-21T19:30:00Z")), "21:30 SAST");
});

test("a pick shows its scheduled kick-off, and only its day when no hour is known", () => {
  const stored = { date: "2026-12-26T00:00:00", kickoff_precision: "date" as const };
  assert.equal(formatKickoff(pickKickoff(stored), { show: "full" }).text, "Sat, 26 Dec 2026 · time TBC");
  assert.equal(
    formatKickoff(pickKickoff({ ...stored, kickoff_at: "2026-12-26T15:00:00+00:00" }), { show: "full" }).text,
    "Sat, 26 Dec 2026 · 16:00 WAT",
  );
});

test("a pick is only today's on the day it is played, by the Lagos calendar", () => {
  const boxingDay = { value: "2026-12-26T00:00:00", precision: "date" as const };
  assert.equal(matchDay(boxingDay, Date.parse("2026-12-24T12:00:00Z")), "later");
  assert.equal(matchDay(boxingDay, Date.parse("2026-12-25T12:00:00Z")), "tomorrow");
  // 23:30 UTC on the 25th is already the 26th in Lagos.
  assert.equal(matchDay(boxingDay, Date.parse("2026-12-25T23:30:00Z")), "today");
  assert.equal(matchDay({ value: null }), null);
});

test("a match with no announced hour says so, and stays listed until its day is over", () => {
  const listed = scheduleTime("2027-03-24", Date.parse("2027-03-24T20:00:00Z"));
  assert.equal(listed?.upcoming, true);
  assert.equal(formatKickoff({ value: listed!.t, precision: "date" }, { show: "time" }).text, "time TBC");
  assert.equal(scheduleTime("2027-03-24", Date.parse("2027-03-25T01:00:00Z"))?.upcoming, false);
  assert.equal(scheduleTime("2027-03-24T19:00:00+00:00", Date.parse("2027-03-24T20:00:00Z"))?.upcoming, false);
  assert.equal(scheduleTime(null, 0), null);
});
