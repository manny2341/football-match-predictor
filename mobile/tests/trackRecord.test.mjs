import assert from "node:assert/strict";
import test from "node:test";

test("public track-record metrics expose settled accuracy without simulated returns", async () => {
  const { computeMetrics } = await import("../lib/trackRecord.ts");
  const base = {
    fixture_id: "fx-1",
    league: "E0",
    league_name: "Premier League",
    flag: "England",
    date: "2026-11-01T15:00:00Z",
    home: "Arsenal",
    away: "Chelsea",
    pick_team: "Arsenal",
    pick_label: "H",
    pick_prob: 0.6,
    fair_odds: 1.67,
    book_odds: null,
    edge: 0,
    confidence: 0.6,
    expected_score: { home: 2, away: 1 },
    actual_score: { home: 2, away: 1 },
    reasons: [],
  };

  const result = computeMetrics([
    { ...base, correct: true },
    {
      ...base,
      fixture_id: "fx-2",
      date: "2026-11-02T15:00:00Z",
      correct: false,
    },
    {
      ...base,
      fixture_id: "fx-3",
      date: "2026-11-03T15:00:00Z",
      correct: null,
    },
  ]);

  assert.deepEqual(result, {
    hits: 1,
    total: 2,
    hit_rate: 0.5,
    current_streak: { type: "L", length: 1 },
    best_win_streak: 1,
    worst_loss_streak: 1,
  });
});

test("won and lost lists never include a pick without a result", async () => {
  const { splitByResult } = await import("../lib/trackRecord.ts");
  const picks = [{ id: 1, correct: true }, { id: 2, correct: null }, { id: 3, correct: false }, { id: 4, correct: true }];
  const { won, lost } = splitByResult(picks);
  assert.deepEqual(won.map((p) => p.id), [1, 4]);   // order kept: newest first
  assert.deepEqual(lost.map((p) => p.id), [3]);
});
