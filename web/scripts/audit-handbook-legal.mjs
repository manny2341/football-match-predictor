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
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function prepare(page) {
  await page.route("**/announcements?*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ announcements: [] }),
  }));
}

async function smallTargets(page) {
  return page.locator("button:visible, a:visible, summary:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        name: node.getAttribute("aria-label") || node.textContent?.trim(),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        display: getComputedStyle(node).display,
      };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools")
    // Inline prose links qualify for the WCAG target-size exception.
    .filter((node) => node.display !== "inline")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function common(page, events, label, route) {
  check((await page.locator("h1").count()) === 1, `${label}: exactly one H1`, await page.locator("h1").allTextContents());
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no horizontal overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  const slug = route === "/" ? "home" : route.slice(1).replaceAll("/", "-");
  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/${slug}-${label.toLowerCase().replace(" ", "-")}.png`, fullPage: true });
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
}

async function auditHandbook(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/handbook`, { waitUntil: "networkidle" });

  check((await page.title()) === "Handbook · BankerAI", `${label} Handbook: specific metadata`, await page.title());
  check((await page.locator("article").count()) === 10, `${label} Handbook: all sections render`, await page.locator("article h3").allTextContents());
  let body = (await page.locator("main").textContent()) || "";
  check(body.includes("35 leagues") && body.includes("143,411"), `${label} Handbook: shared coverage facts render`, body.match(/.{0,30}(?:35 leagues|143,411).{0,60}/g));
  check(/settled after the real result/i.test(body) && /do not publish ROI or profit figures/i.test(body), `${label} Handbook: public performance is settled-only`, body.match(/.{0,60}(?:settled|ROI|profit).{0,90}/gi));
  check(!/30-day backtest|57%|1 day in 10|other 33|12 to 16 seasons|21 leagues/i.test(body), `${label} Handbook: stale and unreconstructable claims are absent`, body.match(/30-day backtest|57%|1 day in 10|other 33|12 to 16 seasons|21 leagues/gi));

  const search = page.getByRole("searchbox", { name: "Search the handbook" });
  await search.fill("acca");
  check((await page.locator("article").count()) === 1 && await page.getByRole("heading", { name: "Accumulators and compounding" }).isVisible(), `${label} Handbook: keyword search finds accumulator guidance`, await page.locator("article h3").allTextContents());
  await search.fill("definitely-not-a-topic");
  check(await page.getByText(/Nothing matches/).isVisible(), `${label} Handbook: no-result state is explicit`, await page.getByText(/Nothing matches/).textContent());
  await page.getByRole("button", { name: "Clear search" }).focus();
  await page.keyboard.press("Enter");
  check((await search.inputValue()) === "" && (await page.locator("article").count()) === 10, `${label} Handbook: clear control works by keyboard`, { value: await search.inputValue(), sections: await page.locator("article").count() });

  const download = await context.request.get(`${baseURL}/bankerai-handbook.pdf`);
  check(download.ok() && /application\/pdf/.test(download.headers()["content-type"] || ""), `${label} Handbook: PDF download works`, { status: download.status(), contentType: download.headers()["content-type"] });
  await common(page, events, `${label} Handbook`, "/handbook");
  await context.close();
}

const pageRules = {
  "/legal": {
    title: "Legal · BankerAI",
    includes: ["Terms of Service", "Privacy Policy", "Responsible Use"],
    excludes: ["NDPR"],
  },
  "/terms": {
    title: "Terms of Service · BankerAI",
    includes: ["authoritative price", "One-off payments require no cancellation", "applicable law"],
    excludes: ["Telegram channel", "₦3,000", "$5", "BEP-20", "published guarantees", "500 paid"],
  },
  "/privacy": {
    title: "Privacy Policy · BankerAI",
    includes: ["Nigeria Data Protection Act 2023", "Anthropic", "OpenAI", "slip image", "seven-year accounting retention schedule"],
    excludes: ["NDPR", "12 months of inactivity", "contents of your betting slips"],
  },
  "/responsible-use": {
    title: "Responsible Use · BankerAI",
    includes: ["settled picks only", "Settings", "operator provides"],
    excludes: ["every licensed operator", "daily limits as a pace"],
  },
  "/delete-account": {
    title: "Delete your account · BankerAI",
    includes: ["type DELETE", "aim to respond within 30 days", "Nigeria Data Protection Act 2023"],
    excludes: ["NDPR", "tax law requires", "immediately — there is no waiting period"],
  },
};

async function auditTextPage(route, rules, device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}${route}`, { waitUntil: "networkidle" });
  const body = (await page.locator("main").textContent()) || "";

  check((await page.title()) === rules.title, `${label} ${route}: specific metadata`, await page.title());
  for (const value of rules.includes) {
    check(body.includes(value), `${label} ${route}: includes ${value}`, body.match(new RegExp(`.{0,45}${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.{0,90}`, "i"))?.[0]);
  }
  for (const value of rules.excludes) {
    check(!body.includes(value), `${label} ${route}: excludes ${value}`, body.match(new RegExp(`.{0,45}${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.{0,90}`, "i"))?.[0]);
  }

  if (["/terms", "/privacy", "/responsible-use"].includes(route)) {
    check(body.includes("Last updated 26 September 2026"), `${label} ${route}: revision date is current`, body.match(/Last updated.{0,30}/)?.[0]);
    check((await page.getByRole("link", { name: "All legal documents" }).getAttribute("href")) === "/legal", `${label} ${route}: legal hub backlink works`, await page.getByRole("link", { name: "All legal documents" }).getAttribute("href"));
  }

  await common(page, events, `${label} ${route}`, route);
  await context.close();
}

const desktop = { viewport: { width: 1440, height: 1000 } };
const mobile = devices["Pixel 7"];
await auditHandbook(desktop, "Desktop");
await auditHandbook(mobile, "Mobile");
for (const [route, rules] of Object.entries(pageRules)) {
  await auditTextPage(route, rules, desktop, "Desktop");
  await auditTextPage(route, rules, mobile, "Mobile");
}

console.log(JSON.stringify({ pages: ["/handbook", ...Object.keys(pageRules)], checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
