import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import test from "node:test";

// lib/personalize.ts imports shared/ without file extensions, as Metro and
// tsc expect. Plain Node needs the ".ts" spelled out, so resolve it here.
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

const DEFAULT = {
  risk_tolerance: "balanced",
  favourite_leagues: [],
  favourite_teams: [],
  preferred_markets: [],
};

function pick(home, prob, extra = {}) {
  return {
    home, away: `${home} Opp`, league: "E2", league_name: "EFL League One", flag: "",
    pick_team: home, pick_label: "H", market: "1X2", pick_prob: prob,
    confidence: prob, fair_odds: 1 / prob, reasons: [], ...extra,
  };
}

test("the default Balanced band never hides a free pick above 75%", async () => {
  const { personalizePicks } = await import("../lib/personalize.ts");
  // 15 Dec 2026: the three free picks were 84%, 81% and 77%. Balanced tops
  // out at 75%, and the old hard filter left the Picks screen empty.
  const free = [pick("Doncaster", 0.84), pick("Dunfermline", 0.81), pick("Barnsley", 0.77)];
  const shown = personalizePicks(free, DEFAULT, 10, { explainBand: false });
  assert.deepEqual(shown.map((p) => p.home), ["Doncaster", "Dunfermline", "Barnsley"]);
});

test("risk tolerance orders picks rather than removing them", async () => {
  const { personalizePicks } = await import("../lib/personalize.ts");
  const picks = [pick("Banker", 0.86), pick("LongShot", 0.35, { confidence: 0.8 })];
  const aggressive = personalizePicks(picks, { ...DEFAULT, risk_tolerance: "aggressive" }, 10);
  assert.equal(aggressive.length, 2);
  assert.equal(aggressive[0].home, "LongShot");
  assert.match(aggressive[1].personal_reasons[0], /outside your Aggressive band/);
});

test("the app ranks picks with the website's logic, line for line", () => {
  const body = (path) => {
    const src = readFileSync(new URL(path, import.meta.url), "utf8");
    return src.slice(src.indexOf("export interface PersonalizedPick"));
  };
  assert.equal(body("../lib/personalize.ts"), body("../../web/lib/personalize.ts"));
});
