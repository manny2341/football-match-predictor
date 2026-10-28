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

async function chooseOption(page, combobox, optionName) {
  await combobox.click();
  await page.getByRole("option", { name: optionName }).click();
}

const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
const page = await context.newPage();
const events = await observe(page);
await page.goto(`${baseURL}/predict`, { waitUntil: "networkidle" });

check((await page.title()) === "Match predictor · BankerAI", "Predictor title applies the brand once", await page.title());
check((await page.locator("h1").count()) === 1, "Predictor has one H1", await page.locator("h1").allTextContents());
check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Desktop Predictor has no horizontal overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

const leagueGroup = page.getByRole("radiogroup", { name: "Choose a league" });
const premier = leagueGroup.getByRole("radio", { name: "Premier League", exact: true });
await premier.focus();
await premier.press("ArrowRight");
const laLiga = leagueGroup.getByRole("radio", { name: "La Liga", exact: true });
check(await laLiga.evaluate((radio) => document.activeElement === radio), "League rail supports arrow-key focus", await page.evaluate(() => document.activeElement?.getAttribute("aria-label")));
await laLiga.press("Enter");
check((await laLiga.getAttribute("aria-checked")) === "true", "League rail exposes selected state", await laLiga.getAttribute("aria-checked"));

const competition = page.getByRole("combobox", { name: "Competition" });
await competition.click();
// Schedule availability changes with the live feed, so exercise whichever
// covered competition is currently marked unavailable instead of pinning the
// audit to a league that may gain fixtures later.
const schedulelessOption = page.getByRole("option").filter({ hasText: "no schedule" }).first();
const schedulelessLabel = (await schedulelessOption.textContent().catch(() => ""))?.trim() || "";
check(/no schedule/i.test(schedulelessLabel), "Predictor exposes covered competitions without a schedule", schedulelessLabel);
if (schedulelessLabel) {
  await schedulelessOption.click();
  const home = page.getByRole("combobox", { name: /Home team/ });
  const away = page.getByRole("combobox", { name: /Away team/ });
  await home.waitFor();
  const homeValue = (await home.textContent())?.trim() || "";
  await chooseOption(page, away, homeValue);
  check(await page.getByRole("button", { name: "Choose two teams" }).isDisabled(), "Same-team pairing is blocked", { home: homeValue, away: (await away.textContent())?.trim() });
  check(await page.getByText("Pick two different teams.").isVisible(), "Same-team pairing explains the problem", await page.getByText("Pick two different teams.").textContent());
  await away.click();
  const optionNames = (await page.getByRole("option").allTextContents()).map((name) => name.trim());
  const alternate = optionNames.find((name) => name !== homeValue) || "";
  if (alternate) {
    await page.getByRole("option", { name: alternate, exact: true }).click();
    check(!(await page.getByRole("button", { name: /^Predict / }).isDisabled()), "Valid manual pairing enables prediction", { home: homeValue, away: alternate });
  }
}

await competition.click();
await page.getByRole("option")
  .filter({ hasText: "Premier League", hasNotText: "Russian" })
  .click();
const fixtureList = page.getByRole("list", { name: "Upcoming fixtures for Premier League" });
await fixtureList.waitFor();
await page.waitForFunction(() => document.querySelectorAll('button[data-fixture]').length === 10);
const initialFixtureCount = await fixtureList.locator("button[data-fixture]").count();
check(initialFixtureCount === 10, "Full Predictor initially limits the fixture window to 10", initialFixtureCount);
await page.getByRole("button", { name: "Show 10 more" }).click();
check((await fixtureList.locator("button[data-fixture]").count()) === 20, "Fixture window progressively reveals more", await fixtureList.locator("button[data-fixture]").count());
await page.getByRole("button", { name: "Show less" }).click();
check((await fixtureList.locator("button[data-fixture]").count()) === 10, "Expanded fixture window collapses back to 10", await fixtureList.locator("button[data-fixture]").count());

await fixtureList.locator("button[data-fixture]:not([disabled])").first().click();
const predictButton = page.getByRole("button", { name: /^Predict .+ v .+$/ });
await predictButton.waitFor();
const previewHeading = page.getByRole("heading", { name: "What this match check will show you" });
check(await previewHeading.isVisible(), "Selected fixture previews the explanation before prediction", await previewHeading.textContent());
check(
  await page.getByText("Every result is an estimate, not a promise or a bet.", { exact: false }).isVisible(),
  "Pre-prediction explanation states the uncertainty plainly",
  await page.getByText("Every result is an estimate, not a promise or a bet.", { exact: false }).textContent(),
);
check(
  await previewHeading.evaluate((heading, button) => Boolean(heading.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING), await predictButton.elementHandle()),
  "Explanation appears before the prediction action",
  "preview heading precedes predict button",
);
check(await page.getByRole("button", { name: "Change" }).isVisible(), "Selected fixture is pinned with a change action", await predictButton.textContent());
await page.getByRole("button", { name: "Change" }).click();
await fixtureList.waitFor();
check(await fixtureList.isVisible(), "Change returns to the fixture picker", "fixture list visible");

await fixtureList.locator("button[data-fixture]:not([disabled])").first().click();
const finalPredict = page.getByRole("button", { name: /^Predict .+ v .+$/ });
const selectedLabel = await finalPredict.textContent();
await finalPredict.click();

const resultHeading = page.getByRole("heading", { name: "Model prediction" });
const limitHeading = page.getByRole("heading", { name: /free prediction|used all/i });
const errorAlert = page.locator("[data-predict-error]");
await page.waitForFunction(() => {
  const text = document.body.innerText;
  const error = document.querySelector("[data-predict-error]")?.textContent?.trim();
  return text.includes("Model prediction")
    || /free prediction|used all/i.test(text)
    || Boolean(error);
}, undefined, { timeout: 45000 });
const resultVisible = await resultHeading.isVisible().catch(() => false);
const limitVisible = await limitHeading.isVisible().catch(() => false);
const errorVisible = await errorAlert.isVisible().catch(() => false);
check(resultVisible || limitVisible || errorVisible, "Prediction submission resolves to an explicit state", {
  resultVisible,
  limitVisible,
  error: errorVisible ? await errorAlert.textContent() : null,
});

if (resultVisible) {
  check(await page.getByText(/That means it does not happen roughly/i).isVisible(), "Result explains probability uncertainty", await page.getByText(/That means it does not happen roughly/i).textContent());
  check(await page.getByText(/Fair odds are 1 ÷ probability/i).isVisible(), "Result distinguishes fair odds from a bookmaker price", await page.getByText(/Fair odds are 1 ÷ probability/i).textContent());
  check(await page.getByRole("heading", { name: "What this is based on" }).isVisible(), "Result exposes its available model inputs", "reasoning panel visible");
  check(await page.getByRole("heading", { name: "40+ markets unlocked with Silver" }).isVisible(), "Free result clearly gates paid markets", "locked market panel visible");
  const headings = await page.locator("h1,h2,h3,h4,h5,h6").evaluateAll((nodes) => nodes.map((node) => ({ level: Number(node.tagName.slice(1)), text: node.textContent?.trim() })));
  check(headings.every((heading, index) => index === 0 || heading.level <= headings[index - 1].level + 1), "Prediction result heading order does not skip levels", headings);
  check((await page.getByText(/adjusts model confidence at kickoff automatically/i).count()) === 0, "Availability context does not claim to alter the model", await page.getByText(/adjusts model confidence at kickoff automatically/i).allTextContents());
  await page.screenshot({ path: "/private/tmp/bankerai-ui-audit/predict-result-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Change" }).click();
  check(await fixtureList.isVisible(), "Change clears a completed prediction", selectedLabel);
}

const smallButtons = await page.locator("button:visible").evaluateAll((buttons) => buttons
  .map((button) => {
    const rect = button.getBoundingClientRect();
    return { name: button.getAttribute("aria-label") || button.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
  })
  .filter((button) => button.name !== "Open Next.js Dev Tools")
  .filter((button) => button.width < 44 || button.height < 44));
check(smallButtons.length === 0, "Predictor buttons meet 44px touch targets", smallButtons);

await page.waitForTimeout(300);
const consoleErrors = [...events.consoleErrors];
const pageErrors = [...events.pageErrors];
const failedRequests = [...events.failedRequests];
const badResponses = [...events.badResponses];
// The API uses 401 as the explicit, handled signal that an anonymous visitor
// has spent the preview allowance. Chromium logs the HTTP response even though
// the UI converts it into the account prompt; only suppress it in that state.
const unexpectedConsoleErrors = consoleErrors.filter((message) =>
  !(limitVisible && message.includes("status of 401")),
);
const unexpectedBadResponses = badResponses.filter((response) =>
  !(limitVisible && response.status === 401 && response.url.endsWith("/predict")),
);
check(unexpectedConsoleErrors.length === 0, "Predictor has no unexpected console errors", unexpectedConsoleErrors);
check(pageErrors.length === 0, "Predictor has no page errors", pageErrors);
check(failedRequests.length === 0, "Predictor has no failed requests", failedRequests);
check(unexpectedBadResponses.length === 0, "Predictor has no unexpected error HTTP responses", unexpectedBadResponses);

const mobileContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "dark" });
const mobile = await mobileContext.newPage();
const mobileEvents = await observe(mobile);
await mobile.goto(`${baseURL}/predict`, { waitUntil: "networkidle" });
check(!(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Mobile Predictor has no horizontal overflow", await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
const mobileSmallButtons = await mobile.locator("button:visible").evaluateAll((buttons) => buttons
  .map((button) => {
    const rect = button.getBoundingClientRect();
    return { name: button.getAttribute("aria-label") || button.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
  })
  .filter((button) => button.name !== "Open Next.js Dev Tools")
  .filter((button) => button.width < 44 || button.height < 44));
check(mobileSmallButtons.length === 0, "Mobile Predictor buttons meet 44px touch targets", mobileSmallButtons);
check(mobileEvents.consoleErrors.length === 0, "Mobile Predictor has no console errors", mobileEvents.consoleErrors);
check(mobileEvents.pageErrors.length === 0, "Mobile Predictor has no page errors", mobileEvents.pageErrors);
check(mobileEvents.failedRequests.length === 0, "Mobile Predictor has no failed requests", mobileEvents.failedRequests);
check(mobileEvents.badResponses.length === 0, "Mobile Predictor has no error HTTP responses", mobileEvents.badResponses);

console.log(JSON.stringify({ page: "/predict", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
