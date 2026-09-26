import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3010";
const browser = await chromium.launch({ headless: true });
const checks = [];
const findings = [];

function check(condition, name, evidence) {
  checks.push({ name, pass: Boolean(condition), evidence });
  if (!condition) findings.push({ name, evidence });
}

function entries(team, count, offset = 0) {
  return Array.from({ length: count }, (_, index) => ({
    name: `${team} Player ${index + 1}`,
    position: index % 3 === 0 ? "FWD" : "MID",
    status: index % 2 === 0 ? "i" : "d",
    status_label: index % 2 === 0 ? "Injured" : "Doubtful",
    severity: index % 2 === 0 ? 2 : 1,
    news: `Detailed availability update ${index + 1} that must wrap instead of being hidden on a narrow screen.`,
    chance_of_playing: index % 2 === 0 ? 0 : 50,
    goals: offset + index,
    minutes: 900,
  }));
}

const liveFeed = {
  updated: "2026-09-26T10:30:00+00:00",
  unavailable_players: 60,
  source: "Fantasy Premier League API (EPL clubs only)",
  teams: {
    Arsenal: entries("Arsenal", 30),
    Chelsea: entries("Chelsea", 30, 30),
  },
};

function observe(page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ announcements: [] }) }));
}

async function routeInjuryApi(page, handler) {
  await page.route("**/injuries", (route) => {
    if (route.request().resourceType() === "document") return route.continue();
    return handler(route);
  });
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
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await routeInjuryApi(page, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(liveFeed) }));
  await page.goto(`${baseURL}/injuries`, { waitUntil: "networkidle" });

  check((await page.title()) === "EPL Injuries & Suspensions · BankerAI", `${label}: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label}: exactly one H1`, await page.locator("h1").allTextContents());
  const body = (await page.locator("main").textContent()) || "";
  check(body.includes("Premier League only") && body.includes("does not automatically adjust"), `${label}: scope and model limitation are explicit`, body.match(/Premier League only.{0,350}/)?.[0]);
  check(!/other 33 leagues|drops automatically/i.test(body), `${label}: stale scope and unsupported model claim are absent`, body.match(/other 33 leagues|drops automatically/ig));
  check((await page.locator("select").count()) === 0, `${label}: shared custom selector replaces native select`, await page.locator("select").count());
  check((await page.getByRole("list", { name: "Player availability reports" }).getByRole("listitem").count()) === 25, `${label}: first page is capped`, await page.getByRole("list", { name: "Player availability reports" }).getByRole("listitem").count());
  check(await page.getByText("Showing 1–25 of 60 reports").isVisible(), `${label}: pagination range is clear`, await page.getByText(/Showing .* reports/).textContent());
  await page.getByRole("button", { name: "Next page" }).click();
  check(await page.getByText("Showing 26–50 of 60 reports").isVisible(), `${label}: next page works`, await page.getByText(/Showing .* reports/).textContent());

  const team = page.getByRole("combobox", { name: "Team" });
  await team.focus();
  await team.press("Enter");
  await team.press("c");
  await team.press("Enter");
  check((await team.textContent()).includes("Chelsea"), `${label}: team selector supports keyboard type-ahead`, await team.textContent());
  await page.getByText("Showing 1–25 of 30 reports").waitFor();
  check(await page.getByText("Showing 1–25 of 30 reports").isVisible(), `${label}: changing a filter resets pagination`, await page.getByText(/Showing .* reports/).textContent());
  await page.getByRole("radio", { name: "Out" }).click();
  check((await page.getByRole("radio", { name: "Out" }).getAttribute("aria-checked")) === "true", `${label}: status filter exposes selection`, await page.getByRole("radio", { name: "Out" }).getAttribute("aria-checked"));
  check((await page.getByRole("list", { name: "Player availability reports" }).getByRole("listitem").count()) === 15, `${label}: status filter changes results`, await page.getByRole("list", { name: "Player availability reports" }).getByRole("listitem").count());
  check((await page.getByText(/Detailed availability update/).first().evaluate((node) => getComputedStyle(node).textOverflow)) !== "ellipsis", `${label}: player news is not truncated`, await page.getByText(/Detailed availability update/).first().getAttribute("class"));
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no horizontal overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/injuries-${label.toLowerCase()}.png`, fullPage: true });
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  await context.close();
}

async function auditFallback() {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await prepare(page);
  await routeInjuryApi(page, (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.route("**/data/fpl-injuries.json", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...liveFeed, teams: { Arsenal: entries("Arsenal", 2) } }) }));
  await page.goto(`${baseURL}/injuries`, { waitUntil: "networkidle" });
  check(await page.getByRole("status").filter({ hasText: "bundled fallback snapshot" }).isVisible(), "Fallback: stale snapshot is labelled", await page.getByRole("status").textContent());
  const reports = page.getByRole("list", { name: "Player availability reports" }).getByRole("listitem");
  check((await reports.count()) === 2, "Fallback: snapshot remains usable", await reports.count());
  await context.close();
}

async function auditEmpty() {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await prepare(page);
  await routeInjuryApi(page, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...liveFeed, unavailable_players: 0, teams: {} }) }));
  await page.goto(`${baseURL}/injuries`, { waitUntil: "networkidle" });
  check(await page.getByRole("heading", { name: "No unavailable players reported" }).isVisible(), "Empty: successful zero result is distinct from loading", await page.locator("main").textContent());
  check(!(await page.getByText("Loading player availability…").isVisible()), "Empty: loading state clears", "not loading");
  await context.close();
}

async function auditErrorAndRetry() {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await prepare(page);
  let recover = false;
  await routeInjuryApi(page, (route) => recover
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...liveFeed, teams: { Chelsea: entries("Chelsea", 1) } }) })
    : route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.route("**/data/fpl-injuries.json", (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.goto(`${baseURL}/injuries`, { waitUntil: "networkidle" });
  check(await page.getByRole("heading", { name: "Player availability is unavailable" }).isVisible(), "Error: failed live and fallback feeds are explicit", await page.locator("main").textContent());
  recover = true;
  await page.getByRole("button", { name: /Try again/ }).click();
  await page.getByText("Chelsea Player 1").waitFor();
  check(await page.getByText("Chelsea Player 1").isVisible(), "Error: retry performs a fresh request and recovers", await page.locator("main").textContent());
  await context.close();
}

await auditLoaded({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditLoaded(devices["Pixel 7"], "Mobile");
await auditFallback();
await auditEmpty();
await auditErrorAndRetry();

console.log(JSON.stringify({ page: "/injuries", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
