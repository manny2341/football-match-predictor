import assert from "node:assert/strict";
import test from "node:test";

import { matchesPublishedPick, type SharePickIdentity } from "../../lib/shareIdentity.ts";

function identity(overrides: Partial<SharePickIdentity> = {}): SharePickIdentity {
  return {
    i: "fx_porto",
    k: "H",
    h: "Porto",
    a: "Benfica",
    l: "UCL",
    m: "Full-time result (1X2)",
    s: "Porto to win (1)",
    p: 0.6421,
    o: 1.56,
    b: 1.61,
    d: "2026-10-21T19:45:00.000Z",
    ...overrides,
  };
}

test("stable fixture and pick identities survive refreshed odds", () => {
  const candidate = identity();
  const refreshedServerRow = identity({ p: 0.6519, o: 1.53, b: 1.58 });

  assert.equal(matchesPublishedPick(candidate, refreshedServerRow), true);
});

test("another market on the same fixture cannot be substituted", () => {
  assert.equal(matchesPublishedPick(identity(), identity({ k: "BTTS_Y" })), false);
});

test("the same teams in another fixture cannot be substituted", () => {
  assert.equal(
    matchesPublishedPick(identity(), identity({ i: "fx_rematch", d: "2027-02-11T19:45:00.000Z" })),
    false,
  );
});

test("legacy tokens keep the original strict verification", () => {
  const candidate = identity({ i: undefined, k: undefined });
  const changedOdds = identity({ i: undefined, k: undefined, b: 1.62 });

  assert.equal(matchesPublishedPick(candidate, identity({ i: undefined, k: undefined })), true);
  assert.equal(matchesPublishedPick(candidate, changedOdds), false);
});
