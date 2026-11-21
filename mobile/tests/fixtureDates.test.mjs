import assert from "node:assert/strict";
import test from "node:test";

import {
  formatKickoff,
  hasKickedOff,
  matchesFixtureDateFilter,
} from "../../shared/fixtureDates.ts";

// Saturday 21 Nov 2026, 16:00 local.
const SAT = new Date(2026, 10, 21, 16, 0, 0);
const local = (d, h = 0, m = 0) => new Date(2026, 10, d, h, m).toISOString();

test("today keeps today's fixtures and drops later ones", () => {
  assert.equal(matchesFixtureDateFilter(local(21, 20), "today", SAT), true);
  assert.equal(matchesFixtureDateFilter(local(22, 13), "today", SAT), false);
  assert.equal(matchesFixtureDateFilter("2027-01-19T20:00:00+00:00", "today", SAT), false);
});

test("weekend on a Saturday is today and Sunday, not the following weekend", () => {
  assert.equal(matchesFixtureDateFilter(local(21, 20), "weekend", SAT), true);
  assert.equal(matchesFixtureDateFilter(local(22, 13), "weekend", SAT), true);
  assert.equal(matchesFixtureDateFilter(local(28, 15), "weekend", SAT), false);
});

test("undated rows only appear under All", () => {
  assert.equal(matchesFixtureDateFilter(null, "today", SAT), false);
  assert.equal(matchesFixtureDateFilter(null, "all", SAT), true);
});

test("a started match is out, a later one is in", () => {
  assert.equal(hasKickedOff(local(21, 15), SAT), true);
  assert.equal(hasKickedOff(local(21, 19, 45), SAT), false);
});

test("a date with no kickoff time stays in until the day ends", () => {
  assert.equal(hasKickedOff("2026-11-21T00:00:00", SAT), false);
  assert.equal(hasKickedOff("2026-11-20T00:00:00", SAT), true);
});

test("kickoff label says Today with a time, and drops a time it was never given", () => {
  assert.match(formatKickoff(local(21, 19, 45), SAT), /^Today 19:45$/);
  assert.equal(formatKickoff("2026-11-22", SAT), "Tomorrow");
  assert.equal(formatKickoff(null, SAT), "Date TBC");
});
