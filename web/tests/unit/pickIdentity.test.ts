import assert from "node:assert/strict";
import test from "node:test";

import { fixtureIdentity, selectionIdentity } from "../../lib/pickIdentity.ts";

const base = {
  fixture_id: "fx_server",
  selection_id: "sel_home",
  league: "E0",
  date: "2026-10-20T19:45:00Z",
  home: "Arsenal",
  away: "Chelsea",
  market: "1X2",
  pick_label: "H",
};

test("server identities survive harmless client serialization differences", () => {
  assert.equal(fixtureIdentity(base), fixtureIdentity({ ...base, date: "2026-10-20" }));
  assert.equal(selectionIdentity(base), selectionIdentity({ ...base, market: "Full-time result" }));
});

test("manual predictor contexts derive distinct fixture and selection identities", () => {
  const manual = { ...base, fixture_id: undefined, selection_id: undefined };
  assert.notEqual(
    fixtureIdentity(manual),
    fixtureIdentity({ ...manual, date: "2027-02-11T19:45:00Z" }),
  );
  assert.notEqual(
    selectionIdentity(manual),
    selectionIdentity({ ...manual, market: "BTTS", pick_label: "BTTS_Y" }),
  );
});
