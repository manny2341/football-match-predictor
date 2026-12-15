import { expect, test } from "playwright/test";
import type { Pick } from "../../lib/api";
import {
  accumulatorFixtureKey,
  buildAccumulatorTiers,
  formatManualAccumulatorForShare,
  formatSlipForShare,
  lockedPickFitsTier,
  summarizeManualAccumulator,
  targetMissRatio,
  TARGET_TOLERANCE,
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

  test("slip chance multiplies settled hit rates, not the published chances", () => {
    // Picks listed at 70% and 60% that have landed 66% and 57% of the time.
    // The published chances stay on the legs; the slip uses the record.
    const legs = [
      pick({ calibrated_prob: 0.66 }),
      pick({
        fixture_id: "fixture-2", league: "SP1", home: "Barcelona", away: "Sevilla",
        market: "BTTS", pick_label: "BTTS_Y", pick_prob: 0.6, fair_odds: 2, calibrated_prob: 0.57,
      }),
    ];
    const summary = summarizeManualAccumulator(legs)!;
    expect(summary.combined_prob_naive).toBeCloseTo(0.42, 8);
    expect(summary.combined_prob).toBeCloseTo(0.66 * 0.57, 8);
    expect(summary.legs[0].pick_prob).toBe(0.7);

    const slip = buildAccumulatorTiers(
      [legs[0], legs[1], pick({ fixture_id: "fixture-3", league: "D1", home: "Bayern", away: "Mainz", pick_prob: 0.68, fair_odds: 1.47, calibrated_prob: 0.65 })],
      { num_legs: 2, risk: "balanced" },
    ).balanced[0];
    const expected = slip.legs.reduce((acc, leg) => acc * (leg.calibrated_prob ?? leg.pick_prob), 1) * (1 - slip.correlation_penalty);
    expect(slip.combined_prob).toBeCloseTo(expected, 3);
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

  test("a locked short-odds banker no longer empties every tier", () => {
    // 21 Nov 2026: locking the day's top banker (92% at 1.09, below Safe's
    // 1.10 minimum odds) returned zero slips for all three tiers.
    const banker = pick({ fixture_id: "fx-banker", pick_prob: 0.92, fair_odds: 1.09, home: "Galatasaray", away: "Samsunspor" });
    const pool = [
      banker,
      ...[0, 1, 2, 3].map((i) => pick({ fixture_id: `fx-safe-${i}`, pick_prob: 0.8 - i * 0.01, fair_odds: 1.25 + i * 0.01 })),
      ...[0, 1, 2, 3].map((i) => pick({ fixture_id: `fx-bal-${i}`, pick_prob: 0.6 - i * 0.01, fair_odds: 1.66 + i * 0.03 })),
      ...[0, 1, 2, 3].map((i) => pick({ fixture_id: `fx-big-${i}`, pick_prob: 0.5 - i * 0.01, fair_odds: 2.0 + i * 0.05 })),
    ];
    const tiers = buildAccumulatorTiers(pool, { num_legs: 3, risk: "balanced" }, undefined, [banker]);
    for (const tier of ["safe", "balanced", "aggressive"] as const) {
      expect(tiers[tier].length, tier).toBeGreaterThan(0);
      for (const slip of tiers[tier]) expect(slip.legs).toContain(banker);
    }
    // The other legs still follow each tier's odds band.
    for (const slip of tiers.aggressive) {
      for (const leg of slip.legs.filter((l) => l !== banker)) expect(leg.fair_odds).toBeGreaterThanOrEqual(1.85 * 0.9);
    }
  });

  test("a locked pick below a tier's chance floor still keeps that tier honest", () => {
    const risky = pick({ fixture_id: "fx-risky", pick_prob: 0.5, fair_odds: 2.0 });
    expect(lockedPickFitsTier(risky, "safe")).toBe(false);
    expect(lockedPickFitsTier(risky, "balanced")).toBe(false);
    expect(lockedPickFitsTier(risky, "aggressive")).toBe(true);
    const pool = [risky, ...[0, 1, 2].map((i) => pick({ fixture_id: `fx-s-${i}`, pick_prob: 0.8, fair_odds: 1.25 }))];
    const tiers = buildAccumulatorTiers(pool, { num_legs: 2, risk: "safe" }, undefined, [risky]);
    expect(tiers.safe).toEqual([]);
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

  test("target odds steer the slip toward the target instead of being ignored", () => {
    // 21 Nov 2026: "Aiming for 10.0x" over 3 legs showed 3.3x slips, because
    // legs were still taken shortest-price first and the target only
    // narrowed the band.
    const leagues = ["E0", "SP1", "D1", "I1", "F1", "N1", "P1", "SC0", "B1", "T1", "E1", "E2"];
    const pool = leagues.map((league, i) => pick({
      fixture_id: `fx-${league}`, league, home: `Home ${i}`, away: `Away ${i}`,
      pick_prob: 0.75 - i * 0.015, fair_odds: Math.round((1.5 + i * 0.13) * 100) / 100,
    }));
    const plain = buildAccumulatorTiers(pool, { num_legs: 3, risk: "balanced" });
    const aimed = buildAccumulatorTiers(pool, { num_legs: 3, target_odds: 10, risk: "balanced" });
    expect(plain.balanced.length).toBeGreaterThan(0);
    expect(aimed.balanced.length).toBeGreaterThan(0);
    expect(plain.balanced[0].total_odds).toBeLessThan(5);
    for (const slip of aimed.balanced) {
      expect(targetMissRatio(slip.total_odds, 10), String(slip.total_odds)).toBeLessThanOrEqual(TARGET_TOLERANCE);
      expect(new Set(slip.legs.map(accumulatorFixtureKey)).size).toBe(3);
      for (const leg of slip.legs) expect(leg.pick_prob).toBeGreaterThanOrEqual(0.55);
    }
  });

  test("an unreachable target is reported as missed, not passed off as met", () => {
    // Longest price 1.95: three legs top out near 7.4x.
    const leagues = ["E0", "SP1", "D1", "I1", "F1", "N1", "P1", "SC0"];
    const pool = leagues.map((league, i) => pick({
      fixture_id: `fx-${league}`, league, home: `Home ${i}`, away: `Away ${i}`,
      pick_prob: 0.68 - i * 0.02, fair_odds: Math.round((1.45 + i * 0.07) * 100) / 100,
    }));
    const tiers = buildAccumulatorTiers(pool, { num_legs: 3, target_odds: 10, risk: "balanced" });
    expect(tiers.balanced.length).toBeGreaterThan(0);
    const closest = Math.max(...tiers.balanced.map((s) => s.total_odds));
    expect(closest).toBeLessThan(10);
    expect(targetMissRatio(closest, 10)).toBeGreaterThan(TARGET_TOLERANCE);
  });

  test("shared slips label the model's fair odds, never as a bookmaker price or payout", () => {
    // total_odds multiplies each leg's FAIR odds (1 / the model's chance). The
    // share text said "Total odds" and "If ₦1,000 stake → ₦…", which read as a
    // bookmaker quote and a payout (24 Nov 2026).
    const leagues = ["E0", "SP1", "D1", "I1", "F1", "N1"];
    const pool = leagues.map((league, i) => pick({
      fixture_id: `fx-${league}`, league, home: `Home ${i}`, away: `Away ${i}`,
      pick_prob: 0.74 - i * 0.02, fair_odds: Math.round((1 / (0.74 - i * 0.02)) * 100) / 100,
    }));
    const slip = buildAccumulatorTiers(pool, { num_legs: 3, risk: "balanced" }).balanced[0];
    expect(slip).toBeTruthy();
    expect(slip).not.toHaveProperty("ev_percent");
    const text = formatSlipForShare(slip);
    expect(text).toContain("not a bookmaker price");
    expect(text).not.toMatch(/Total odds:/);
    expect(text).not.toMatch(/stake →/);
    expect(text).not.toMatch(/ @ \d/);
  });
});
