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
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function smallTargets(page) {
  return page.locator("button:visible, a:visible, summary:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height), display: getComputedStyle(node).display };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools")
    // Inline links inside prose qualify for the WCAG inline-target exception.
    .filter((node) => node.display !== "inline")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ announcements: [] }) }));
}

async function auditAbout(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/about`, { waitUntil: "networkidle" });
  check((await page.title()) === "About · BankerAI", `${label} About: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label} About: one H1`, await page.locator("h1").allTextContents());
  const body = (await page.locator("main").textContent()) || "";
  check(body.includes("35 domestic leagues"), `${label} About: shared league count is used`, body.match(/\d+ domestic leagues/)?.[0]);
  check(/reconstructable hit rate/i.test(body) && !/\bROI\b|profit/i.test(body), `${label} About: performance claims stay reconstructable`, body.match(/.{0,45}(?:ROI|profit|hit rate).{0,80}/gi));
  check(!/no licence is required|none is required|24 football leagues/i.test(body), `${label} About: no categorical legal opinion or stale league count`, body.match(/no licence is required|none is required|24 football leagues/ig));
  check(/Nigerian Naira checkout is handled by Paystack/.test(body) && /USDT networks/.test(body), `${label} About: both payment paths are represented`, "Naira and USDT copy present");
  const evidenceLinks = page.getByRole("main").locator('a[href="/track-record"]');
  check((await evidenceLinks.count()) === 1, `${label} About: track-record claim links to evidence`, await evidenceLinks.count());
  check((await page.locator('a[href^="https://wa.me/"]').count()) >= 1, `${label} About: WhatsApp contact is actionable`, await page.locator('a[href^="https://wa.me/"]').count());
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label} About: no overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label} About: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/about-${label.toLowerCase()}.png`, fullPage: true });
  check(events.consoleErrors.length === 0, `${label} About: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label} About: no page errors`, events.pageErrors);
  await context.close();
}

async function auditHelp(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/help`, { waitUntil: "networkidle" });
  check((await page.title()) === "Help Centre · BankerAI", `${label} Help: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label} Help: one H1`, await page.locator("h1").allTextContents());
  const faq = page.locator("details");
  check((await faq.count()) === 6, `${label} Help: all FAQ items render`, await faq.count());
  for (const detail of await faq.all()) {
    await detail.locator("summary").click();
    check(await detail.evaluate((node) => node.open), `${label} Help: FAQ opens`, await detail.locator("summary").textContent());
  }
  const body = (await page.locator("main").textContent()) || "";
  check(/5 predictor requests per day/.test(body) && /10 Coach questions/.test(body) && /20 match audits/.test(body), `${label} Help: tier allowances match shared configuration`, body.match(/Free includes.{0,350}/)?.[0]);
  check(/choose Cancel renewal/.test(body) && /One-off payments do not renew automatically/.test(body), `${label} Help: cancellation copy matches the implemented flow`, body.match(/If your account has.{0,350}/)?.[0]);
  check(!/refunds honoured|cancel immediately|3 predictions\/day|first 500 spots left/i.test(body), `${label} Help: no unsupported billing or scarcity claims`, body.match(/refunds honoured|cancel immediately|3 predictions\/day|first 500 spots left/ig));

  await page.getByRole("main").getByRole("button", { name: "Send feedback" }).click();
  const dialog = page.getByRole("dialog", { name: "Help us make BankerAI better" });
  check(await dialog.isVisible(), `${label} Help: feedback opens an accessible dialog`, await dialog.getAttribute("aria-modal"));
  await dialog.getByRole("button", { name: "Send feedback" }).click();
  check(await dialog.getByRole("alert").isVisible(), `${label} Help: incomplete feedback receives an error`, await dialog.getByRole("alert").textContent());
  const combobox = dialog.getByRole("combobox", { name: /Which page/ });
  await combobox.focus();
  await combobox.press("Enter");
  await combobox.press("ArrowDown");
  await combobox.press("Enter");
  check((await combobox.textContent()) !== "Pick one", `${label} Help: custom page selector works by keyboard`, await combobox.textContent());
  await page.keyboard.press("Escape");
  check(!(await dialog.isVisible()), `${label} Help: Escape closes feedback dialog`, "closed");

  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label} Help: no overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label} Help: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/help-${label.toLowerCase()}.png`, fullPage: true });
  check(events.consoleErrors.length === 0, `${label} Help: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label} Help: no page errors`, events.pageErrors);
  await context.close();
}

await auditAbout({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditAbout(devices["Pixel 7"], "Mobile");
await auditHelp({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await auditHelp(devices["Pixel 7"], "Mobile");

console.log(JSON.stringify({ pages: ["/about", "/help"], checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
