import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { DS_TOKENS, dsColours } from "../../lib/dsColours.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = `${read("../../app/tokens.css")}\n${read("../../app/globals.css")}`.replace(/\/\*[\s\S]*?\*\//g, "");
const ramp = new Map([...css.matchAll(/(--[an]-\d+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const triple = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");

test("a tint keeps its colour: ds-accent/15 is the accent at 15%, a plain ds-accent is untouched", () => {
  const accent = dsColours().accent;
  assert.equal(accent({ opacityValue: "0.15" }), "rgb(var(--accent-rgb) / 0.15)");
  assert.equal(accent({ opacityValue: "var(--tw-bg-opacity, 1)" }), "var(--accent)");
  // Gradients ask for the see-through end with the number 0, not a string.
  assert.equal(accent({ opacityValue: 0 }), "rgb(var(--accent-rgb) / 0)");
  assert.equal(accent({}), "var(--accent)");
});

test("wherever a theme sets a colour it sets the same colour's channels", () => {
  let checked = 0;
  for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) {
    for (const token of Object.values(DS_TOKENS)) {
      const value = body.match(new RegExp(`(?:^|[\\s;])--${token}:\\s*([^;]+);`))?.[1].trim();
      if (!value) continue;
      const hex = value.startsWith("var(") ? ramp.get(value.slice(4, -1)) : value;
      assert.match(hex ?? "", /^#[0-9A-Fa-f]{6}$/, `--${token}: ${value}`);
      const channels = body.match(new RegExp(`--${token}-rgb:\\s*([^;]+);`))?.[1].trim();
      assert.equal(channels, triple(hex!), `--${token}-rgb beside --${token}: ${value}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 32, `only ${checked} colours found`);
});
