import assert from "node:assert/strict";
import test from "node:test";

import { computeCalibration } from "../../lib/calibration.ts";

test("bands settled picks by stated chance and compares with what happened", () => {
  const bands = computeCalibration([
    { pick_prob: 0.72, correct: true },
    { pick_prob: 0.74, correct: true },
    { pick_prob: 0.76, correct: false },
    { pick_prob: 0.78, correct: true },
    { pick_prob: 0.62, correct: false },
    { pick_prob: 0.66, correct: true },
  ]);
  assert.deepEqual(bands.map((b) => b.label), ["60–70%", "70–80%"]);
  const seventy = bands[1];
  assert.equal(seventy.n, 4);
  assert.equal(seventy.hits, 3);
  assert.equal(seventy.actual, 0.75);
  assert.ok(Math.abs(seventy.predicted - 0.75) < 1e-9);
});

test("pending and void picks are neither won nor lost", () => {
  const bands = computeCalibration([
    { pick_prob: 0.71, correct: true },
    { pick_prob: 0.72, correct: null },
    { pick_prob: 0.73, correct: null, status: "void" },
    { pick_prob: 0.74, correct: false, status: "void" },
  ]);
  assert.equal(bands.length, 1);
  assert.equal(bands[0].n, 1);
  assert.equal(bands[0].hits, 1);
});

test("edges: 0.8 belongs to 80–90%, 0.9+ and exactly 1 to the top band", () => {
  const bands = computeCalibration([
    { pick_prob: 0.8, correct: true },
    { pick_prob: 0.95, correct: true },
    { pick_prob: 1, correct: true },
    { pick_prob: 0.45, correct: false },
  ]);
  assert.deepEqual(bands.map((b) => [b.label, b.n]), [["Under 50%", 1], ["80–90%", 1], ["90% and up", 2]]);
});

test("no settled picks, no bands", () => {
  assert.deepEqual(computeCalibration([{ pick_prob: 0.7, correct: null }]), []);
});
