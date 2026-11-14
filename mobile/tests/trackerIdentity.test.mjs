import assert from "node:assert/strict";
import test from "node:test";

import {
  createEmptyTrackerDraft,
  createTrackerLoadGuard,
  trackerStorageKey,
} from "../lib/trackerIdentity.ts";

test("private tracker keys are different for different accounts", () => {
  assert.equal(trackerStorageKey("bankerai_bets", "user-a"), "bankerai_bets:user-a");
  assert.notEqual(
    trackerStorageKey("bankerai_bets", "user-a"),
    trackerStorageKey("bankerai_bets", "user-b"),
  );
});

test("tracker storage cannot silently fall back to a device-global key", () => {
  assert.throws(() => trackerStorageKey("bankerai_bets", "   "), /owner is required/);
});

test("an account switch receives a fresh closed-form draft", () => {
  const accountA = createEmptyTrackerDraft();
  accountA.selection = "Account A private selection";
  const accountB = createEmptyTrackerDraft();

  assert.deepEqual(accountB, {
    selection: "", odds: "", stake: "", bookmaker: "",
  });
  assert.notEqual(accountA, accountB);
});

test("a slow previous-account load cannot replace the active account", async () => {
  const guard = createTrackerLoadGuard();
  const rendered = [];
  let finishAccountA;
  const accountA = new Promise((resolve) => { finishAccountA = resolve; });

  const tokenA = guard.begin();
  const staleApply = accountA.then((value) => {
    if (guard.isCurrent(tokenA)) rendered.push(value);
  });

  const tokenB = guard.begin();
  const accountB = await Promise.resolve("account-b");
  if (guard.isCurrent(tokenB)) rendered.push(accountB);

  finishAccountA("account-a");
  await staleApply;
  assert.deepEqual(rendered, ["account-b"]);
});

test("a delayed mutation refresh cannot replace a newly active account", async () => {
  const guard = createTrackerLoadGuard();
  const rendered = [];
  let finishAccountARefresh;
  const accountARefresh = new Promise((resolve) => { finishAccountARefresh = resolve; });

  const mutationTokenA = guard.begin();
  const staleRefresh = accountARefresh.then((value) => {
    if (guard.isCurrent(mutationTokenA)) rendered.push(value);
  });

  const loadTokenB = guard.begin();
  if (guard.isCurrent(loadTokenB)) rendered.push("account-b");
  finishAccountARefresh("account-a-after-mutation");
  await staleRefresh;

  assert.deepEqual(rendered, ["account-b"]);
});
