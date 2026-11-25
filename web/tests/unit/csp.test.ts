import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { parseCspReports } from "../../lib/cspReport.ts";

const require = createRequire(import.meta.url);
const { buildContentSecurityPolicy, reportingEndpoints } = require("../../csp.config.js");

const directive = (policy: string, name: string) =>
  policy.split("; ").find((d: string) => d.startsWith(`${name} `)) ?? "";

test("the policy lets the page talk only to the API, Supabase, Formspree and Google sign-in", () => {
  const p = buildContentSecurityPolicy({
    NEXT_PUBLIC_API_URL: "https://bankerai-production.up.railway.app/",
    NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  });
  assert.equal(
    directive(p, "connect-src"),
    "connect-src 'self' https://bankerai-production.up.railway.app https://abc.supabase.co wss://abc.supabase.co https://formspree.io https://accounts.google.com/gsi/",
  );
  // Google's sign-in script only: its /gsi/ path, not all of accounts.google.com.
  assert.equal(directive(p, "script-src"), "script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/");
  assert.equal(directive(p, "frame-src"), "frame-src https://accounts.google.com/gsi/");
  for (const locked of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"]) {
    assert.ok(p.includes(locked), locked);
  }
  assert.ok(p.includes("report-uri /api/csp-report"));
});

test("a bad or missing URL falls back to the production origins", () => {
  const p = buildContentSecurityPolicy({ NEXT_PUBLIC_API_URL: "not a url" });
  assert.ok(directive(p, "connect-src").includes("https://bankerai-production.up.railway.app"));
  assert.ok(directive(p, "connect-src").includes(".supabase.co"));
  assert.equal(reportingEndpoints({}), 'csp="https://bankerai.ng/api/csp-report"');
});

test("legacy report-uri bodies are reduced to origin, path and directive", () => {
  const [v] = parseCspReports({
    "csp-report": {
      "document-uri": "https://bankerai.ng/picks?token=SECRET#x",
      "violated-directive": "script-src-elem",
      "effective-directive": "script-src-elem",
      "blocked-uri": "https://evil.example/x.js?steal=1",
      "source-file": "https://bankerai.ng/_next/static/chunks/a.js",
      "script-sample": "alert(document.cookie)",
      disposition: "report",
    },
  });
  assert.deepEqual(v, {
    directive: "script-src-elem",
    blocked: "https://evil.example",
    page: "/picks",
    source: "https://bankerai.ng",
    disposition: "report",
  });
  assert.ok(!JSON.stringify(v).includes("SECRET"));
  assert.ok(!JSON.stringify(v).includes("cookie"));
});

test("Reporting API arrays are read, and non-CSP entries ignored", () => {
  const out = parseCspReports([
    { type: "csp-violation", body: { documentURL: "https://bankerai.ng/", effectiveDirective: "connect-src", blockedURL: "https://x.supabase.co/rest/v1/a", disposition: "report" } },
    { type: "deprecation", body: { message: "x" } },
    { type: "csp-violation", body: { documentURL: "https://bankerai.ng/coach", effectiveDirective: "script-src-elem", blockedURL: "inline", disposition: "report" } },
  ]);
  assert.deepEqual(out.map((v) => [v.directive, v.blocked, v.page]), [
    ["connect-src", "https://x.supabase.co", "/"],
    ["script-src-elem", "inline", "/coach"],
  ]);
});

test("junk bodies produce nothing", () => {
  for (const junk of [null, 1, "x", {}, { "csp-report": "x" }, [1, null]]) {
    assert.deepEqual(parseCspReports(junk), []);
  }
});
