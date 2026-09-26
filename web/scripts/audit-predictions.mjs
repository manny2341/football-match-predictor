import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3010";
const mockURL = process.env.PREDICTIONS_MOCK || "http://127.0.0.1:18080";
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
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function setMode(request, mode) {
  const response = await request.get(`${mockURL}/control?predictions=${mode}`);
  if (!response.ok()) throw new Error(`Could not set predictions mock mode ${mode}`);
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ updates: [] }),
  }));
}

async function smallTargets(page) {
  return page.locator("main button:visible, main a:visible, main summary:visible").evaluateAll((nodes) => nodes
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

async function sportsEventData(page) {
  return page.evaluate(() => {
    for (const node of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(node.textContent || "{}");
        if (data?.["@type"] === "SportsEvent") return data;
      } catch {
        // A different structured-data block may be malformed; the assertion
        // below still reports the fixture event as missing.
      }
    }
    return null;
  });
}

async function commonViewportChecks(page, events, label) {
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)),
    `${label}: no horizontal overflow`,
    await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
}

async function auditIndex(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  await setMode(context.request, "loaded");
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/predictions`, { waitUntil: "networkidle" });

  check((await page.title()) === "Football Predictions — Every Upcoming Fixture · BankerAI",
    `${label}: index metadata is specific`, await page.title());
  check((await page.locator("main h1").count()) === 1,
    `${label}: exactly one H1`, await page.locator("main h1").allTextContents());
  check((await page.locator('main a[href^="/predictions/"]').count()) === 40,
    `${label}: first page is capped at 40 fixture cards`,
    await page.locator('main a[href^="/predictions/"]').count());
  const summary = (await page.locator("main").textContent()) || "";
  check(summary.includes("116 upcoming fixtures across 3 competitions"),
    `${label}: schedule summary is accurate`, summary.slice(0, 400));
  check(summary.includes("Showing 1–40 of 116 fixtures"),
    `${label}: pagination range is announced`, summary.match(/Showing[^\n]*/)?.[0]);
  check(summary.includes("Preview only"),
    `${label}: unsupported model fixture is labelled`, summary.includes("Preview only"));
  check((await page.locator("main select").count()) === 0,
    `${label}: competition filter uses the accessible styled control`,
    await page.locator("main select").count());

  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByText("Showing 41–80 of 116 fixtures").waitFor();
  check(await page.getByText("Showing 41–80 of 116 fixtures").isVisible(),
    `${label}: next-page control updates the fixture slice`,
    await page.locator('main a[href^="/predictions/"]').count());

  const competition = page.getByRole("combobox", { name: "Competition" });
  await competition.focus();
  await competition.press("Enter");
  await competition.press("l");
  await competition.press("Enter");
  await page.getByText("40 fixtures", { exact: true }).waitFor();
  check((await competition.textContent())?.includes("La Liga"),
    `${label}: keyboard type-ahead selects a competition`, await competition.textContent());
  check((await page.getByRole("button", { name: "Page 1" }).count()) === 0,
    `${label}: filtering resets to the single first page`,
    await page.locator('main a[href^="/predictions/"]').count());

  await page.screenshot({
    path: `/private/tmp/bankerai-ui-audit/predictions-index-${label.toLowerCase()}.png`,
    fullPage: true,
  });
  await commonViewportChecks(page, events, `${label} index`);
  await context.close();
}

async function auditIndexState(mode, expected, forbidden, label) {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  await setMode(context.request, mode);
  const page = await context.newPage();
  await prepare(page);
  await page.goto(`${baseURL}/predictions`, { waitUntil: "networkidle" });
  const body = (await page.locator("main").textContent()) || "";
  check(body.includes(expected), `${label}: distinct schedule state is explained`, body);
  check(!body.includes(forbidden), `${label}: state is not misreported`, body);
  await context.close();
}

async function auditDetail(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  await setMode(context.request, "loaded");
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/predictions/arsenal-vs-chelsea`, { waitUntil: "networkidle" });

  check((await page.title()) === "Arsenal vs Chelsea Prediction · BankerAI",
    `${label}: fixture metadata is specific`, await page.title());
  check((await page.locator("main h1").count()) === 1,
    `${label}: fixture has exactly one H1`, await page.locator("main h1").allTextContents());
  check((await page.getByRole("heading", { name: "Recent form", level: 2 }).count()) === 1,
    `${label}: form cards have an H2 section owner`, await page.locator("main h2").allTextContents());
  check((await page.locator("main h3").count()) === 2,
    `${label}: both teams have form cards`, await page.locator("main h3").allTextContents());
  check((await page.locator("main h3").first().locator("xpath=following-sibling::div[1]/span").count()) === 5,
    `${label}: only five valid form badges render`,
    await page.locator("main h3").first().locator("xpath=following-sibling::div[1]/span").allTextContents());
  check((await page.locator("main section").filter({ hasText: "Head-to-head" }).locator("li").count()) === 5,
    `${label}: H2H history is capped at five meetings`,
    await page.locator("main section").filter({ hasText: "Head-to-head" }).locator("li").count());
  const body = (await page.locator("main").textContent()) || "";
  check(body.includes("When a selection is published") && !body.includes("publishes each pick"),
    `${label}: publication claims are accurate`, body);
  check(await page.getByRole("link", { name: "Open match predictor" }).isVisible(),
    `${label}: predictable fixture exposes the correctly named action`,
    await page.getByRole("link", { name: "Open match predictor" }).getAttribute("href"));
  const event = await sportsEventData(page) || {};
  check(event["@type"] === "SportsEvent" && event.homeTeam?.name === "Arsenal" && event.awayTeam?.name === "Chelsea",
    `${label}: SportsEvent structured data matches the fixture`, event);

  await page.screenshot({
    path: `/private/tmp/bankerai-ui-audit/prediction-detail-${label.toLowerCase()}.png`,
    fullPage: true,
  });
  await commonViewportChecks(page, events, `${label} detail`);
  await context.close();
}

async function auditPreviewOnly() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await setMode(context.request, "loaded");
  const page = await context.newPage();
  await prepare(page);
  await page.goto(`${baseURL}/predictions/preview-town-vs-sparse-united`, { waitUntil: "networkidle" });
  const body = (await page.locator("main").textContent()) || "";
  check(body.includes("preview-only because the model cannot price both teams"),
    "Preview detail: limitation is explicit", body);
  check((await page.getByRole("link", { name: "Open match predictor" }).count()) === 0,
    "Preview detail: unsupported prediction action is absent",
    await page.getByRole("link", { name: "Open match predictor" }).count());
  check(body.includes("No recent matches on record"),
    "Preview detail: missing team form has an honest empty state", body);
  await context.close();
}

async function auditScriptInjection() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await setMode(context.request, "loaded");
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/predictions/ac-script-script-window-pwned-1-script-vs-safe-fc`, { waitUntil: "networkidle" });
  const pwned = await page.evaluate(() => window.__pwned);
  const event = await sportsEventData(page) || {};
  check(pwned === undefined, "Adversarial detail: upstream team name cannot execute script", pwned);
  check(event.homeTeam?.name.includes("</script>") && event.awayTeam?.name === "Safe FC",
    "Adversarial detail: safe JSON-LD preserves the source text", event);
  check(events.pageErrors.length === 0, "Adversarial detail: no page error", events.pageErrors);
  await context.close();
}

async function auditMissingStates() {
  const notFoundContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await setMode(notFoundContext.request, "loaded");
  const notFoundPage = await notFoundContext.newPage();
  await prepare(notFoundPage);
  const response = await notFoundPage.goto(`${baseURL}/predictions/no-such-vs-team`, { waitUntil: "networkidle" });
  check(response?.status() === 404, "Missing detail: complete feed returns a real 404", response?.status());
  await notFoundContext.close();

  const partialContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await setMode(partialContext.request, "partial");
  const partialPage = await partialContext.newPage();
  await prepare(partialPage);
  const partialResponse = await partialPage.goto(`${baseURL}/predictions/no-such-vs-team`, { waitUntil: "networkidle" });
  const partialBody = (await partialPage.locator("main").textContent()) || "";
  check(partialResponse?.status() === 200 && partialBody.includes("Fixture temporarily unavailable"),
    "Missing detail: incomplete feed avoids a false 404", { status: partialResponse?.status(), partialBody });
  await partialContext.close();
}

await auditIndex({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditIndex(devices["Pixel 7"], "Mobile");
await auditIndexState("empty", "No upcoming fixtures reported", "Fixtures could not be loaded", "Empty index");
await auditIndexState("error", "Fixtures could not be loaded", "No upcoming fixtures reported", "Error index");
await auditIndexState("partial", "this list is incomplete", "No upcoming fixtures reported", "Partial index");
await auditDetail({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditDetail(devices["Pixel 7"], "Mobile");
await auditPreviewOnly();
await auditScriptInjection();
await auditMissingStates();

console.log(JSON.stringify({ page: "/predictions and /predictions/[slug]", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
