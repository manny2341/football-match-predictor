import assert from "node:assert/strict";
import test from "node:test";

const { PredictRefusedError, requestPrediction } = await import("../lib/predictRequest.ts");
const MATCH = { league: "E0", home: "Arsenal", away: "Brentford" };
const answer = (status, body) => async () => new Response(
  typeof body === "string" ? body : JSON.stringify(body), { status });
const ask = (status, body) => requestPrediction("https://bankerai.example", MATCH, {}, answer(status, body));
const refused = (message, action) => (error) => {
  assert.ok(error instanceof PredictRefusedError);
  assert.equal(error.message, message);
  assert.equal(error.action, action);
  return true;
};

test("a spent guest allowance shows the server's words and offers an account", async () => {
  const message = "That's your 2 free match analyses for today. Create a free account for 5 a day — no card needed.";
  await assert.rejects(ask(401, { detail: { error: "login_required", message } }), refused(message, "sign-in"));
});

test("a spent member allowance offers plans only when there is a bigger one", async () => {
  const detail = { error: "predict_limit_reached", message: "Silver includes 20 unique match analyses per day." };
  await assert.rejects(ask(429, { detail: { ...detail, upgrade_tier: "Gold" } }), refused(detail.message, "plans"));
  await assert.rejects(ask(429, { detail: { ...detail, upgrade_tier: null } }), refused(detail.message, null));
});

test("a match the server cannot price says why", async () => {
  await assert.rejects(ask(404, { detail: "No comparable rating for A v B." }),
    refused("No comparable rating for A v B.", null));
});

test("a rate limit or a broken server is explained in plain words", async () => {
  await assert.rejects(ask(429, { error: "Rate limit exceeded: 60 per 1 minute" }),
    refused("Too many requests just now. Wait a minute and try again.", null));
  await assert.rejects(ask(502, "<html>Bad gateway</html>"),
    refused("BankerAI could not work out this match just now. Try again shortly.", null));
});

test("a prediction comes back untouched, and the match is what was asked for", async () => {
  let sent;
  const result = await requestPrediction("https://bankerai.example", MATCH, { Authorization: "Bearer t" },
    async (url, init) => { sent = { url, init }; return new Response(JSON.stringify({ p_home: 0.6 })); });
  assert.deepEqual(result, { p_home: 0.6 });
  assert.equal(sent.url, "https://bankerai.example/predict");
  assert.deepEqual(JSON.parse(sent.init.body), MATCH);
  assert.equal(sent.init.headers.Authorization, "Bearer t");
});
