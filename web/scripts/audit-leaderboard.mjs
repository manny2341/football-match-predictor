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

async function undersizedInteractive(page) {
  return page.locator("button:visible, a:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        name: node.getAttribute("aria-label") || node.textContent?.trim(),
        href: node.getAttribute("href"),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function audit(viewport, screenshot, label, device = {}) {
  const context = await browser.newContext({ viewport, colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await page.goto(`${baseURL}/leaderboard`, { waitUntil: "networkidle" });

  check((await page.title()) === "League Leaderboard · BankerAI", `${label}: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label}: exactly one H1`, await page.locator("h1").allTextContents());
  const headings = await page.locator("h1,h2,h3,h4,h5,h6").evaluateAll((nodes) => nodes.map((node) => ({ level: Number(node.tagName.slice(1)), text: node.textContent?.trim() })));
  check(headings.every((heading, index) => index === 0 || heading.level <= headings[index - 1].level + 1), `${label}: heading order`, headings);
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no page overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

  check(await page.getByText("Live published picks — settled results only", { exact: true }).isVisible(), `${label}: source is explicit`, await page.getByText(/Live published picks/).first().textContent());
  check((await page.getByText(/backtest|profit|ROI/i).count()) === 0, `${label}: no backtest or unsupported return claim`, await page.getByText(/backtest|profit|ROI/i).allTextContents());

  const headline = page.locator("div.grid.grid-cols-3").first();
  const headlineText = (await headline.textContent()) || "";
  const total = Number(headlineText.match(/Total picks([\d,]+)/)?.[1]?.replaceAll(",", ""));
  const correct = Number(headlineText.match(/Correct([\d,]+)/)?.[1]?.replaceAll(",", ""));
  const hit = Number(headlineText.match(/Hit rate(\d+)%/)?.[1]);
  check(total > 0 && correct >= 0 && correct <= total, `${label}: headline denominator is coherent`, { total, correct, hit });
  check(Math.abs(Math.round((correct / total) * 100) - hit) <= 1, `${label}: headline hit rate matches settled counts`, { total, correct, hit });

  const table = page.getByRole("table", { name: "Hit rate by league" });
  check(await table.isVisible(), `${label}: league ranking is a semantic table`, await table.getByRole("columnheader").allTextContents());
  const visibleHeaders = await table.getByRole("columnheader").allTextContents();
  const expectedHeaders = label === "Mobile" ? "League|Hit %|Picks" : "League|Hit %|Picks|Avg conf.";
  check(visibleHeaders.join("|") === expectedHeaders, `${label}: table columns are precise`, visibleHeaders);
  const rows = table.locator("tbody tr");
  check((await rows.count()) > 0, `${label}: league rows render`, await rows.count());
  const rowEvidence = await rows.evaluateAll((items) => items.map((row) => row.textContent?.replace(/\s+/g, " ").trim()));
  check(rowEvidence.every((text, index) => text?.startsWith(`#${index + 1}`)), `${label}: ranks are stable and sequential`, rowEvidence.slice(0, 5));

  const smallSampleLeaks = await rows.evaluateAll((items) => items.flatMap((row) => {
    const text = row.textContent?.replace(/\s+/g, " ").trim() || "";
    const record = text.match(/(\d+)\/(\d+)/);
    const n = Number(record?.[2]);
    return n > 0 && n < 5 && /\d+\.\d%/.test(text) ? [text] : [];
  }));
  check(smallSampleLeaks.length === 0, `${label}: league rates are withheld below five picks`, smallSampleLeaks);

  const bucketCards = page.getByRole("heading", { name: "By estimated chance" }).locator("../..").locator("div.grid > div");
  const bucketEvidence = await bucketCards.allTextContents();
  const bucketLeaks = bucketEvidence.filter((text) => {
    const record = text.match(/(\d+)\/(\d+)/);
    const n = Number(record?.[2]);
    return n > 0 && n < 10 && /\d+%/.test(text.replace(record?.[0] || "", ""));
  });
  check(bucketLeaks.length === 0, `${label}: estimated-chance rates are withheld below ten picks`, bucketLeaks);

  check(await page.getByText(/Every row is a settled live pick published before kickoff/i).isVisible(), `${label}: ledger provenance is visible`, "provenance copy visible");
  const undersized = await undersizedInteractive(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);

  await page.screenshot({ path: screenshot, fullPage: true });
  await page.waitForTimeout(250);
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  check(events.failedRequests.length === 0, `${label}: no failed requests`, events.failedRequests);
  check(events.badResponses.length === 0, `${label}: no error HTTP responses`, events.badResponses);
  await context.close();
}

await audit({ width: 1440, height: 1000 }, "/private/tmp/bankerai-ui-audit/leaderboard-desktop.png", "Desktop");
await audit(undefined, "/private/tmp/bankerai-ui-audit/leaderboard-mobile.png", "Mobile", devices["Pixel 7"]);

console.log(JSON.stringify({ page: "/leaderboard", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
