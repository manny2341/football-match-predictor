import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3010";
const mockURL = process.env.UPDATES_MOCK || "http://127.0.0.1:18080";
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

async function setMode(request, mode) {
  const response = await request.get(`${mockURL}/control?mode=${mode}`);
  if (!response.ok()) throw new Error(`Could not set mock mode ${mode}`);
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ updates: [] }) }));
}

async function smallTargets(page) {
  return page.locator("button:visible, a:visible, summary:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height), display: getComputedStyle(node).display };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools" && node.display !== "inline")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function auditLoaded(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  await setMode(context.request, "loaded");
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  let trackerRequests = 0;
  page.on("request", (request) => { if (request.url().includes("tracker.invalid")) trackerRequests += 1; });
  await page.goto(`${baseURL}/updates`, { waitUntil: "networkidle" });

  check((await page.title()) === "Product updates · BankerAI", `${label}: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label}: Markdown cannot create a second H1`, await page.locator("h1").allTextContents());
  check((await page.locator("article").count()) === 2, `${label}: valid unique updates render and malformed rows are dropped`, await page.locator("article h2").allTextContents());
  check(await page.getByRole("heading", { name: "Release details", level: 3 }).isVisible(), `${label}: Markdown heading is demoted into the article outline`, await page.locator("h3").allTextContents());
  check((await page.locator("article img").count()) === 0 && trackerRequests === 0, `${label}: remote Markdown images cannot track readers`, { images: await page.locator("article img").count(), trackerRequests });
  check(await page.getByText("[Image omitted: tracking pixel]").isVisible(), `${label}: image alt text remains available`, await page.getByText(/Image omitted/).textContent());
  const external = page.getByRole("link", { name: "External source" });
  check((await external.getAttribute("target")) === "_blank" && /noopener/.test((await external.getAttribute("rel")) || ""), `${label}: external Markdown links are isolated`, { target: await external.getAttribute("target"), rel: await external.getAttribute("rel") });
  check((await page.locator("article table").count()) === 1, `${label}: GFM tables render`, await page.locator("article table").count());
  check((await page.locator("article").first().getAttribute("id")) === "safer-release-notes", `${label}: valid slugs remain linkable`, await page.locator("article").first().getAttribute("id"));
  check(!((await page.locator("main").textContent()) || "").includes("Must not render"), `${label}: malformed update is absent`, await page.locator("article h2").allTextContents());
  const seen = await page.evaluate(() => localStorage.getItem("bankerai_updates_seen"));
  check(seen === "2026-09-26T10:00:00+00:00", `${label}: newest update is marked seen on this device`, seen);
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no horizontal overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/updates-${label.toLowerCase()}.png`, fullPage: true });
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  await context.close();
}

async function auditEmpty() {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  await setMode(context.request, "empty");
  const page = await context.newPage();
  await prepare(page);
  await page.goto(`${baseURL}/updates`, { waitUntil: "networkidle" });
  check(await page.getByText("No updates published yet.").isVisible(), "Empty: successful empty changelog is explicit", await page.locator("main").textContent());
  const outageAlert = page.getByRole("alert").filter({ hasText: "Updates could not be loaded" });
  check((await outageAlert.count()) === 0, "Empty: zero rows are not reported as a connection error", await outageAlert.count());
  await context.close();
}

async function auditErrorRetry() {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  await setMode(context.request, "error");
  const page = await context.newPage();
  await prepare(page);
  await page.goto(`${baseURL}/updates`, { waitUntil: "networkidle" });
  const alert = page.getByRole("alert").filter({ hasText: "Updates could not be loaded" });
  check(await alert.isVisible(), "Error: outage is distinct from an empty changelog", await alert.textContent());
  await setMode(context.request, "loaded");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("heading", { name: "Safer product updates" }).waitFor();
  check(await page.getByRole("heading", { name: "Safer product updates" }).isVisible(), "Error: retry refreshes server data and recovers", await page.locator("main").textContent());
  await context.close();
}

await auditLoaded({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditLoaded(devices["Pixel 7"], "Mobile");
await auditEmpty();
await auditErrorRetry();

console.log(JSON.stringify({ page: "/updates", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
