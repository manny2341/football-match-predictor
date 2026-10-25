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
await page.goto(`${baseURL}/track-record`, { waitUntil: "networkidle" });

check((await page.title()) === "Track Record — Every Pick, Won and Lost · BankerAI", "Track Record has specific metadata", await page.title());
check((await page.locator("h1").count()) === 1, "Track Record has one H1", await page.locator("h1").allTextContents());
const headings = await page.locator("h1,h2,h3,h4,h5,h6").evaluateAll((nodes) => nodes.map((node) => ({ level: Number(node.tagName.slice(1)), text: node.textContent?.trim() })));
check(headings.every((heading, index) => index === 0 || heading.level <= headings[index - 1].level + 1), "Track Record heading order does not skip levels", headings);
check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Desktop Track Record has no page overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

const status = page.getByRole("status").first();
check(await status.isVisible(), "Grading freshness is stated", (await status.textContent())?.trim());
check(await page.getByRole("heading", { name: "Overall record" }).isVisible(), "Overall unfiltered ledger summary is visible", "heading visible");
const winRateStat = page.getByText("Win rate", { exact: true }).first().locator("..");
check(/of\s+\d+/.test((await winRateStat.textContent()) || ""), "Published win rate includes its denominator", await winRateStat.textContent());
check((await page.getByText(/ROI per bet|Profit \/ loss|Total P&L|Silver\+ guarantee|following week free|Cumulative P&L/i).count()) === 0, "Track Record publishes no unsupported ROI, profit, or performance guarantee", await page.getByText(/ROI per bet|Profit \/ loss|Total P&L|Silver\+ guarantee|following week free|Cumulative P&L/i).allTextContents());

const glossary = page.locator("details").filter({ hasText: "How should I read this record?" });
await glossary.locator("summary").click();
check(await glossary.getByText(/historical bookmaker-price coverage is incomplete/i).isVisible(), "Fair-odds limitation is explicit", await glossary.getByText(/historical bookmaker-price coverage is incomplete/i).textContent());

const range = page.getByRole("combobox", { name: "Range" });
await range.click();
const rangeList = page.getByRole("listbox", { name: "Range" });
check(await rangeList.isVisible(), "Range control opens as an accessible listbox", await range.getAttribute("aria-expanded"));
await rangeList.getByRole("option", { name: "Last 7 days" }).click();
check((await range.textContent())?.includes("Last 7 days"), "Date range filters the downstream record", await range.textContent());

const competition = page.getByRole("combobox", { name: "Competition" });
await competition.click();
const competitionList = page.getByRole("listbox", { name: "Competition" });
const scoredOption = competitionList.getByRole("option").filter({ hasNotText: "no picks yet" }).nth(1);
const scoredLabel = (await scoredOption.textContent())?.trim();
await scoredOption.click();
check((await competition.textContent())?.includes(scoredLabel || "__missing__"), "Competition selection is reflected in the control", { selected: await competition.textContent(), expected: scoredLabel });
const clear = page.getByRole("button", { name: "Clear filters" });
await clear.click();
check((await range.textContent())?.includes("All time") && (await competition.textContent())?.includes("All competitions"), "Clear filters restores both controls", { range: await range.textContent(), competition: await competition.textContent() });

const resultFilters = page.getByRole("group", { name: "Filter results" });
for (const name of ["wins", "losses", "all"]) {
  const button = resultFilters.getByRole("button", { name });
  await button.click();
  check((await button.getAttribute("aria-pressed")) === "true", `Result filter exposes selected state: ${name}`, await button.getAttribute("aria-pressed"));
}

const tableRegion = page.getByRole("region", { name: "Every pick in the current filter" });
check((await tableRegion.getByRole("columnheader").allTextContents()).join("|") === "Date|Match|Pick|Estimated chance|Fair odds|Actual|Result", "Ledger table labels estimated chance, fair odds and outcomes precisely", await tableRegion.getByRole("columnheader").allTextContents());
check((await tableRegion.locator("tbody tr").count()) <= 25, "Ledger paginates long result sets", await tableRegion.locator("tbody tr").count());
const next = page.getByRole("button", { name: "Next page" });
if (await next.count()) {
  await next.click();
  const pageTwo = page.getByRole("button", { name: "Page 2", exact: true });
  check((await pageTwo.getAttribute("aria-current")) === "page", "Pagination advances to a stable numbered page", await pageTwo.getAttribute("aria-current"));
}

const verifyDetails = page.locator("details").filter({ hasText: "How to verify" });
await verifyDetails.locator("summary").click();
check(await verifyDetails.getByText(/Matching means this page is serving the model's real output/i).isVisible(), "Slate fingerprint includes reproducible verification steps", "verification commands visible");
const verificationText = (await verifyDetails.textContent()) || "";
check(verificationText.includes("https://bankerai.ng/api/commitment"), "Verification uses the BankerAI public domain", verificationText);
check(!verificationText.includes("railway.app"), "Verification does not expose the infrastructure-provider hostname", verificationText);
const hashText = page.locator(".font-mono.break-all").first();
check(/^[a-f0-9]{64}$/.test(((await hashText.textContent()) || "").trim()), "Upcoming slate fingerprint is a SHA-256 digest", await hashText.textContent());

const desktopSmall = await undersizedButtons(page);
check(desktopSmall.length === 0, "Track Record buttons meet 44px touch targets", desktopSmall);
await page.screenshot({ path: "/private/tmp/bankerai-ui-audit/track-record-desktop.png", fullPage: true });

await page.waitForTimeout(300);
check(events.consoleErrors.length === 0, "Track Record has no console errors", events.consoleErrors);
check(events.pageErrors.length === 0, "Track Record has no page errors", events.pageErrors);
check(events.failedRequests.length === 0, "Track Record has no failed requests", events.failedRequests);
check(events.badResponses.length === 0, "Track Record has no error HTTP responses", events.badResponses);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = observe(mobile);
await mobile.goto(`${baseURL}/track-record`, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Mobile Track Record has no page overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
const mobileTable = mobile.getByRole("region", { name: "Every pick in the current filter" });
check((await mobileTable.evaluate((node) => node.scrollWidth > node.clientWidth)), "Wide ledger table scrolls inside its labelled region", await mobileTable.evaluate((node) => ({ scrollWidth: node.scrollWidth, clientWidth: node.clientWidth })));
const mobileSmall = await undersizedButtons(mobile);
check(mobileSmall.length === 0, "Mobile Track Record buttons meet 44px touch targets", mobileSmall);
check(mobileEvents.consoleErrors.length === 0, "Mobile Track Record has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile Track Record has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile Track Record has no failed requests", mobileEvents.failedRequests);
check(mobileEvents.badResponses.length === 0, "Mobile Track Record has no error HTTP responses", mobileEvents.badResponses);
await mobile.screenshot({ path: "/private/tmp/bankerai-ui-audit/track-record-mobile.png", fullPage: true });

console.log(JSON.stringify({ page: "/track-record", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
