import assert from "node:assert/strict";
import test from "node:test";

test("an unavailable accountable endpoint rejects instead of returning substitute data", async () => {
  const {
    AuthoritativeApiError,
    fetchAuthoritativeJson,
  } = await import("../lib/authoritativeRequest.ts");

  const unavailable = async () => new Response(
    JSON.stringify({ detail: "temporarily unavailable" }),
    { status: 503, headers: { "content-type": "application/json" } },
  );

  await assert.rejects(
    fetchAuthoritativeJson(
      "https://bankerai.example",
      "/picks?mode=upcoming",
      undefined,
      unavailable,
    ),
    (error) => {
      assert.ok(error instanceof AuthoritativeApiError);
      assert.equal(error.status, 503);
      assert.equal(error.path, "/picks?mode=upcoming");
      return true;
    },
  );
});

test("accountable picks are loaded only from the requested live picks endpoint", async () => {
  const { fetchAccountablePicks } = await import("../lib/authoritativeRequest.ts");
  let requestedUrl = "";
  const livePick = {
    fixture_id: "fx_live_1",
    league: "E0",
    home: "Arsenal",
    away: "Chelsea",
  };
  const live = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({
      tier: "silver",
      returned: 1,
      picks: [livePick],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const result = await fetchAccountablePicks(
    "https://bankerai.example",
    { mode: "upcoming", n: 12 },
    undefined,
    live,
  );

  assert.equal(
    requestedUrl,
    "https://bankerai.example/picks?mode=upcoming&n=12",
  );
  assert.deepEqual(result, [livePick]);
});

test("the retired bare-array picks response is rejected", async () => {
  const { AuthoritativeApiError, fetchAccountablePicks } = await import("../lib/authoritativeRequest.ts");
  const oldShape = async () => new Response(JSON.stringify([{ fixture_id: "old" }]), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  await assert.rejects(
    fetchAccountablePicks("https://bankerai.example", { n: 3 }, undefined, oldShape),
    (error) => error instanceof AuthoritativeApiError,
  );
});

test("published history is loaded from the settled ledger endpoint", async () => {
  const { fetchPublishedHistory } = await import("../lib/authoritativeRequest.ts");
  let requestedUrl = "";
  const response = {
    picks: [{ fixture_id: "settled-1", correct: true }],
    all_time: { graded: 40, hits: 29, first_graded: "2026-08-01" },
    latest_graded_date: "2026-11-13",
    pending_count: 2,
    unresolvable_count: 0,
    stored_total: 42,
  };
  const ledger = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify(response), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const result = await fetchPublishedHistory(
    "https://bankerai.example",
    { n: 1000, gradedOnly: true },
    undefined,
    ledger,
  );

  assert.equal(requestedUrl, "https://bankerai.example/picks/history?n=1000&graded_only=true");
  assert.deepEqual(result, response);
});

test("accountable-data failures have a plain retryable user message", async () => {
  const {
    AuthoritativeApiError,
    authoritativeErrorMessage,
  } = await import("../lib/authoritativeRequest.ts");

  assert.equal(
    authoritativeErrorMessage(new AuthoritativeApiError("/picks", 503)),
    "BankerAI could not load verified picks. Try again shortly.",
  );
  assert.equal(
    authoritativeErrorMessage(new Error("internal detail")),
    "Verified picks are temporarily unavailable. Try again shortly.",
  );
});

test("the accumulator pool is read from /picks/pool and fails loudly", async () => {
  const { fetchAccumulatorPool, AuthoritativeApiError } = await import("../lib/authoritativeRequest.ts");
  let requestedUrl = "";
  const pick = { fixture_id: "fx_1", selection_id: "sel_1", date: "2026-11-21T20:00:00+00:00" };
  const live = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ tier: "diamond", picks: [pick] }), { status: 200 });
  };
  assert.deepEqual(await fetchAccumulatorPool("https://bankerai.example", undefined, live), { picks: [pick], widened: null });
  assert.equal(requestedUrl, "https://bankerai.example/picks/pool?mode=upcoming");

  const down = async () => new Response("{}", { status: 503 });
  await assert.rejects(fetchAccumulatorPool("https://bankerai.example", undefined, down),
    (e) => e instanceof AuthoritativeApiError && e.status === 503);
});
