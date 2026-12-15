import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import test from "node:test";

// shared/accumulatorChance.ts imports ./markets without an extension, as
// Metro and tsc expect. Plain Node needs the ".ts" spelled out.
register(
  "data:text/javascript," + encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      try { return await next(specifier, context); }
      catch (error) {
        if (specifier.startsWith(".") && !/\\.[cm]?[jt]s$/.test(specifier)) {
          return next(specifier + ".ts", context);
        }
        throw error;
      }
    }
  `),
);

const { slipChance, legChance, slipAdjustmentNote } = await import("../../shared/accumulatorChance.ts");

const leg = (league, market, pick_prob, calibrated_prob) => ({ league, market, pick_prob, calibrated_prob });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("calibrated legs are multiplied, the published chance is kept as naive", () => {
  const c = slipChance([leg("E0", "1X2", 0.84, 0.81), leg("SP1", "BTTS", 0.80, 0.78)]);
  close(c.naive, 0.84 * 0.80);
  close(c.prob, 0.81 * 0.78);
  assert.equal(c.penalty, 0);
  assert.equal(c.calibrated, true);
});

test("without calibration the slip falls back to the published chances", () => {
  const c = slipChance([leg("E0", "1X2", 0.84, null), leg("SP1", "BTTS", 0.80)]);
  close(c.prob, 0.84 * 0.80);
  assert.equal(c.calibrated, false);
  assert.equal(legChance({ pick_prob: 0.7, calibrated_prob: 1.4 }), 0.7, "a nonsense value is ignored");
});

test("shared league and market still discount, on top of calibration", () => {
  // Two legs, same league (5%) and same market family (3%).
  const c = slipChance([leg("E0", "1X2", 0.8, 0.78), leg("E0", "1X2", 0.7, 0.66)]);
  close(c.penalty, 0.08);
  close(c.prob, 0.78 * 0.66 * 0.92);
});

test("the adjustment note explains a lower figure and stays quiet when equal", () => {
  const c = slipChance([leg("E0", "1X2", 0.84, 0.81), leg("SP1", "BTTS", 0.80, 0.78)]);
  assert.match(slipAdjustmentNote(c), /multiply to 67%.*actually landed.*63%/);
  assert.equal(slipAdjustmentNote(slipChance([leg("E0", "1X2", 0.8)])), null);
});

test("the app slip and the website slip use the one shared calculation", () => {
  const app = readFileSync(new URL("../lib/accumulator.ts", import.meta.url), "utf8");
  const web = readFileSync(new URL("../../web/lib/accumulator.ts", import.meta.url), "utf8");
  for (const src of [app, web]) assert.match(src, /from "\.\.\/\.\.\/shared\/accumulatorChance"/);
  assert.doesNotMatch(app, /prob \*= l\.pick_prob/, "the app must not multiply raw chances again");
});
