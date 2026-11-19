import assert from "node:assert/strict";
import test from "node:test";

import {
  bestSingleNear,
  chooseSlip,
  compactPick,
  filterPicks,
  rolloverMath,
} from "../../lib/coachTools.ts";

type AnyPick = Parameters<typeof compactPick>[0];

function pick(overrides: Partial<AnyPick> = {}): AnyPick {
  return {
    fixture_id: "fx", selection_id: "sel", league: "E0", league_name: "Premier League", flag: "",
    date: "2026-11-21", home: "Arsenal", away: "Chelsea", pick_team: "Arsenal", pick_label: "H",
    market: "1X2", selection: "Arsenal to win", pick_prob: 0.6, fair_odds: 1.67, book_odds: null,
    edge: 0, confidence: 0.6, expected_score: { home: 2, away: 1 }, actual_score: null,
    correct: null, status: "pending", reasons: [],
    ...overrides,
  } as AnyPick;
}

const everyDay = () => true;

function slip(total: number, prob: number, tier: "safe" | "balanced" | "aggressive" = "balanced") {
  return {
    legs: [pick()], total_odds: total, combined_prob: prob, combined_prob_naive: prob * 1.1,
    correlation_penalty: 0.05, ev_per_100: 0, ev_percent: 0, label: tier, tier, banker_legs: 0,
  };
}

test("filterPicks filters before it sorts, and drops settled picks", () => {
  const rows = [
    pick({ selection_id: "a", pick_prob: 0.55, market: "BTTS", selection: "Both teams to score" }),
    pick({ selection_id: "b", pick_prob: 0.81 }),
    pick({ selection_id: "c", pick_prob: 0.9, status: "won" }),
    pick({ selection_id: "d", pick_prob: 0.7, league: "SP1", league_name: "La Liga" }),
  ];
  assert.deepEqual(filterPicks(rows, {}, everyDay).map((p) => p.selection_id), ["b", "d", "a"]);
  assert.deepEqual(filterPicks(rows, { league: "la liga" }, everyDay).map((p) => p.selection_id), ["d"]);
  assert.deepEqual(filterPicks(rows, { market: "btts" }, everyDay).map((p) => p.selection_id), ["a"]);
  assert.deepEqual(filterPicks(rows, { min_chance_pct: 75 }, everyDay).map((p) => p.selection_id), ["b"]);
  const onlyToday = (iso: string | null, day: string) => day === "all" || iso === "2026-11-19";
  assert.equal(filterPicks(rows, { day: "today" }, onlyToday).length, 0);
});

test("chooseSlip returns the most likely slip inside the target band", () => {
  const choice = chooseSlip([], { target_odds: 10 }, (_pool, input) => ({
    safe: [],
    balanced: input.num_legs === 3 ? [slip(9.4, 0.08), slip(10.6, 0.07)] : [],
    aggressive: input.num_legs === 2 ? [slip(30, 0.2, "aggressive")] : [],
  }));
  assert.equal(choice.found, true);
  assert.equal(choice.on_target, true);
  assert.equal(choice.slip?.total_fair_odds, 9.4);
  assert.equal(choice.slip?.combined_chance_pct, 8);
  assert.equal(choice.slip?.one_in, 13);
});

test("chooseSlip flags the nearest total when nothing lands on target", () => {
  const choice = chooseSlip([], { target_odds: 50 }, () => ({
    safe: [slip(3, 0.4, "safe")], balanced: [slip(20, 0.05)], aggressive: [],
  }));
  assert.equal(choice.on_target, false);
  assert.equal(choice.slip?.total_fair_odds, 20);
  assert.match(choice.reason ?? "", /closest/);
});

test("chooseSlip says so when the pool cannot fill a slip", () => {
  const choice = chooseSlip([], { legs: 5 }, () => ({ safe: [], balanced: [], aggressive: [] }));
  assert.equal(choice.found, false);
  assert.equal(choice.slip, null);
});

test("chooseSlip only asks the builder for the leg count and risk the user named", () => {
  const asked: string[] = [];
  chooseSlip([], { legs: 4, risk: "safe" }, (_pool, input) => {
    asked.push(`${input.num_legs}:${input.risk}`);
    return { safe: [], balanced: [], aggressive: [] };
  });
  assert.deepEqual(asked, ["4:safe"]);
});

test("rolloverMath compounds the daily chance", () => {
  const m = rolloverMath(5, 2, 0.55);
  assert.equal(m.all_days_chance_pct, 5);
  assert.equal(m.one_in, 20);
  assert.equal(m.return_multiplier, 32);
  assert.equal(m.breakeven_daily_chance_pct, 50);
  assert.equal(rolloverMath(3, 2, 0).one_in, null);
});

test("bestSingleNear takes the strongest pick within 25% of the daily odds", () => {
  const rows = [
    pick({ selection_id: "short", fair_odds: 1.3, pick_prob: 0.77 }),
    pick({ selection_id: "near", fair_odds: 1.9, pick_prob: 0.53 }),
    pick({ selection_id: "nearer", fair_odds: 2.1, pick_prob: 0.48 }),
  ];
  assert.equal(bestSingleNear(rows, 2)?.selection_id, "near");
  assert.equal(bestSingleNear(rows, 5), null);
});

test("compactPick keeps only what the chat needs", () => {
  const c = compactPick(pick({ pick_prob: 0.634, fair_odds: 1.5772 }));
  assert.deepEqual(c, {
    match: "Arsenal vs Chelsea", league: "Premier League", kickoff: "2026-11-21",
    market: "1X2", selection: "Arsenal to win", chance_pct: 63, fair_odds: 1.58, bookmaker_odds: null,
  });
});
