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

async function smallButtons(page) {
  return page.locator("button:visible").evaluateAll((buttons) => buttons
    .map((button) => {
      const rect = button.getBoundingClientRect();
      return { name: button.getAttribute("aria-label") || button.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
    })
    .filter((button) => button.name !== "Open Next.js Dev Tools")
    .filter((button) => button.width < 44 || button.height < 44));
}

const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
const page = await context.newPage();
const events = observe(page);
await page.goto(`${baseURL}/coach?q=${encodeURIComponent('<img src=x onerror=alert(1)>')}`, { waitUntil: "networkidle" });

check((await page.title()) === "Ask the Coach · BankerAI", "Coach has specific metadata", await page.title());
check((await page.locator("h1").count()) === 1, "Coach has one H1", await page.locator("h1").allTextContents());
const headings = await page.locator("h1,h2,h3,h4,h5,h6").evaluateAll((nodes) => nodes.map((node) => ({ level: Number(node.tagName.slice(1)), text: node.textContent?.trim() })));
check(headings.every((heading, index) => index === 0 || heading.level <= headings[index - 1].level + 1), "Coach heading order does not skip levels", headings);
check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Desktop Coach has no horizontal overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
check(await page.getByRole("heading", { name: "Log in to Ask the Coach" }).isVisible(), "Signed-out Coach clearly explains its gate", "login gate visible");
const coachLogin = page.getByRole("main").getByRole("link", { name: "Log in" });
check((await coachLogin.getAttribute("href")) === "/login?next=/coach", "Coach login preserves the return route", await coachLogin.getAttribute("href"));
check((await page.getByText(/never guesses|< 8s median|grounded in real match data — no guesses/i).count()) === 0, "Coach avoids absolute or unsupported response claims", await page.getByText(/never guesses|< 8s median|grounded in real match data — no guesses/i).allTextContents());
check(!(await page.locator('img[src="x"]').count()), "Coach query text cannot inject markup", await page.locator('img[src="x"]').count());

const endpointResults = await page.evaluate(async () => {
  const coach = await fetch("/api/coach", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text: "Hello" }] }] }),
  });
  const audit = await fetch("/api/audit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ audit: { legs: [{ index: 0, leg: {} }] } }),
  });
  const form = new FormData();
  form.append("audio", new Blob(["test"], { type: "audio/webm" }), "voice.webm");
  const transcribe = await fetch("/api/transcribe", { method: "POST", body: form });
  return Promise.all([coach, audit, transcribe].map(async (response) => ({
    status: response.status,
    body: await response.json(),
  })));
});
check(endpointResults.every((result) => result.status === 401 && result.body.error === "login_required"), "All paid AI endpoints reject missing identity before model use", endpointResults);

const desktopSmall = await smallButtons(page);
check(desktopSmall.length === 0, "Coach buttons meet 44px touch targets", desktopSmall);
await page.screenshot({ path: "/private/tmp/bankerai-ui-audit/coach-desktop.png", fullPage: true });

await page.waitForTimeout(300);
const expected401Urls = new Set(["/api/coach", "/api/audit", "/api/transcribe"]);
const unexpectedConsoleErrors = events.consoleErrors.filter((message) => !message.includes("status of 401"));
const unexpectedResponses = events.badResponses.filter((response) => {
  const pathname = new URL(response.url).pathname;
  return !(response.status === 401 && expected401Urls.has(pathname));
});
check(unexpectedConsoleErrors.length === 0, "Coach has no unexpected console errors", unexpectedConsoleErrors);
check(events.pageErrors.length === 0, "Coach has no page errors", events.pageErrors);
check(events.failedRequests.length === 0, "Coach has no failed requests", events.failedRequests);
check(unexpectedResponses.length === 0, "Coach has no unexpected error HTTP responses", unexpectedResponses);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = observe(mobile);
await mobile.goto(`${baseURL}/coach`, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Mobile Coach has no horizontal overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
const mobileSmall = await smallButtons(mobile);
check(mobileSmall.length === 0, "Mobile Coach buttons meet 44px touch targets", mobileSmall);
check(mobileEvents.consoleErrors.length === 0, "Mobile Coach has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile Coach has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile Coach has no failed requests", mobileEvents.failedRequests);
check(mobileEvents.badResponses.length === 0, "Mobile Coach has no error HTTP responses", mobileEvents.badResponses);
await mobile.screenshot({ path: "/private/tmp/bankerai-ui-audit/coach-mobile.png", fullPage: true });

console.log(JSON.stringify({ page: "/coach", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
