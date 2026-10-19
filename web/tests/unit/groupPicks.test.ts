import assert from "node:assert/strict";
import test from "node:test";

import { auditGroupedPredictions, groupPicksByFixture } from "../../lib/groupPicks.ts";

interface Row {
  fixture_id?: string;
  league: string;
  date: string | null;
  home: string;
  away: string;
  pick_label: string;
}

function row(overrides: Partial<Row> = {}): Row {
  return {
    league: "E0",
    date: "2026-10-20",
    home: "Arsenal",
    away: "Chelsea",
    pick_label: "H",
    ...overrides,
  };
}

test("one fixture with several predictions becomes one card without dropping rows", () => {
  const rows = [
    row({ fixture_id: "fx_same", pick_label: "H" }),
    row({ fixture_id: "fx_same", pick_label: "BTTS_Y" }),
    row({ fixture_id: "fx_same", pick_label: "O2.5" }),
  ];

  const groups = groupPicksByFixture(rows);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].fixtureId, "fx_same");
  assert.deepEqual(groups[0].picks, rows);
});

test("rematches between the same teams remain separate fixtures", () => {
  const groups = groupPicksByFixture([
    row({ fixture_id: "fx_first", date: "2026-10-20" }),
    row({ fixture_id: "fx_second", date: "2027-02-11" }),
  ]);

  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map((group) => group.fixtureId), ["fx_first", "fx_second"]);
});

test("legacy rows group by competition, date and teams rather than team names alone", () => {
  const groups = groupPicksByFixture([
    row({ league: "E0", date: "2026-10-20", pick_label: "H" }),
    row({ league: "E0", date: "2026-10-20", pick_label: "BTTS_Y" }),
    row({ league: "FAC", date: "2027-01-05", pick_label: "H" }),
  ]);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].picks.length, 2);
  assert.equal(groups[1].picks.length, 1);
});

test("duplicate or conflicting ledger rows are preserved for audit", () => {
  const rows = [
    row({ fixture_id: "fx_audit", pick_label: "H" }),
    row({ fixture_id: "fx_audit", pick_label: "H" }),
    row({ fixture_id: "fx_audit", pick_label: "A" }),
  ];

  const [group] = groupPicksByFixture(rows);

  assert.equal(group.picks.length, 3);
  assert.deepEqual(group.picks.map((pick) => pick.pick_label), ["H", "H", "A"]);
});

test("loading a larger allowed batch expands the existing card instead of repeating it", () => {
  const initial = groupPicksByFixture([
    row({ fixture_id: "fx_expand", pick_label: "H" }),
  ]);
  const expanded = groupPicksByFixture([
    row({ fixture_id: "fx_expand", pick_label: "H" }),
    row({ fixture_id: "fx_expand", pick_label: "BTTS_Y" }),
  ]);

  assert.equal(initial.length, 1);
  assert.equal(expanded.length, 1);
  assert.equal(expanded[0].picks.length, 2);
});

test("duplicate and opposite selections are flagged without being removed", () => {
  const rows = [
    { market: "1X2", pick_label: "H", selection: "Arsenal to win" },
    { market: "1X2", pick_label: "H", selection: "Arsenal to win" },
    { market: "1X2", pick_label: "A", selection: "Chelsea to win" },
  ];

  const audit = auditGroupedPredictions(rows);

  assert.equal(audit.duplicateRows, 1);
  assert.deepEqual(audit.conflictingMarkets, ["1X2"]);
  assert.equal(rows.length, 3);
});
