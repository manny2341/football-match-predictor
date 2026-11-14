import assert from "node:assert/strict";
import test from "node:test";

import {
  bookmakerMarketLabel,
  marketFamily,
  preferenceMarket,
} from "../../../shared/markets.ts";
import {
  normaliseUserPreferences,
} from "../../../shared/preferences.ts";

test("web and mobile share one canonical market family", () => {
  assert.equal(marketFamily("Over/Under 2.5"), "totals");
  assert.equal(marketFamily("Asian handicap"), "handicap");
  assert.equal(marketFamily("Total bookings 4.5"), "cards");
  assert.equal(preferenceMarket("Clean sheet"), "1x2");
});

test("bookmaker labels preserve unknown provider values", () => {
  assert.equal(bookmakerMarketLabel("Half-time result"), "Half-time result (HT 1X2)");
  assert.equal(bookmakerMarketLabel("Custom provider market"), "Custom provider market");
});

test("every client uses one strict preference contract", () => {
  assert.deepEqual(normaliseUserPreferences({
    risk_tolerance: "reckless",
    favourite_leagues: [" E0 ", "E0", 2],
    favourite_teams: "Arsenal",
    preferred_markets: ["btts", "retired-market", "btts"],
  }), {
    risk_tolerance: "balanced",
    favourite_leagues: ["E0"],
    favourite_teams: [],
    preferred_markets: ["btts"],
  });
});
