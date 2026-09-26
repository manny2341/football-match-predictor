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
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText || "unknown";
    if (error !== "net::ERR_ABORTED") failedRequests.push({ url: request.url(), error });
  });
  return { consoleErrors, pageErrors, failedRequests };
}

async function smallTargets(page) {
  return page.locator("button:visible, a:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function signedOutRedirect(page, tier) {
  await page.goto(`${baseURL}/subscribe/${tier}`, { waitUntil: "networkidle" });
  await page.waitForURL((url) => url.pathname === "/login", { timeout: 10_000 });
  const url = new URL(page.url());
  check(url.pathname === "/login", `${tier}: signed-out visitor reaches login`, page.url());
  check(url.searchParams.get("next") === `/subscribe/${tier}`, `${tier}: login preserves the intended checkout route`, url.searchParams.get("next"));
  check((await page.locator("h1").count()) === 1, `${tier}: login destination has one H1`, await page.locator("h1").allTextContents());
}

const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
const desktop = await desktopContext.newPage();
const desktopEvents = observe(desktop);

await desktop.goto(`${baseURL}/subscribe/not-a-plan`, { waitUntil: "networkidle" });
await desktop.waitForTimeout(700);
check(new URL(desktop.url()).pathname === "/subscribe/not-a-plan", "Unknown tier is not hidden behind authentication", desktop.url());
check(await desktop.getByRole("heading", { name: "Unknown tier" }).isVisible(), "Unknown tier has a clear error state", await desktop.locator("main").textContent());
check((await desktop.getByRole("link", { name: /Compare plans/ }).getAttribute("href")) === "/pricing", "Unknown tier recovers to plan comparison", await desktop.getByRole("link", { name: /Compare plans/ }).getAttribute("href"));
check(!(await desktop.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Unknown tier has no desktop overflow", await desktop.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
check((await smallTargets(desktop)).length === 0, "Unknown tier desktop targets are at least 44px", await smallTargets(desktop));
await desktop.screenshot({ path: "/private/tmp/bankerai-ui-audit/subscribe-unknown-desktop.png", fullPage: true });

for (const tier of ["silver", "gold", "diamond", "free"]) await signedOutRedirect(desktop, tier);

await desktop.goto(`${baseURL}/subscribe/callback`, { waitUntil: "networkidle" });
check(await desktop.getByRole("heading", { name: "Payment reference missing" }).isVisible(), "Direct callback visit explains the missing reference without claiming a failed charge", await desktop.locator("main").textContent());
check((await desktop.getByText(/Payment didn't go through/i).count()) === 0, "Direct callback visit does not report a payment failure", await desktop.getByText(/Payment didn't go through/i).allTextContents());
check((await desktop.getByRole("link", { name: "Back to pricing" }).getAttribute("href")) === "/pricing", "Direct callback visit has a safe recovery route", await desktop.getByRole("link", { name: "Back to pricing" }).getAttribute("href"));

await desktop.goto(`${baseURL}/subscribe/callback?reference=fake-reference&tier=javascript:alert(1)`, { waitUntil: "networkidle" });
check(await desktop.getByRole("heading", { name: "We couldn't confirm this yet" }).isVisible(), "Signed-out callback with a reference avoids a false decline", await desktop.locator("main").textContent());
check((await desktop.getByRole("link", { name: "Check my account" }).getAttribute("href")) === "/account", "Unconfirmed callback routes to account verification", await desktop.getByRole("link", { name: "Check my account" }).getAttribute("href"));

await desktop.goto(`${baseURL}/subscribe/crypto/not-a-real-payment`, { waitUntil: "networkidle" });
await desktop.waitForURL((url) => url.pathname === "/login", { timeout: 10_000 });
const cryptoLogin = new URL(desktop.url());
check(cryptoLogin.searchParams.get("next") === "/subscribe/crypto/not-a-real-payment", "Signed-out crypto status preserves its return route", cryptoLogin.searchParams.get("next"));
check(desktopEvents.consoleErrors.length === 0, "Subscription signed-out flows have no console errors", desktopEvents.consoleErrors);
check(desktopEvents.pageErrors.length === 0, "Subscription signed-out flows have no page errors", desktopEvents.pageErrors);
check(desktopEvents.failedRequests.length === 0, "Subscription signed-out flows have no failed requests", desktopEvents.failedRequests);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = observe(mobile);
await mobile.goto(`${baseURL}/subscribe/not-a-plan`, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Unknown tier has no mobile overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
check((await smallTargets(mobile)).length === 0, "Unknown tier mobile targets are at least 44px", await smallTargets(mobile));
await mobile.screenshot({ path: "/private/tmp/bankerai-ui-audit/subscribe-unknown-mobile.png", fullPage: true });
await signedOutRedirect(mobile, "silver");
check(mobileEvents.consoleErrors.length === 0, "Mobile subscription flow has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile subscription flow has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile subscription flow has no failed requests", mobileEvents.failedRequests);

console.log(JSON.stringify({ page: "/subscribe/[tier]", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
