import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import test from "node:test";

// lib/accumulator.ts imports "@/lib/..." and shared/ without extensions, as
// Metro and tsc expect. Plain Node needs both spelled out.
const mobileRoot = new URL("../", import.meta.url).href;
register(
  "data:text/javascript," + encodeURIComponent(`
    const root = ${JSON.stringify(mobileRoot)};
    export async function resolve(specifier, context, next) {
      if (specifier.startsWith("@/")) return next(root + specifier.slice(2) + ".ts", context);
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

const { buildAccumulators, targetReport, parseTargetOdds } = await import("../lib/accumulator.ts");
const { TARGET_TOLERANCE, targetMissRatio } = await import("../../shared/accumulatorTarget.ts");

const LEG_OPTIONS = [2, 3, 5, 7, 10];
let n = 0;
function pick(odds, extra = {}) {
  n += 1;
  return {
    fixture_id: `f${n}`, home: `Home ${n}`, away: `Away ${n}`, league: `L${n % 4}`,
    league_name: "League", flag: "", pick_team: `Home ${n}`, pick_label: "H",
    market: n % 2 ? "1X2" : "Asian Handicap", pick_prob: Math.min(0.95, 1 / odds),
    confidence: 1 / odds, fair_odds: odds, reasons: [], date: "2026-12-15T19:00:00Z", ...extra,
  };
}
const input = (num_legs, target_odds) => ({ num_legs, target_odds, risk: "balanced" });

test("a reachable target is aimed at, not just banded around", () => {
  // 3 legs for 10x wants about 2.15 a leg. The old band (1.6-3.2, nearest
  // its 2.4 middle) took 2.4, 2.5, 2.6 = 15.6x and called it On target.
  const pool = [2.4, 2.5, 2.6, 2.1, 2.2, 2.15, 1.3, 1.25].map((o) => pick(o));
  const slips = buildAccumulators(pool, input(3, 10));
  assert.equal(slips[0].label, "Closest to 10x");
  assert.ok(targetMissRatio(slips[0].total_odds, 10) <= TARGET_TOLERANCE, `${slips[0].total_odds}`);
  assert.ok(Math.abs(slips[0].total_odds - 10) < 0.5, `${slips[0].total_odds}`);
  assert.equal(targetReport(pool, slips, input(3, 10), LEG_OPTIONS), null, "on target: no notice");
});

test("a missed target is reported, with a leg count that really reaches it", () => {
  // Seven short prices: 3 legs top out at 1.6^3 = 4.1x, 5 legs make ~10x.
  const pool = [1.6, 1.58, 1.59, 1.57, 1.6, 1.56, 1.55].map((o) => pick(o));
  const slips = buildAccumulators(pool, input(3, 10));
  assert.ok(slips.length > 0);
  const report = targetReport(pool, slips, input(3, 10), LEG_OPTIONS);
  assert.ok(report, "the miss is reported");
  assert.ok(report.closest < 5, `${report.closest}`);
  assert.equal(report.suggestedLegs, 5);
});

test("no suggestion when no leg count reaches the target", () => {
  const pool = [1.3, 1.4, 1.5].map((o) => pick(o));
  const slips = buildAccumulators(pool, input(2, 50));
  const report = targetReport(pool, slips, input(2, 50), LEG_OPTIONS);
  assert.ok(report);
  assert.equal(report.suggestedLegs, null);
});

test("variants that come out as the same legs are shown once", () => {
  const pool = [1.8, 2.0].map((o) => pick(o));
  const slips = buildAccumulators(pool, input(2, 3.6));
  assert.equal(slips.length, 1, slips.map((s) => s.label).join(", "));
});

test("target text: comma decimals read, 1 or less is no target", () => {
  assert.equal(parseTargetOdds("10,5"), 10.5);
  assert.equal(parseTargetOdds(" 7 "), 7);
  assert.equal(parseTargetOdds("1"), undefined);
  assert.equal(parseTargetOdds(""), undefined);
  assert.equal(parseTargetOdds("abc"), undefined);
});

test("the website and the app aim with the same picker", () => {
  for (const file of ["../../web/lib/accumulator.ts", "../lib/accumulator.ts"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, /shared\/accumulatorTarget/, file);
  }
});
