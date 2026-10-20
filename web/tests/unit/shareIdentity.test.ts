import assert from "node:assert/strict";
import test from "node:test";

import {
  canonicalShareDate,
  matchesPublishedPick,
  type SharePickIdentity,
} from "../../lib/shareIdentity.ts";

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

test("stable fixture identity survives a legacy local-time date shift", () => {
  const browserCandidate = identity({ d: "2026-10-20T23:00:00.000Z" });
  const utcServerRow = identity({ d: "2026-10-21T00:00:00.000Z" });

  assert.equal(matchesPublishedPick(browserCandidate, utcServerRow), true);
});

test("timezone-naive API dates are canonicalized as UTC", () => {
  assert.equal(canonicalShareDate("2026-10-21T00:00:00"), "2026-10-21T00:00:00.000Z");
  assert.equal(canonicalShareDate("2026-10-21"), "2026-10-21T00:00:00.000Z");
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
