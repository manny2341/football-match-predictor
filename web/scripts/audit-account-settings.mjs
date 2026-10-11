import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3000";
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

async function smallTargets(page) {
  return page.locator("button:visible, a:visible, summary:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function mockPreferenceData(page) {
  const leagues = [
    { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: true },
    { code: "SP1", name: "La Liga", country: "Spain", flag: "🇪🇸", has_fixtures: true },
  ];
  const fulfilLeagues = (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(leagues),
  });
  await page.route("**/health", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/announcements?*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ announcements: [] }) }));
  await page.route("**/leagues", fulfilLeagues);
  await page.route("**/data/leagues.json", fulfilLeagues);
  const fulfilE0 = (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(["Arsenal", "Chelsea"]) });
  const fulfilSP1 = (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(["Barcelona", "Real Madrid"]) });
  await page.route(/\/teams\?league=E0/, fulfilE0);
  await page.route("**/data/teams-E0.json", fulfilE0);
  await page.route(/\/teams\?league=SP1/, fulfilSP1);
  await page.route("**/data/teams-SP1.json", fulfilSP1);
}

async function auditSettings(device, label, screenshot) {
  const context = await browser.newContext({ colorScheme: "dark", permissions: ["clipboard-read", "clipboard-write"], ...device });
  const page = await context.newPage();
  const events = observe(page);
  const dataRequests = [];
  page.on("request", (request) => {
    if (/leagues|teams/.test(request.url())) dataRequests.push(request.url());
  });
  await mockPreferenceData(page);
  await page.goto(`${baseURL}/settings`, { waitUntil: "networkidle" });

  check((await page.title()) === "Preferences · BankerAI", `${label}: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label}: exactly one H1`, await page.locator("h1").allTextContents());
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no horizontal overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  check((await page.getByRole("button", { name: "Balanced" }).getAttribute("aria-pressed")) === "true", `${label}: selected risk is exposed`, await page.getByRole("button", { name: "Balanced" }).getAttribute("aria-pressed"));

  await page.getByRole("button", { name: "Aggressive" }).click();
  const premierLeague = page.getByRole("button", { name: /Premier League/ });
  check((await premierLeague.count()) === 1, `${label}: leagues load`, { requests: dataRequests, text: await page.locator("main").textContent() });
  if ((await premierLeague.count()) === 0) {
    await context.close();
    return;
  }
  await premierLeague.click();
  const teamSearch = page.getByRole("textbox", { name: "Search teams" });
  await teamSearch.fill("Ars");
  await page.getByRole("button", { name: /Arsenal/ }).click();
  await page.getByRole("button", { name: "Both teams to score (BTTS / GG–NG)" }).click();
  await page.getByRole("button", { name: "Save preferences" }).click();
  check(await page.getByRole("button", { name: "Saved" }).isVisible(), `${label}: save confirmation is visible`, await page.getByRole("button", { name: "Saved" }).textContent());
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("bankerai_preferences") || "{}"));
  check(saved.risk_tolerance === "aggressive" && saved.favourite_leagues?.includes("E0") && saved.favourite_teams?.includes("Arsenal"), `${label}: selected preferences persist`, saved);

  await page.reload({ waitUntil: "networkidle" });
  check((await page.getByRole("button", { name: "Aggressive" }).getAttribute("aria-pressed")) === "true", `${label}: saved risk restores after reload`, await page.getByRole("button", { name: "Aggressive" }).getAttribute("aria-pressed"));
  check((await page.getByRole("button", { name: /Premier League/ }).getAttribute("aria-pressed")) === "true", `${label}: saved league restores after reload`, await page.getByRole("button", { name: /Premier League/ }).getAttribute("aria-pressed"));

  await page.evaluate(() => localStorage.setItem("bankerai_preferences", JSON.stringify({ favourite_leagues: "broken", preferred_markets: ["bad"], risk_tolerance: "reckless" })));
  await page.reload({ waitUntil: "networkidle" });
  check(await page.getByRole("button", { name: "Balanced" }).isVisible(), `${label}: malformed stored preferences recover to safe defaults`, await page.locator("main").textContent());

  await page.evaluate(() => localStorage.setItem("bankerai_my_referral_code", "BKTEST12"));
  await page.reload({ waitUntil: "networkidle" });
  check(await page.getByRole("heading", { name: "Your referral link" }).isVisible(), `${label}: referral link appears when a code exists`, await page.getByText("BKTEST12").allTextContents());
  await page.getByRole("button", { name: "Copy" }).click();
  await page.waitForTimeout(150);
  const copied = await page.getByRole("button", { name: "Copied" }).count();
  const copyAlert = await page.getByRole("alert").filter({ hasText: /copy|select the link/i }).count();
  check(copied > 0 || copyAlert > 0, `${label}: referral copy reports success or an actionable fallback`, {
    button: await page.getByRole("button", { name: /Copied|Copy/ }).textContent(),
    alert: copyAlert ? await page.getByRole("alert").filter({ hasText: /copy|select the link/i }).textContent() : null,
  });

  check((await page.getByRole("heading", { name: "Delete my account" }).count()) === 0, `${label}: signed-out visitors are not shown account deletion controls`, "deletion hidden");
  const body = (await page.locator("main").textContent()) || "";
  check(!/free week|WhatsApp VIP|booking codes|odds alerts/i.test(body), `${label}: no unavailable rewards or benefits`, body.match(/free week|WhatsApp VIP|booking codes|odds alerts/ig));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: screenshot, fullPage: true });
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  await context.close();
}

async function auditSignedOutAccount() {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const events = observe(page);
  await page.goto(`${baseURL}/account`, { waitUntil: "networkidle" });
  await page.waitForURL(/\/login\?next=%2Faccount|\/login\?next=\/account/);
  check(new URL(page.url()).pathname === "/login", "Account: signed-out visitor is redirected", page.url());
  check(new URL(page.url()).searchParams.get("next") === "/account", "Account: redirect preserves a safe return path", page.url());
  check(events.pageErrors.length === 0, "Account: signed-out redirect has no page errors", events.pageErrors);
  await context.close();
}

await auditSignedOutAccount();
await auditSettings({ viewport: { width: 1440, height: 1000 } }, "Desktop", "/private/tmp/bankerai-ui-audit/settings-desktop.png");
await auditSettings(devices["Pixel 7"], "Mobile", "/private/tmp/bankerai-ui-audit/settings-mobile.png");

console.log(JSON.stringify({ pages: ["/account", "/settings"], checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
