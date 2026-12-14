import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the app's chance bands match the website's thresholds and labels", async () => {
  const { chanceBand } = await import("../lib/confidence.ts");
  const cases = [
    [0.46, "Long-shot"], [0.4999, "Long-shot"],
    [0.5, "Moderate"], [0.53, "Moderate"],
    [0.65, "Strong"], [0.68, "Strong"], [0.77, "Strong"],
    [0.8, "High"], [0.86, "High"],
    [0.95, "Very high"], [0.99, "Very high"],
  ];
  for (const [prob, label] of cases) {
    assert.equal(chanceBand(prob).label, label, `${prob}`);
  }

  // The website's band function must still use the same cut-offs, or a pick
  // reads "Strong" on one and "High" on the other.
  const web = readFileSync(new URL("../../web/lib/trackRecord.ts", import.meta.url), "utf8");
  for (const cut of ["pct >= 95", "pct >= 80", "pct >= 65", "pct >= 50"]) {
    assert.ok(web.includes(cut), `web confidenceBand no longer has ${cut}`);
  }
});
