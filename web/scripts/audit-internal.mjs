import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3010";
const mockURL = process.env.INTERNAL_MOCK || "http://127.0.0.1:18080";
const browser = await chromium.launch({ headless: true });
const checks = [];
const findings = [];

function check(condition, name, evidence) {
  checks.push({ name, pass: Boolean(condition), evidence });
  if (!condition) findings.push({ name, evidence });
}

function observe(page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function control(request, query) {
  const response = await request.get(`${mockURL}/control?${query}`);
  if (!response.ok()) throw new Error(`Could not control mock: ${query}`);
  return response.json();
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ updates: [] }),
  }));
}

async function smallTargets(page) {
  return page.locator("main button:visible, main a:visible, main input:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim() || node.id, width: Math.round(rect.width), height: Math.round(rect.height), display: getComputedStyle(node).display };
    })
    .filter((node) => node.display !== "inline")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function viewportChecks(page, events, label) {
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)),
    `${label}: no document-level horizontal overflow`,
    await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
}

async function auditOps(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  await control(context.request, "ops=loaded&resetOps=1");
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/ops`, { waitUntil: "networkidle" });

  check((await page.title()) === "Maintenance · BankerAI", `${label} ops: specific metadata`, await page.title());
  check((await page.locator('meta[name="robots"]').getAttribute("content"))?.includes("noindex"),
    `${label} ops: internal page is noindex`, await page.locator('meta[name="robots"]').getAttribute("content"));
  check((await page.locator("main h1").count()) === 1, `${label} ops: exactly one H1`, await page.locator("main h1").allTextContents());

  const input = page.getByLabel("Admin token");
  await input.fill("wrong-prefix-being-typed");
  await page.waitForTimeout(250);
  let state = await control(context.request, "ops=loaded");
  check(state.opsTokens.length === 0, `${label} ops: typing never submits token prefixes`, state.opsTokens);

  await input.fill("wrong-token");
  await page.getByRole("button", { name: "Load" }).click();
  const invalidAlert = page.getByText("Invalid admin token.", { exact: true });
  await invalidAlert.waitFor();
  check(await invalidAlert.isVisible(),
    `${label} ops: invalid token has a clear error`, await invalidAlert.textContent());
  const storedAfterFailure = await page.evaluate(() => sessionStorage.getItem("bankerai_ops_token"));
  check(storedAfterFailure === null, `${label} ops: rejected token is not retained`, storedAfterFailure);

  await input.fill("correct-token");
  await page.getByRole("button", { name: "Load" }).click();
  await page.getByRole("heading", { name: "Pick store" }).waitFor();
  check(await page.getByText("1,200", { exact: true }).isVisible(),
    `${label} ops: live health metrics render`, await page.locator("main").textContent());
  check(await page.getByRole("heading", { name: "Payments" }).isVisible()
    && await page.getByRole("heading", { name: "Feed health by league" }).isVisible(),
    `${label} ops: payment and feed sections render`, await page.locator("main h2").allTextContents());
  check((await page.locator("table").count()) === 2 && (await page.locator("table").nth(1).locator("tbody tr").count()) === 38,
    `${label} ops: invalid-row and full league tables render`,
    { tables: await page.locator("table").count(), leagues: await page.locator("table").nth(1).locator("tbody tr").count() });
  check(((await page.locator("main").textContent()) || "").includes("WAT"),
    `${label} ops: generated timestamp has an explicit timezone`, await page.locator("header").textContent());

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Pick store" }).waitFor();
  state = await control(context.request, "ops=loaded");
  check(state.opsTokens.filter((token) => token === "correct-token").length === 2,
    `${label} ops: stored token restores with exactly one request`, state.opsTokens);

  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/ops-${label.toLowerCase()}.png`, fullPage: true });
  await viewportChecks(page, events, `${label} ops`);
  await context.close();
}

async function auditOpsFailures() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await prepare(page);

  await control(context.request, "ops=malformed&resetOps=1");
  await page.goto(`${baseURL}/ops`, { waitUntil: "networkidle" });
  await page.getByLabel("Admin token").fill("correct-token");
  await page.getByRole("button", { name: "Load" }).click();
  const malformedAlert = page.getByText("Health response was malformed.", { exact: true });
  await malformedAlert.waitFor();
  check(await malformedAlert.isVisible(),
    "Ops malformed: invalid upstream schema fails safely", await malformedAlert.textContent());

  await control(context.request, "ops=error");
  await page.getByRole("button", { name: "Load" }).click();
  await page.getByText("Upstream returned 503.").waitFor();
  check(await page.getByText("Upstream returned 503.").isVisible(),
    "Ops outage: upstream failure is visible and retryable", await page.getByText("Upstream returned 503.").textContent());
  await control(context.request, "ops=loaded");
  await context.close();
}

async function auditDesignSystem(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/ds`, { waitUntil: "networkidle" });

  check((await page.title()) === "Design system · BankerAI", `${label} DS: specific metadata`, await page.title());
  check((await page.locator('meta[name="robots"]').getAttribute("content"))?.includes("noindex"),
    `${label} DS: preview is noindex`, await page.locator('meta[name="robots"]').getAttribute("content"));
  check((await page.locator("main h1").count()) === 1 && (await page.locator("main h2").count()) === 5,
    `${label} DS: heading outline is complete`, await page.locator("main h1, main h2").allTextContents());
  const body = (await page.locator("main").textContent()) || "";
  check(!/ROI|profit \/ loss|win rate|avg odds|closing price/i.test(body),
    `${label} DS: no invented public performance claims`, body);
  check(body.includes("Component examples use design-system quantities"),
    `${label} DS: stat examples are clearly non-performance`, body);

  for (const [button, result] of [["Primary", "Primary activated."], ["Secondary", "Secondary activated."], ["Ghost", "Ghost activated."], ["Danger", "Danger activated."]]) {
    await page.getByRole("button", { name: button, exact: true }).click();
    check(await page.getByRole("status").getByText(result, { exact: true }).isVisible(),
      `${label} DS: ${button.toLowerCase()} demo control responds`, await page.getByRole("status").textContent());
  }
  check(await page.getByRole("button", { name: "Disabled" }).isDisabled(),
    `${label} DS: disabled state is genuinely disabled`, await page.getByRole("button", { name: "Disabled" }).isDisabled());

  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/ds-${label.toLowerCase()}.png`, fullPage: true });
  await viewportChecks(page, events, `${label} DS`);
  await context.close();
}

await auditOps({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditOps(devices["Pixel 7"], "Mobile");
await auditOpsFailures();
await auditDesignSystem({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditDesignSystem(devices["Pixel 7"], "Mobile");

console.log(JSON.stringify({ page: "/ops and /ds", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
