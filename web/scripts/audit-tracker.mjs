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

async function undersizedButtons(page) {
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
await page.goto(`${baseURL}/tracker`, { waitUntil: "networkidle" });

check((await page.title()) === "Personal Bet Tracker · BankerAI", "Tracker has specific metadata", await page.title());
check((await page.locator("h1").count()) === 1, "Tracker has one H1", await page.locator("h1").allTextContents());
check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Desktop Tracker has no horizontal overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

// A customer or extension can leave malformed local state. The page must
// recover to defaults instead of crashing its statistics calculations.
await page.evaluate(() => {
  localStorage.setItem("bankerai_bets", JSON.stringify({ not: "an array" }));
  localStorage.setItem("bankerai_bankroll", "NaN");
});
await page.reload({ waitUntil: "networkidle" });
check((await page.getByLabel("Your bankroll").inputValue()) === "10000", "Invalid bankroll storage falls back safely", await page.getByLabel("Your bankroll").inputValue());
check(await page.getByText("No bets logged yet.", { exact: false }).isVisible(), "Invalid bet storage falls back to an empty log", "empty state visible");
await page.evaluate(() => {
  localStorage.removeItem("bankerai_bets");
  localStorage.removeItem("bankerai_bankroll");
});
await page.reload({ waitUntil: "networkidle" });

await page.getByRole("button", { name: "Log a bet" }).click();
const formToggle = page.getByRole("button", { name: "Close" });
check((await formToggle.getAttribute("aria-expanded")) === "true", "Log form exposes expanded state", await formToggle.getAttribute("aria-expanded"));
await page.getByRole("button", { name: "Save bet" }).click();
const selectionError = page.getByText("Enter the selection you placed.", { exact: true });
check(await selectionError.isVisible(), "Empty form explains the first required field", await selectionError.textContent());

await page.getByLabel("Selection *").fill("Audit custom bet");
await page.getByLabel("Bookmaker odds (decimal) *").fill("1");
await page.getByLabel("Stake (₦) *").fill("-50");
await page.getByRole("button", { name: "Save bet" }).click();
const oddsError = page.getByText(/valid decimal bookmaker odds/, { exact: true });
check(await oddsError.isVisible(), "Impossible odds are rejected", await oddsError.textContent());

await page.getByLabel("Bookmaker odds (decimal) *").fill("2.20");
await page.getByRole("button", { name: "Save bet" }).click();
const stakeError = page.getByText(/stake greater than ₦0/, { exact: true });
check(await stakeError.isVisible(), "Negative stakes are rejected", await stakeError.textContent());

await page.getByLabel("Stake (₦) *").fill("1000");
await page.getByLabel("Bookmaker", { exact: true }).fill("Audit Book");
await page.getByRole("button", { name: "Save bet" }).click();
check(await page.getByText("Audit custom bet", { exact: true }).isVisible(), "Valid custom bet is logged", "custom row visible");
check((await page.evaluate(() => JSON.parse(localStorage.getItem("bankerai_bets") || "[]").length)) === 1, "Logged bet persists locally", await page.evaluate(() => JSON.parse(localStorage.getItem("bankerai_bets") || "[]")));

const filters = page.getByRole("group", { name: "Filter bets" });
await filters.getByRole("button", { name: "settled" }).click();
check((await filters.getByRole("button", { name: "settled" }).getAttribute("aria-pressed")) === "true", "Bet filter exposes selected state", await filters.getByRole("button", { name: "settled" }).getAttribute("aria-pressed"));
check(await page.getByText("No settled bets.").isVisible(), "Empty filtered state is explicit", await page.getByText("No settled bets.").textContent());
await filters.getByRole("button", { name: "all" }).click();

const customRow = page.getByText("Audit custom bet", { exact: true }).locator("xpath=ancestor::div[contains(@class,'card')][1]");
await customRow.getByRole("button", { name: "Won" }).click();
check(await customRow.getByText("WIN", { exact: true }).isVisible(), "Pending bet can be settled as won", "WIN visible");
check(await page.getByText("+₦1,200", { exact: true }).first().isVisible(), "Personal profit uses the recorded stake and bookmaker odds", "+₦1,200");

const usePick = page.getByRole("button", { name: "Use this pick" }).first();
check(await usePick.isVisible(), "Upcoming model picks can prefill the tracker", "Use this pick visible");
await usePick.click();
const linkedSelection = await page.getByLabel("Selection *").inputValue();
check(Boolean(linkedSelection), "Linked pick prefills its selection", linkedSelection);
check(await page.getByText(/Model fair odds: .*reference only/).isVisible(), "Linked form labels fair odds as reference, not a bookmaker price", await page.getByText(/Model fair odds:/).textContent());
if (!(await page.getByLabel("Bookmaker odds (decimal) *").inputValue())) {
  await page.getByLabel("Bookmaker odds (decimal) *").fill("2.50");
}
await page.getByLabel("Stake (₦) *").fill("500");
await page.getByRole("button", { name: "Save bet" }).click();

const pendingRows = page.getByRole("button", { name: "Push" });
check((await pendingRows.count()) === 1, "Linked bet is recorded once", await pendingRows.count());
await pendingRows.first().click();
check(await page.getByText("100.0%", { exact: true }).isVisible(), "Push is excluded from the personal win-rate denominator", await page.getByText("100.0%", { exact: true }).textContent());
check(await page.getByText("1W", { exact: true }).first().isVisible(), "Push preserves the last decisive streak", await page.getByText("1W", { exact: true }).first().textContent());

await page.reload({ waitUntil: "networkidle" });
check(await page.getByText("Audit custom bet", { exact: true }).isVisible(), "Bet log survives reload", "custom bet restored");
const deleteButton = page.getByRole("button", { name: "Delete Audit custom bet" });
await deleteButton.click();
check(await page.getByText("Audit custom bet", { exact: true }).isVisible(), "First delete action does not remove data", "row remains");
const confirmDelete = page.getByRole("button", { name: "Confirm delete Audit custom bet" });
check(await confirmDelete.isVisible(), "Delete requires an explicit second action", await confirmDelete.getAttribute("aria-label"));
await confirmDelete.click();
check(!(await page.getByText("Audit custom bet", { exact: true }).isVisible()), "Confirmed delete removes only the selected bet", "row removed");

check((await page.getByText(/Kelly stakes for this weekend|\+ Log ₦0|You're beating the model|Model would have done better/i).count()) === 0, "Tracker contains no misleading fair-odds Kelly or competitive claims", await page.getByText(/Kelly stakes for this weekend|\+ Log ₦0|You're beating the model|Model would have done better/i).allTextContents());
const desktopSmall = await undersizedButtons(page);
check(desktopSmall.length === 0, "Tracker buttons meet 44px touch targets", desktopSmall);
await page.screenshot({ path: "/private/tmp/bankerai-ui-audit/tracker-desktop.png", fullPage: true });

await page.waitForTimeout(300);
check(events.consoleErrors.length === 0, "Tracker has no console errors", events.consoleErrors);
check(events.pageErrors.length === 0, "Tracker has no page errors", events.pageErrors);
check(events.failedRequests.length === 0, "Tracker has no failed requests", events.failedRequests);
check(events.badResponses.length === 0, "Tracker has no error HTTP responses", events.badResponses);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = observe(mobile);
await mobile.goto(`${baseURL}/tracker`, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Mobile Tracker has no horizontal overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
const mobileSmall = await undersizedButtons(mobile);
check(mobileSmall.length === 0, "Mobile Tracker buttons meet 44px touch targets", mobileSmall);
check(mobileEvents.consoleErrors.length === 0, "Mobile Tracker has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile Tracker has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile Tracker has no failed requests", mobileEvents.failedRequests);
check(mobileEvents.badResponses.length === 0, "Mobile Tracker has no error HTTP responses", mobileEvents.badResponses);
await mobile.screenshot({ path: "/private/tmp/bankerai-ui-audit/tracker-mobile.png", fullPage: true });

console.log(JSON.stringify({ page: "/tracker", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
