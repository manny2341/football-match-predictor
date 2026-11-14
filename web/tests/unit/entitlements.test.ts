import assert from "node:assert/strict";
import test from "node:test";

import { accountEntitlements } from "../../lib/entitlements.ts";

const valid = {
  version: 1,
  picks: { daily_limit: 40, weekend_daily_limit: 80 },
  predictor: {
    used_today: null,
    daily_limit: null,
    scope: "unlimited",
    per_league_limit: null,
    exempt_until: null,
  },
  coach: { used_today: 2, daily_limit: 110 },
};

test("accepts the current numeric entitlement contract", () => {
  assert.deepEqual(accountEntitlements(valid), valid);
});

test("rejects missing, stale and malformed entitlement contracts", () => {
  assert.equal(accountEntitlements(undefined), null);
  assert.equal(accountEntitlements({ ...valid, version: 0 }), null);
  assert.equal(accountEntitlements({ ...valid, picks: { daily_limit: "40", weekend_daily_limit: 80 } }), null);
  assert.equal(accountEntitlements({ ...valid, predictor: { ...valid.predictor, scope: "weekly" } }), null);
});
