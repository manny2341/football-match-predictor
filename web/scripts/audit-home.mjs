import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3000";
const browser = await chromium.launch({ headless: true });
const findings = [];
const checks = [];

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
const desktop = await desktopContext.newPage();
const desktopEvents = await observe(desktop);
await desktop.goto(baseURL, { waitUntil: "networkidle" });

check((await desktop.locator("h1").count()) === 1, "Homepage has one H1", await desktop.locator("h1").allTextContents());
check(!(await desktop.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Desktop has no horizontal overflow", await desktop.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

const theme = desktop.getByRole("button", { name: "Switch to light mode" });
for (let index = 0; index < 6; index += 1) {
  await theme.click();
  await desktop.getByRole("button", { name: "Switch to dark mode" }).click();
}
check(!(await desktop.locator("html").evaluate((element) => element.classList.contains("light"))), "Theme survives repeated toggles", "12 alternating clicks returned to dark mode");

const more = desktop.getByRole("button", { name: "More", exact: true });
await more.focus();
await more.press("Enter");
check((await more.getAttribute("aria-expanded")) === "true", "Desktop More opens by keyboard", await more.getAttribute("aria-expanded"));
check((await desktop.locator("#desktop-more-navigation a").count()) > 0, "Desktop More exposes navigation links", await desktop.locator("#desktop-more-navigation a").allTextContents());
await desktop.keyboard.press("Escape");
check((await more.getAttribute("aria-expanded")) === "false", "Desktop More closes with Escape", await more.getAttribute("aria-expanded"));
check(await more.evaluate((element) => document.activeElement === element), "Desktop More retains focus after Escape", await desktop.evaluate(() => document.activeElement?.textContent));

const guideStart = desktop.getByRole("button", { name: /Show me around/i });
if (await guideStart.count()) {
  await guideStart.focus();
  await guideStart.click();
  const guideDialog = desktop.getByRole("dialog");
  const guideTitle = await guideDialog.locator("#guide-title").textContent();
  check(
    await guideDialog.isVisible() && (await guideDialog.getAttribute("aria-labelledby")) === "guide-title" && Boolean(guideTitle?.trim()),
    "Guide opens as an accessible dialog",
    { ariaModal: await guideDialog.getAttribute("aria-modal"), ariaLabelledBy: await guideDialog.getAttribute("aria-labelledby"), title: guideTitle },
  );
  check((await desktop.locator("body").evaluate((element) => element.style.overflow)) === "hidden", "Guide locks background scroll", await desktop.locator("body").evaluate((element) => element.style.overflow));
  await desktop.keyboard.press("Escape");
  check(!(await guideDialog.isVisible()), "Guide closes with Escape", "dialog hidden");
  check(await guideStart.evaluate((element) => document.activeElement === element), "Guide restores focus to launcher", await desktop.evaluate(() => document.activeElement?.textContent));
}

const laLiga = desktop.getByRole("radio", { name: "La Liga", exact: true }).first();
await laLiga.click();
check((await laLiga.getAttribute("aria-checked")) === "true", "League selector updates selection", await laLiga.getAttribute("aria-checked"));

const fixtureList = desktop.getByRole("list", { name: /Upcoming fixtures/ });
await fixtureList.waitFor();
const initialFixtureCount = await fixtureList.locator("button[data-fixture]").count();
check(initialFixtureCount <= 6, "Homepage fixture schedule opens in a compact window", initialFixtureCount);
const showMoreFixtures = desktop.getByRole("button", { name: /^Show \d+ more$/ });
await showMoreFixtures.click();
const expandedFixtureCount = await fixtureList.locator("button[data-fixture]").count();
check(expandedFixtureCount > initialFixtureCount, "Fixture schedule reveals more on request", { initialFixtureCount, expandedFixtureCount });

const payGroup = desktop.getByRole("radiogroup", { name: /Continuing with/i });
await payGroup.scrollIntoViewIfNeeded();
const silver = payGroup.getByRole("radio", { name: "Silver" });
await silver.focus();
await silver.press("ArrowRight");
const gold = payGroup.getByRole("radio", { name: "Gold" });
check((await gold.getAttribute("aria-checked")) === "true", "Payment plan radios support arrow keys", await gold.getAttribute("aria-checked"));
await gold.press("End");
const diamond = payGroup.getByRole("radio", { name: "Diamond" });
check((await diamond.getAttribute("aria-checked")) === "true", "Payment plan radios support End", await diamond.getAttribute("aria-checked"));

const choosePaystack = desktop.getByRole("button", { name: "Choose Paystack" });
await choosePaystack.click();
check(await desktop.getByText("Selected", { exact: true }).isVisible(), "Payment method exposes selected state", "Selected label visible");
const continuePaystack = desktop.getByRole("button", { name: "Continue with Paystack" });
check(await continuePaystack.isVisible(), "Payment method separates selection from checkout", await continuePaystack.textContent());
await continuePaystack.click();
await desktop.waitForURL(/\/subscribe\/diamond\?pay=paystack$/);
check(new URL(desktop.url()).pathname === "/subscribe/diamond", "Payment CTA preserves chosen plan", desktop.url());
await desktop.goBack({ waitUntil: "networkidle" });
await desktop.waitForTimeout(250);

check(desktopEvents.consoleErrors.length === 0, "Homepage has no console errors", desktopEvents.consoleErrors);
check(desktopEvents.pageErrors.length === 0, "Homepage has no page errors", desktopEvents.pageErrors);
check(desktopEvents.failedRequests.length === 0, "Homepage has no failed requests", desktopEvents.failedRequests);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = await observe(mobile);
await mobile.goto(baseURL, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Mobile has no horizontal overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

const mobileMore = mobile.getByRole("button", { name: "More options" }).first();
await mobileMore.focus();
await mobileMore.press("Enter");
const mobileDialog = mobile.getByRole("dialog", { name: /More/i });
check(await mobileDialog.isVisible(), "Mobile More opens by keyboard", await mobileDialog.getAttribute("aria-modal"));
await mobile.keyboard.press("Escape");
check(!(await mobileDialog.isVisible()), "Mobile More closes with Escape", "dialog hidden");
check(await mobileMore.evaluate((element) => document.activeElement === element), "Mobile More restores focus", await mobile.evaluate(() => document.activeElement?.getAttribute("aria-label")));

const undersizedButtons = await mobile.locator("button:visible").evaluateAll((buttons) => buttons
  .map((button) => {
    const rect = button.getBoundingClientRect();
    return { name: button.getAttribute("aria-label") || button.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
  })
  .filter((button) => button.name !== "Open Next.js Dev Tools")
  .filter((button) => button.width < 44 || button.height < 44));
check(undersizedButtons.length === 0, "Mobile buttons meet 44px touch target", undersizedButtons);
check(mobileEvents.consoleErrors.length === 0, "Mobile homepage has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile homepage has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile homepage has no failed requests", mobileEvents.failedRequests);

console.log(JSON.stringify({ page: "/", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
