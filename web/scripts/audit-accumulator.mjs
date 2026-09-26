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
  const failedRequests = [];
  const badResponses = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText || "unknown";
    if (error !== "net::ERR_ABORTED") failedRequests.push({ url: request.url(), error });
  });
  page.on("response", (response) => {
    if (response.status() >= 400) badResponses.push({ url: response.url(), status: response.status() });
  });
  return { consoleErrors, pageErrors, failedRequests, badResponses };
}

async function buttonSizes(page) {
  return page.locator("button:visible").evaluateAll((buttons) => buttons
    .map((button) => {
      const rect = button.getBoundingClientRect();
      return {
        name: button.getAttribute("aria-label") || button.textContent?.trim(),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    })
    .filter((button) => button.name !== "Open Next.js Dev Tools")
    .filter((button) => button.width < 44 || button.height < 44));
}

const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
await context.addInitScript(() => {
  // Broken local preferences must not make a high-value tool unrenderable.
  localStorage.setItem("bankerai_preferences", "not-json");
});
const page = await context.newPage();
const events = observe(page);
await page.goto(`${baseURL}/accumulator`, { waitUntil: "networkidle" });

check((await page.title()) === "Accumulator Builder · BankerAI", "Accumulator has specific metadata", await page.title());
check((await page.locator("h1").count()) === 1, "Accumulator has one H1", await page.locator("h1").allTextContents());
const headings = await page.locator("h1,h2,h3,h4,h5,h6").evaluateAll((nodes) => nodes.map((node) => ({ level: Number(node.tagName.slice(1)), text: node.textContent?.trim() })));
check(headings.every((heading, index) => index === 0 || heading.level <= headings[index - 1].level + 1), "Accumulator heading order does not skip levels", headings);
check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Desktop Accumulator has no horizontal overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

const coverageToggle = page.getByRole("button", { name: /^View all \d+/ });
if (await coverageToggle.count()) {
  await coverageToggle.click();
  const collapse = page.getByRole("button", { name: /Collapse/ });
  check((await collapse.getAttribute("aria-expanded")) === "true", "Coverage details expose expanded state", await collapse.getAttribute("aria-expanded"));
  await collapse.click();
  check((await page.getByRole("button", { name: /^View all \d+/ }).getAttribute("aria-expanded")) === "false", "Coverage details collapse cleanly", "collapsed");
}

const dateGroup = page.getByRole("group", { name: "Fixture date" });
check(await dateGroup.isVisible(), "Fixture date filter loads with the pool", "visible");
const enabledDateButtons = dateGroup.locator("button:not([disabled])");
const enabledCount = await enabledDateButtons.count();
check(enabledCount > 0, "At least one fixture window is actionable", enabledCount);
for (let i = 0; i < enabledCount; i += 1) {
  const button = enabledDateButtons.nth(i);
  const label = await button.textContent();
  await button.click();
  check((await button.getAttribute("aria-pressed")) === "true", `Date window exposes selected state: ${label?.trim()}`, await button.getAttribute("aria-pressed"));
}

const explainer = page.getByRole("heading", { name: "Before you build one" });
check(await explainer.isVisible(), "Risk explainer remains visible before the paywall", await explainer.textContent());
check(await page.getByText(/Five strong legs is a coin-flip/i).isVisible(), "Accumulator compounding risk is explained", "85% compounding example visible");
const observed = page.locator("p").filter({ hasText: /What actually happened\./i });
if (await observed.count()) {
  check(/\d+ of \d+ days/.test((await observed.textContent()) || ""), "Observed backtest statement includes its denominator", await observed.textContent());
}

const paywall = page.getByRole("heading", { name: "Sign in to build accumulators" });
check(await paywall.isVisible(), "Signed-out builder has an explicit account gate", await paywall.textContent());
check((await page.getByRole("link", { name: "Sign in" }).getAttribute("href")) === "/login", "Sign-in CTA has the correct destination", await page.getByRole("link", { name: "Sign in" }).getAttribute("href"));
check((await page.getByRole("link", { name: "Compare all tiers" }).getAttribute("href")) === "/pricing", "Tier comparison CTA has the correct destination", await page.getByRole("link", { name: "Compare all tiers" }).getAttribute("href"));
check((await page.getByText(/Copy the code|minimal risk|monthly 1-on-1|monthly review credit|All \(14d\)|weekly refresh \(Thursday\)/i).count()) === 0, "Accumulator contains no unsupported or stale promises", await page.getByText(/Copy the code|minimal risk|monthly 1-on-1|monthly review credit|All \(14d\)|weekly refresh \(Thursday\)/i).allTextContents());

const desktopSmallButtons = await buttonSizes(page);
check(desktopSmallButtons.length === 0, "Accumulator buttons meet 44px touch targets", desktopSmallButtons);
await page.screenshot({ path: "/private/tmp/bankerai-ui-audit/accumulator-desktop.png", fullPage: true });

await page.waitForTimeout(300);
check(events.consoleErrors.length === 0, "Accumulator has no console errors", events.consoleErrors);
check(events.pageErrors.length === 0, "Accumulator has no page errors", events.pageErrors);
check(events.failedRequests.length === 0, "Accumulator has no failed requests", events.failedRequests);
check(events.badResponses.length === 0, "Accumulator has no error HTTP responses", events.badResponses);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = observe(mobile);
await mobile.goto(`${baseURL}/accumulator`, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Mobile Accumulator has no horizontal overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
const mobileSmallButtons = await buttonSizes(mobile);
check(mobileSmallButtons.length === 0, "Mobile Accumulator buttons meet 44px touch targets", mobileSmallButtons);
check(mobileEvents.consoleErrors.length === 0, "Mobile Accumulator has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile Accumulator has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile Accumulator has no failed requests", mobileEvents.failedRequests);
check(mobileEvents.badResponses.length === 0, "Mobile Accumulator has no error HTTP responses", mobileEvents.badResponses);
await mobile.screenshot({ path: "/private/tmp/bankerai-ui-audit/accumulator-mobile.png", fullPage: true });

console.log(JSON.stringify({ page: "/accumulator", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
