import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// These two windows open from inside page content. The page panel's
// backdrop-filter makes `position: fixed` resolve against the panel, so unless
// they render into <body> they open thousands of pixels off a phone screen.
// The accumulator is paid-only, so the signed-out browser suite cannot reach it.
for (const name of ["SlipAuditModal", "AskCoachButton"]) {
  test(`${name} renders its window into <body>`, () => {
    const source = readFileSync(`components/${name}.tsx`, "utf8");
    assert.match(source, /createPortal\(\s*<div\s+className="fixed inset-0/);
    assert.match(source, /<\/div>,\s*document\.body,?\s*\)/);
  });
}
