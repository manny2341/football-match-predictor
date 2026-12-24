import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { BROWSER_COMPAT_SCRIPT } from "../../lib/browserCompat.ts";

function run(AbortSignalLike: unknown, extra: Record<string, unknown> = {}) {
  const sandbox = vm.createContext({
    AbortSignal: AbortSignalLike, AbortController, DOMException, setTimeout, Date, Array, Object, ...extra,
  });
  sandbox.window = sandbox;
  sandbox.structuredClone = extra.structuredClone;
  vm.runInContext(BROWSER_COMPAT_SCRIPT, sandbox);
  return Object.assign(sandbox.AbortSignal as { timeout: (ms: number) => AbortSignal }, {
    clone: sandbox.structuredClone as (v: unknown) => unknown,
  });
}

test("a browser without AbortSignal.timeout gets one that aborts on time", async () => {
  const signal = run({}).timeout(20);
  assert.equal(signal.aborted, false);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason.name, "TimeoutError");
});

test("a browser that has it keeps its own", () => {
  const own = () => "native";
  assert.equal(run({ timeout: own }).timeout, own);
});

test("a chat message is copied all the way down, not shared", () => {
  const message = { id: "a", parts: [{ type: "text", text: "Hi" }], at: new Date(5), none: undefined };
  const copy = run({}).clone(message) as typeof message;
  assert.equal(JSON.stringify(copy), JSON.stringify(message));
  assert.ok(copy.parts !== message.parts && Array.isArray(copy.parts));
  assert.ok("none" in copy);
  copy.parts[0].text = "changed";
  assert.equal(message.parts[0].text, "Hi");
});
