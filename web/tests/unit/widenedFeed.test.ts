import assert from "node:assert/strict";
import test from "node:test";

import { builderPreferences, widenedFeedNote } from "../../../shared/widenedFeed.ts";

const prefs = { risk_tolerance: "safe", favourite_leagues: ["DNK"], favourite_teams: ["Brondby"], preferred_markets: ["1x2"] };

test("the note says what was widened, and nothing when nothing was", () => {
  assert.match(widenedFeedNote("leagues") ?? "", /^None of your favourite leagues has a pick right now/);
  assert.match(widenedFeedNote("all") ?? "", /^Nothing matches your saved leagues and markets/);
  assert.equal(widenedFeedNote(null), null);
  assert.equal(widenedFeedNote(undefined), null);
});

test("the slip builder stops filtering by exactly what the server widened", () => {
  assert.equal(builderPreferences(prefs, null), prefs);
  assert.deepEqual(builderPreferences(prefs, "leagues"), { ...prefs, favourite_leagues: [] });
  assert.deepEqual(builderPreferences(prefs, "all"), { ...prefs, favourite_leagues: [], preferred_markets: [] });
});
