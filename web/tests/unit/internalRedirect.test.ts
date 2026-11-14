import assert from "node:assert/strict";
import test from "node:test";

import { safeInternalPath } from "../../lib/internalRedirect.ts";

const ORIGIN = "https://bankerai.ng";

test("keeps ordinary same-origin paths, queries and fragments", () => {
  assert.equal(
    safeInternalPath("/predict?league=E0#match", ORIGIN),
    "/predict?league=E0#match",
  );
});

test("rejects absolute, authority-relative, backslash and login-loop targets", () => {
  for (const target of [
    "https://attacker.invalid/path",
    "//attacker.invalid/path",
    "/\\attacker.invalid/path",
    "/login?next=/account",
  ]) {
    assert.equal(safeInternalPath(target, ORIGIN), "/account", target);
  }
});
