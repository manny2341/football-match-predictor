import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3000";
const browser = await chromium.launch({ headless: true });
const checks = [];
const findings = [];

function check(condition, name, evidence) {
  checks.push({ name, pass: Boolean(condition), evidence });
  if (!condition) findings.push({ name, evidence });
}

async function observe(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText || "unknown";
    if (error !== "net::ERR_ABORTED") failedRequests.push({ url: request.url(), error });
  });
  return { consoleErrors, pageErrors, failedRequests };
}

const desktopContext = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  colorScheme: "dark",
});
await desktopContext.addInitScript(() => {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async (payload) => sessionStorage.setItem("audit-share", JSON.stringify(payload)),
  });
});
const page = await desktopContext.newPage();
const events = await observe(page);
await page.goto(`${baseURL}/picks`, { waitUntil: "networkidle" });

check((await page.locator("h1").count()) === 1, "Picks has one H1", await page.locator("h1").allTextContents());
const headingLevels = await page.locator("h1,h2,h3,h4,h5,h6").evaluateAll((nodes) => nodes.map((node) => Number(node.tagName.slice(1))));
check(headingLevels.every((level, index) => index === 0 || level <= headingLevels[index - 1] + 1), "Picks heading order does not skip levels", headingLevels);
check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Desktop Picks has no horizontal overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

const coverageToggle = page.getByRole("button", { name: /^View all \d+/ });
if (await coverageToggle.count()) {
  await coverageToggle.click();
  const collapseCoverage = page.getByRole("button", { name: /Collapse/ });
  check((await collapseCoverage.getAttribute("aria-expanded")) === "true", "Coverage list expands with state exposed", await collapseCoverage.textContent());
  await collapseCoverage.click();
  const collapsedCoverage = page.getByRole("button", { name: /^View all \d+/ });
  check((await collapsedCoverage.getAttribute("aria-expanded")) === "false", "Coverage list collapses", await collapsedCoverage.getAttribute("aria-expanded"));
}

const dateGroup = page.getByRole("group", { name: "Fixture date" });
const today = dateGroup.getByRole("button", { name: /^Today/ });
await today.click();
check((await today.getAttribute("aria-pressed")) === "true", "Date filter exposes selected state", await today.getAttribute("aria-pressed"));
const disabledDates = await dateGroup.locator("button:disabled").count();
check(disabledDates > 0, "Empty date windows are disabled", disabledDates);
await dateGroup.getByRole("button", { name: /^All \(1 month\)/ }).click();

const confidenceGroup = page.getByRole("group", { name: "Minimum estimated chance" });
const confidence80 = confidenceGroup.getByRole("button", { name: "80%+" });
await confidence80.click();
check((await confidence80.getAttribute("aria-pressed")) === "true", "Estimated-chance filter exposes selected state", await confidence80.getAttribute("aria-pressed"));
await confidenceGroup.getByRole("button", { name: "Reset" }).click();
check((await confidence80.getAttribute("aria-pressed")) === "false", "Estimated-chance reset clears state", await confidence80.getAttribute("aria-pressed"));

const marketGroup = page.getByRole("group", { name: "Market" });
await marketGroup.getByRole("button", { name: "Full-time (1X2)" }).click();
const filterEmpty = page.getByRole("heading", { name: "No picks match these filters" });
await filterEmpty.waitFor();
check(await filterEmpty.isVisible(), "Impossible filter combination explains empty result", await filterEmpty.textContent());
await page.getByRole("button", { name: /Clear all filters/ }).click();
await page.locator("article").first().waitFor();
check((await page.locator("article").count()) > 0, "Empty-state CTA actually restores picks", await page.locator("article").count());

const firstCard = page.locator("article").first();
const reasonToggle = firstCard.getByRole("button", { name: /Show \d+ more reason/ });
if (await reasonToggle.count()) {
  await reasonToggle.click();
  const showLessReasons = firstCard.getByRole("button", { name: "Show less" });
  check((await showLessReasons.getAttribute("aria-expanded")) === "true", "Reason panel expands with state exposed", await showLessReasons.getAttribute("aria-expanded"));
  await showLessReasons.click();
  const collapsedReasons = firstCard.getByRole("button", { name: /Show \d+ more reason/ });
  check((await collapsedReasons.getAttribute("aria-expanded")) === "false", "Reason panel collapses", await collapsedReasons.getAttribute("aria-expanded"));
}

await firstCard.getByRole("button", { name: "Share prediction" }).click();
const shared = await page.evaluate(() => sessionStorage.getItem("audit-share"));
check(Boolean(shared && JSON.parse(shared).url), "Share sends a usable URL through the native share path", shared ? JSON.parse(shared) : null);

const save = firstCard.getByRole("button", { name: "Save pick" });
const favourite = firstCard.getByRole("button", { name: "Favourite pick" });
await save.click();
await favourite.click();
check((await save.getAttribute("aria-pressed")) === "true", "Save exposes pressed state", await save.getAttribute("aria-pressed"));
check((await favourite.getAttribute("aria-pressed")) === "true", "Favourite exposes pressed state", await favourite.getAttribute("aria-pressed"));
await page.reload({ waitUntil: "networkidle" });
const reloadedCard = page.locator("article").first();
const unsave = reloadedCard.getByRole("button", { name: "Unsave pick" });
const unfavourite = reloadedCard.getByRole("button", { name: "Unfavourite pick" });
await unsave.waitFor();
check((await unsave.getAttribute("aria-pressed")) === "true", "Saved pick persists across reload", await unsave.getAttribute("aria-pressed"));
check((await unfavourite.getAttribute("aria-pressed")) === "true", "Favourite persists across reload", await unfavourite.getAttribute("aria-pressed"));
await unsave.click();
await unfavourite.click();

const coachLauncher = reloadedCard.getByRole("button", { name: "Ask the Coach" });
await coachLauncher.focus();
await coachLauncher.click();
const coachDialog = page.getByRole("dialog", { name: /THE COACH/i });
await coachDialog.waitFor();
check(await coachDialog.isVisible() && (await coachDialog.getAttribute("aria-modal")) === "true", "Coach opens as an accessible modal", await coachDialog.getAttribute("aria-modal"));
check(await coachDialog.evaluate((dialog) => dialog.contains(document.activeElement)), "Coach moves focus inside modal", await page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent));
check((await page.locator("body").evaluate((body) => body.style.overflow)) === "hidden", "Coach locks background scroll", await page.locator("body").evaluate((body) => body.style.overflow));
await page.keyboard.press("Escape");
check(!(await coachDialog.isVisible()), "Coach closes with Escape", "dialog hidden");
await page.waitForFunction(() =>
  document.activeElement?.tagName === "BUTTON"
  && document.activeElement?.textContent?.includes("Ask the Coach"),
);
check(
  await coachLauncher.evaluate((button) => document.activeElement === button),
  "Coach restores focus to its launcher",
  await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    label: document.activeElement?.getAttribute("aria-label"),
    text: document.activeElement?.textContent?.trim().slice(0, 100),
  })),
);

check((await page.getByText(/WhatsApp VIP group/i).count()) === 0, "Picks contains no unimplemented VIP-group promise", await page.getByText(/WhatsApp VIP group/i).allTextContents());
check((await page.getByText(/very rarely misses|91%\+ historical win-rate|safest play|highest-EV output/i).count()) === 0, "Pick reasons contain no unsupported performance claims", await page.getByText(/very rarely misses|91%\+ historical win-rate|safest play|highest-EV output/i).allTextContents());
check((await page.getByRole("slider").count()) === 0, "Free plan does not show an inoperative paid feed-size slider", await page.getByRole("slider").count());

const undersizedDesktopButtons = await page.locator("button:visible").evaluateAll((buttons) => buttons
  .map((button) => {
    const rect = button.getBoundingClientRect();
    return { name: button.getAttribute("aria-label") || button.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
  })
  .filter((button) => button.name !== "Open Next.js Dev Tools")
  .filter((button) => button.width < 44 || button.height < 44));
check(undersizedDesktopButtons.length === 0, "Picks buttons meet 44px touch target", undersizedDesktopButtons);

await page.waitForTimeout(300);
check(events.consoleErrors.length === 0, "Picks has no console errors", events.consoleErrors);
check(events.pageErrors.length === 0, "Picks has no page errors", events.pageErrors);
check(events.failedRequests.length === 0, "Picks has no failed requests", events.failedRequests);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = await observe(mobile);
await mobile.goto(`${baseURL}/picks`, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Mobile Picks has no horizontal overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
const mobileButtons = await mobile.locator("button:visible").evaluateAll((buttons) => buttons
  .map((button) => {
    const rect = button.getBoundingClientRect();
    return { name: button.getAttribute("aria-label") || button.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
  })
  .filter((button) => button.name !== "Open Next.js Dev Tools")
  .filter((button) => button.width < 44 || button.height < 44));
check(mobileButtons.length === 0, "Mobile Picks buttons meet 44px touch target", mobileButtons);
check(mobileEvents.consoleErrors.length === 0, "Mobile Picks has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile Picks has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile Picks has no failed requests", mobileEvents.failedRequests);

console.log(JSON.stringify({ page: "/picks", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
