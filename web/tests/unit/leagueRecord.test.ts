import assert from "node:assert/strict";
import test from "node:test";

import { createRecordStore, describeRecord, recordLine, type LeagueRecord } from "../../../shared/leagueRecord.ts";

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

test("a pick's line gives the count and rate, a count alone when too few, or says there are none", () => {
  assert.equal(recordLine(record(245, 316), "La Liga"), "Our La Liga picks: 245 of 316 correct (77.5%)");
  assert.equal(recordLine(record(1, 2, false), "La Liga"), "Our La Liga picks: 1 of 2 correct, too few for a rate");
  assert.equal(recordLine(undefined, "Liga MX"), "No settled Liga MX picks yet");
});

test("many cards share one request, refreshed only once it is old", async () => {
  let calls = 0, clock = 0;
  const store = createRecordStore(async () => { calls++; return [record(245, 316)]; }, () => clock);
  await Promise.all([store.ensure(), store.ensure(), store.ensure()]);
  assert.equal(calls, 1);
  assert.equal(store.get().records?.get("SP1")?.n, 316);
  await store.ensure();
  assert.equal(calls, 1);
  clock = 6 * 60_000;
  await store.ensure();
  assert.equal(calls, 2);
});

test("a failed load is reported, not shown as no picks, and can be asked for again", async () => {
  let fail = true;
  const store = createRecordStore(async () => { if (fail) throw new Error("502"); return [record(1, 1, false)]; }, () => 0);
  let told = 0;
  store.subscribe(() => { told++; });
  await store.ensure();
  assert.deepEqual(store.get(), { records: null, failed: true });
  assert.ok(told > 0);
  fail = false;
  await store.retry();
  assert.equal(store.get().failed, false);
  assert.equal(store.get().records?.size, 1);
});

test("a failed refresh keeps the record already shown", async () => {
  let fail = false, clock = 0;
  const store = createRecordStore(async () => { if (fail) throw new Error("502"); return [record(245, 316)]; }, () => clock);
  await store.ensure();
  fail = true; clock = 6 * 60_000;
  await store.ensure();
  assert.equal(store.get().failed, false);
  assert.equal(store.get().records?.size, 1);
});
