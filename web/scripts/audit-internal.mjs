import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3010";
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
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ updates: [] }),
  }));
}

async function smallTargets(page) {
  return page.locator("main button:visible, main a:visible, main input:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim() || node.id, width: Math.round(rect.width), height: Math.round(rect.height), display: getComputedStyle(node).display };
    })
    .filter((node) => node.display !== "inline")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function viewportChecks(page, events, label) {
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)),
    `${label}: no document-level horizontal overflow`,
    await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
}

async function auditDesignSystem(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/ds`, { waitUntil: "networkidle" });

  check((await page.title()) === "Design system · BankerAI", `${label} DS: specific metadata`, await page.title());
  check((await page.locator('meta[name="robots"]').getAttribute("content"))?.includes("noindex"),
    `${label} DS: preview is noindex`, await page.locator('meta[name="robots"]').getAttribute("content"));
  check((await page.locator("main h1").count()) === 1 && (await page.locator("main h2").count()) === 5,
    `${label} DS: heading outline is complete`, await page.locator("main h1, main h2").allTextContents());
  const body = (await page.locator("main").textContent()) || "";
  check(!/ROI|profit \/ loss|win rate|avg odds|closing price/i.test(body),
    `${label} DS: no invented public performance claims`, body);
  check(body.includes("Component examples use design-system quantities"),
    `${label} DS: stat examples are clearly non-performance`, body);

  for (const [button, result] of [["Primary", "Primary activated."], ["Secondary", "Secondary activated."], ["Ghost", "Ghost activated."], ["Danger", "Danger activated."]]) {
    await page.getByRole("button", { name: button, exact: true }).click();
    check(await page.getByRole("status").getByText(result, { exact: true }).isVisible(),
      `${label} DS: ${button.toLowerCase()} demo control responds`, await page.getByRole("status").textContent());
  }
  check(await page.getByRole("button", { name: "Disabled" }).isDisabled(),
    `${label} DS: disabled state is genuinely disabled`, await page.getByRole("button", { name: "Disabled" }).isDisabled());

  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/ds-${label.toLowerCase()}.png`, fullPage: true });
  await viewportChecks(page, events, `${label} DS`);
  await context.close();
}

await auditDesignSystem({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditDesignSystem(devices["Pixel 7"], "Mobile");

console.log(JSON.stringify({ page: "/ds", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
