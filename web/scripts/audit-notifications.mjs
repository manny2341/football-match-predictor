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
  await page.route("**/announcements?*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ announcements: [] }) }));
  await page.addInitScript(() => localStorage.setItem("bankerai_notif_prefs", JSON.stringify({ whatsapp: true, email: true, push: true })));
}

async function smallTargets(page) {
  return page.locator("button:visible, a:visible, summary:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height), display: getComputedStyle(node).display };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools" && node.display !== "inline")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function audit(device, label) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await prepare(page);
  await page.goto(`${baseURL}/notifications`, { waitUntil: "networkidle" });

  check((await page.title()) === "Notifications · BankerAI", `${label}: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label}: exactly one H1`, await page.locator("h1").allTextContents());
  const body = (await page.locator("main").textContent()) || "";
  check(body.includes("does not currently offer self-service") && body.includes("not configurable"), `${label}: unavailable subscriptions are explicit`, body);
  check(body.includes("transactional account and payment emails only") && body.includes("does not request browser notification permission"), `${label}: email and push status are accurate`, body);
  check(!/daily broadcast|fastest way|never spam|kickoff nudges|high-confidence picks and Coach replies/i.test(body), `${label}: unsupported delivery promises are absent`, body.match(/daily broadcast|fastest way|never spam|kickoff nudges|high-confidence picks and Coach replies/ig));
  check((await page.locator('input[type="checkbox"]').count()) === 0, `${label}: no fake preference toggles render`, await page.locator('input[type="checkbox"]').count());
  const stored = await page.evaluate(() => localStorage.getItem("bankerai_notif_prefs"));
  check(stored === JSON.stringify({ whatsapp: true, email: true, push: true }), `${label}: legacy local state is not mistaken for a subscription`, stored);

  const whatsapp = page.getByRole("link", { name: "Message support" });
  const href = await whatsapp.getAttribute("href");
  check(/^https:\/\/wa\.me\/\d+\?text=/.test(href || ""), `${label}: WhatsApp action is a real pre-filled support link`, href);
  check(!/email|subscribe|broadcast/i.test(decodeURIComponent(href || "")), `${label}: support draft does not disclose email or claim opt-in`, decodeURIComponent(href || ""));
  check((await whatsapp.getAttribute("target")) === "_blank" && /noopener/.test((await whatsapp.getAttribute("rel")) || ""), `${label}: external chat opens safely`, { target: await whatsapp.getAttribute("target"), rel: await whatsapp.getAttribute("rel") });
  await whatsapp.focus();
  check(await whatsapp.evaluate((node) => node === document.activeElement), `${label}: primary action is keyboard focusable`, await page.evaluate(() => document.activeElement?.textContent));

  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no horizontal overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: `/private/tmp/bankerai-ui-audit/notifications-${label.toLowerCase()}.png`, fullPage: true });
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  await context.close();
}

await audit({ viewport: { width: 1440, height: 1000 } }, "Desktop");
await audit(devices["Pixel 7"], "Mobile");

console.log(JSON.stringify({ page: "/notifications", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
