import assert from "node:assert/strict";
import test from "node:test";

import { describeRecord, type LeagueRecord } from "../../../shared/leagueRecord.ts";

const record = (correct: number, n: number, rated = true): LeagueRecord => ({
  league: "SP1", name: "La Liga", flag: "", correct, n, rate: n ? correct / n : 0, avg_conf: 0.735, rated,
});

test("a record gives the count, the rate and the chance those picks were given", () => {
  const { headline, detail } = describeRecord(record(245, 316));
  assert.equal(headline, "245 of our 316 published La Liga picks were correct (77.5%).");
  assert.match(detail, /^On average we gave them a 74% chance\./);
  assert.match(detail, /not every Match Predictor result/);
});

test("too few picks give a count and no percentage", () => {
  const { headline, detail } = describeRecord(record(1, 1, false));
  assert.equal(headline, "1 of our 1 published La Liga pick was correct.");
  assert.match(detail, /^Too few to give a percentage\./);
  assert.doesNotMatch(headline + detail, /%/);
});

test("no settled picks is said, not shown as 0%", () => {
  assert.deepEqual(describeRecord(record(0, 0, false)),
    { headline: "We have no settled La Liga picks yet.", detail: "" });
});
