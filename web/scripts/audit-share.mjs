import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3010";
const mockURL = process.env.SHARE_MOCK || "http://127.0.0.1:18080";
const browser = await chromium.launch({ headless: true });
const checks = [];
const findings = [];

const compact = {
  h: "Arsenal",
  a: "Chelsea",
  l: "E0",
  ln: "Premier League",
  f: "🇬🇧",
  m: "1X2",
  s: "Arsenal to win",
  p: 0.6234,
  o: 1.6,
  b: 1.72,
  d: "2026-09-27T14:00:00.000Z",
};

function tokenFor(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function check(condition, name, evidence) {
  checks.push({ name, pass: Boolean(condition), evidence });
  if (!condition) findings.push({ name, evidence });
}

function observe(page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function setMode(request, mode) {
  const response = await request.get(`${mockURL}/control?predictions=${mode}`);
  if (!response.ok()) throw new Error(`Could not set mock mode ${mode}`);
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ updates: [] }),
  }));
}

async function signedPath(request) {
  const response = await request.post(`${baseURL}/api/share`, {
    data: { token: tokenFor(compact) },
  });
  const body = await response.json();
  check(response.status() === 200, "Signing: canonical published pick is accepted", { status: response.status(), body });
  check(typeof body.path === "string" && /^\/p\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(body.path),
    "Signing: response contains a signed, URL-safe path", body);
  return body.path;
}

async function smallTargets(page) {
  return page.locator("main button:visible, main a:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        name: node.getAttribute("aria-label") || node.textContent?.trim(),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        display: getComputedStyle(node).display,
      };
    })
    .filter((node) => node.display !== "inline")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function auditPage(path, device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  const response = await page.goto(`${baseURL}${path}`, { waitUntil: "networkidle" });

  check(response?.status() === 200, `${label}: signed share opens`, response?.status());
  check((await page.title()) === "Arsenal vs Chelsea — Arsenal to win · BankerAI",
    `${label}: title has one BankerAI suffix`, await page.title());
  check((await page.locator("main").count()) === 1,
    `${label}: page does not nest main landmarks`, await page.locator("main").count());
  check((await page.locator("main h1").count()) === 1,
    `${label}: exactly one H1`, await page.locator("main h1").allTextContents());
  const body = (await page.locator("main").textContent()) || "";
  check(body.includes("Verified share snapshot") && body.includes("signed snapshot matched the slate"),
    `${label}: authenticity and scope are explicit`, body);
  check(body.includes("62%") && body.includes("@ 1.60") && body.includes("Book @ 1.72"),
    `${label}: canonical numbers render consistently`, body);
  check(body.includes("WAT"), `${label}: kickoff timezone is explicit`, body);
  check((await page.locator('meta[name="robots"]').getAttribute("content"))?.includes("noindex"),
    `${label}: unbounded share URL is noindex`,
    await page.locator('meta[name="robots"]').getAttribute("content"));
  check(await page.getByRole("link", { name: "See today's published picks" }).isVisible(),
    `${label}: verification CTA is available`,
    await page.getByRole("link", { name: "See today's published picks" }).getAttribute("href"));
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)),
    `${label}: no horizontal overflow`,
    await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/share-${label.toLowerCase()}.png`, fullPage: true });
  await context.close();
}

async function auditTampering(path) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await prepare(page);
  const unsigned = `/p/${tokenFor(compact)}`;
  const unsignedResponse = await page.goto(`${baseURL}${unsigned}`, { waitUntil: "networkidle" });
  check(unsignedResponse?.status() === 404, "Tampering: legacy unsigned payload is rejected", unsignedResponse?.status());

  const last = path.at(-1);
  const tampered = `${path.slice(0, -1)}${last === "A" ? "B" : "A"}`;
  const tamperedResponse = await page.goto(`${baseURL}${tampered}`, { waitUntil: "networkidle" });
  check(tamperedResponse?.status() === 404, "Tampering: one-character signature change is rejected", tamperedResponse?.status());
  await context.close();
}

async function auditSigningFailures(request) {
  const malformedCases = [
    { ...compact, o: "1.60" },
    { ...compact, p: 4.2 },
    { ...compact, h: "A".repeat(61) },
    { ...compact, d: "not-a-date" },
  ];
  for (const [index, value] of malformedCases.entries()) {
    const response = await request.post(`${baseURL}/api/share`, { data: { token: tokenFor(value) } });
    check(response.status() === 422, `Validation ${index + 1}: malformed snapshot is rejected`, response.status());
  }

  const invented = await request.post(`${baseURL}/api/share`, {
    data: { token: tokenFor({ ...compact, h: "Invented FC" }) },
  });
  check(invented.status() === 422, "Verification: well-formed but unpublished pick is rejected", invented.status());

  await setMode(request, "error");
  const outage = await request.post(`${baseURL}/api/share`, { data: { token: tokenFor(compact) } });
  check(outage.status() === 503, "Verification: upstream outage fails closed", outage.status());
  await setMode(request, "loaded");
}

async function auditOpenGraph(request, path) {
  const response = await request.get(`${baseURL}${path}/opengraph-image`);
  const body = await response.body();
  check(response.status() === 200 && response.headers()["content-type"]?.startsWith("image/png"),
    "Open Graph: verified share produces a PNG", { status: response.status(), type: response.headers()["content-type"] });
  check(body.length > 10_000, "Open Graph: generated image has substantive content", body.length);
}

async function auditShareControl() {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  await prepare(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (value) => { window.__copiedShare = value; } },
    });
    window.open = (url) => { window.__openedShare = String(url); return null; };
  });
  await page.goto(`${baseURL}/picks`, { waitUntil: "networkidle" });
  const share = page.getByRole("button", { name: "Share prediction" }).first();
  await share.click();
  await page.getByText("Copied", { exact: true }).waitFor();
  const state = await page.evaluate(() => ({ copied: window.__copiedShare, opened: window.__openedShare }));
  check(/^http:\/\/localhost:3010\/p\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(state.copied || ""),
    "Share control: clipboard receives a locally valid signed URL", state);
  check(decodeURIComponent(state.opened || "").includes("See the verified snapshot: http://localhost:3010/p/"),
    "Share control: WhatsApp receives the verified link", state.opened);
  check((await page.getByText("This pick could not be verified for sharing.").count()) === 0,
    "Share control: successful verification has no false error", await page.locator('[role="alert"]').allTextContents());
  await context.close();
}

const apiContext = await browser.newContext();
await setMode(apiContext.request, "loaded");
const path = await signedPath(apiContext.request);
await auditPage(path, { viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditPage(path, devices["Pixel 7"], "Mobile");
await auditTampering(path);
await auditSigningFailures(apiContext.request);
await auditOpenGraph(apiContext.request, path);
await auditShareControl();
await apiContext.close();

console.log(JSON.stringify({ page: "/p/[data] and share control", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
