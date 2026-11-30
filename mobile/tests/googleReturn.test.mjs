import test from "node:test";
import assert from "node:assert/strict";
import { parseGoogleReturn } from "../lib/googleReturn.ts";

test("a session in the fragment signs in", () => {
  const r = parseGoogleReturn("bankerai://auth-callback#access_token=a.b.c&expires_in=3600&refresh_token=r1&token_type=bearer");
  assert.deepEqual(r, { kind: "session", access_token: "a.b.c", refresh_token: "r1" });
});

test("a PKCE code in the query is exchanged", () => {
  assert.deepEqual(parseGoogleReturn("bankerai://auth-callback?code=xyz"), { kind: "code", code: "xyz" });
});

test("cancelling on Google's screen says so", () => {
  const r = parseGoogleReturn("bankerai://auth-callback?error=access_denied&error_description=cancel");
  assert.equal(r.kind, "error");
  assert.match(r.message, /cancelled/);
});

test("a link with nothing in it is an error, not a sign-in", () => {
  assert.equal(parseGoogleReturn("bankerai://auth-callback").kind, "error");
});
