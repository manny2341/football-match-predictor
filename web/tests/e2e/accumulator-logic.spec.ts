import { expect, test } from "playwright/test";
import type { Pick } from "../../lib/api";
import {
  accumulatorFixtureKey,
  buildAccumulatorTiers,
  formatManualAccumulatorForShare,
  summarizeManualAccumulator,
} from "../../lib/accumulator";

function pick(overrides: Partial<Pick> = {}): Pick {
  return {
    fixture_id: "fixture-1",
    league: "E0",
    league_name: "Premier League",
    flag: "🏴",
    date: "2027-02-11T20:00:00Z",
    home: "Arsenal",
    away: "Chelsea",
    pick_team: "Arsenal",
    pick_label: "H",
    market: "1X2",
    selection: "Arsenal to win",
    pick_prob: 0.7,
    fair_odds: 1.5,
    book_odds: null,
    edge: 0,
    confidence: 0.7,
    expected_score: { home: 2, away: 1 },
    actual_score: null,
    correct: null,
    reasons: [],
    ...overrides,
  };
}

test.describe("Manual accumulator logic", () => {
  test("summarises distinct user-selected fixtures without changing their picks", () => {
    const legs = [
      pick(),
      pick({
        fixture_id: "fixture-2",
        league: "SP1",
        league_name: "La Liga",
        home: "Barcelona",
        away: "Sevilla",
        pick_team: "Both teams",
        pick_label: "BTTS_Y",
        market: "BTTS",
        selection: "Both teams to score",
        pick_prob: 0.6,
        fair_odds: 2,
      }),
    ];

    const summary = summarizeManualAccumulator(legs);

    expect(summary).not.toBeNull();
    expect(summary!.legs).toEqual(legs);
    expect(summary!.combined_fair_odds).toBe(3);
    expect(summary!.combined_prob).toBeCloseTo(0.42, 8);
    expect(summary!.correlation_penalty).toBe(0);
  });

  test("rejects two selections from the same fixture", () => {
    const result = summarizeManualAccumulator([
      pick(),
      pick({ pick_team: "Both teams", pick_label: "BTTS_Y", market: "BTTS" }),
    ]);
    expect(result).toBeNull();
  });

  test("keeps repeat meetings separate when fixture IDs differ", () => {
    const first = pick({ fixture_id: "fixture-first" });
    const rematch = pick({ fixture_id: "fixture-rematch", date: "2027-05-19T20:00:00Z" });
    expect(accumulatorFixtureKey(first)).not.toBe(accumulatorFixtureKey(rematch));
    expect(summarizeManualAccumulator([first, rematch])).not.toBeNull();
  });

  test("automatic builds can use separate rematches between the same teams", () => {
    const first = pick({ fixture_id: "fixture-first" });
    const rematch = pick({ fixture_id: "fixture-rematch", date: "2027-05-19T20:00:00Z" });

    const tiers = buildAccumulatorTiers(
      [first, rematch],
      { num_legs: 2, risk: "safe" },
    );

    expect(tiers.safe[0]?.legs).toEqual([first, rematch]);
  });

  test("shares selections as model estimates without implying a stake or payout", () => {
    const summary = summarizeManualAccumulator([
      pick(),
      pick({ fixture_id: "fixture-2", league: "SP1", fair_odds: 2, pick_prob: 0.6 }),
    ]);
    expect(summary).not.toBeNull();

    const text = formatManualAccumulatorForShare(summary!);
    expect(text).toContain("Combined model fair odds: 3.00 (not a bookmaker price)");
    expect(text).toContain("Confirm every selection and the live price");
    expect(text).not.toMatch(/stake|payout|return|₦/i);
  });
});
