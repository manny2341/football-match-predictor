import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { lockedMarketPreview, HIDDEN_CHANCE } = await import("../../shared/marketPreview.ts");

test("the locked preview names the match's teams and explains every market", () => {
  const markets = lockedMarketPreview("Arsenal", "Chelsea");
  assert.ok(markets.length >= 8);
  for (const m of markets) {
    assert.ok(m.title && m.explain && m.options.length > 0, m.title);
  }
  const text = JSON.stringify(markets);
  assert.match(text, /Arsenal/);
  assert.match(text, /Chelsea/);
});

test("the preview carries no chance: nothing to uncover", () => {
  assert.doesNotMatch(HIDDEN_CHANCE, /\d/);
  for (const m of lockedMarketPreview("Arsenal", "Chelsea")) {
    for (const option of m.options) assert.doesNotMatch(option, /\d+%/, option);
  }
});

test("only markets the paid grid really lists are previewed", () => {
  // Draw no bet is priced by the API but neither grid shows it, so the
  // preview must not promise it.
  const titles = lockedMarketPreview("A", "B").map((m) => m.title.toLowerCase()).join(" | ");
  assert.doesNotMatch(titles, /draw no bet/);
});

test("the website and the app render the same preview", () => {
  for (const file of ["../../web/components/predict/LockedMarketsPreview.tsx", "../app/predict.tsx"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, /shared\/marketPreview/, file);
  }
});
