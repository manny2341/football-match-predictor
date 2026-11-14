import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { proxyCronRequest } from "../../lib/cronProxy.ts";

const originalFetch = globalThis.fetch;
const originalEnv = {
  CRON_SECRET: process.env.CRON_SECRET,
  ADMIN_TOKEN: process.env.ADMIN_TOKEN,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function request(secret = "cron-secret") {
  return new Request("https://bankerai.ng/api/cron/example", {
    headers: { Authorization: `Bearer ${secret}` },
  });
}

function configure() {
  process.env.CRON_SECRET = "cron-secret";
  process.env.ADMIN_TOKEN = "admin-secret";
  process.env.NEXT_PUBLIC_API_URL = "https://api.bankerai.ng/";
}

test("cron proxy fails closed when any server secret is missing", async () => {
  delete process.env.CRON_SECRET;
  delete process.env.ADMIN_TOKEN;
  delete process.env.NEXT_PUBLIC_API_URL;

  const response = await proxyCronRequest(request(), {
    upstreamPath: "/admin/example",
  });

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { ok: false, error: "cron configuration missing" });
});

test("cron proxy rejects the wrong bearer secret before calling upstream", async () => {
  configure();
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response();
  };

  const response = await proxyCronRequest(request("wrong"), {
    upstreamPath: "/admin/example",
  });

  assert.equal(response.status, 401);
  assert.equal(called, false);
});

test("cron proxy forwards only the server-owned admin token", async () => {
  configure();
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.bankerai.ng/admin/example?wait=false");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-Admin-Token"), "admin-secret");
    assert.equal(init?.method, "POST");
    return Response.json({ ok: false, job: "accepted" }, { status: 202 });
  };

  const response = await proxyCronRequest(request(), {
    upstreamPath: "/admin/example",
    query: new URLSearchParams({ wait: "false" }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    job: "accepted",
    upstream_status: 202,
  });
});

test("cron proxy returns a stable error instead of leaking network details", async () => {
  configure();
  globalThis.fetch = async () => {
    throw new Error("connect ECONNREFUSED internal-host:8080");
  };

  const response = await proxyCronRequest(request(), {
    upstreamPath: "/admin/example",
  });

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { ok: false, error: "upstream call failed" });
});
