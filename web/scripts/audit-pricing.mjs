import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3000";
const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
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
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText || "unknown";
    if (error !== "net::ERR_ABORTED") failedRequests.push({ url: request.url(), error });
  });
  page.on("response", (response) => { if (response.status() >= 400) badResponses.push({ url: response.url(), status: response.status() }); });
  return { consoleErrors, pageErrors, failedRequests, badResponses };
}

async function smallTargets(page) {
  return page.locator("button:visible, a:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools")
    .filter((node) => node.width < 44 || node.height < 44));
}

const pricingResponse = await fetch(`${apiBase.replace(/\/$/, "")}/pricing`);
const livePricing = pricingResponse.ok ? await pricingResponse.json() : null;

async function audit(viewport, device, label, screenshot) {
  const context = await browser.newContext({ viewport, colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  await page.goto(`${baseURL}/pricing`, { waitUntil: "networkidle" });

  check((await page.title()) === "Plans & pricing · BankerAI", `${label}: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label}: exactly one H1`, await page.locator("h1").allTextContents());
  const headings = await page.locator("h1,h2,h3,h4,h5,h6").evaluateAll((nodes) => nodes.map((node) => ({ level: Number(node.tagName.slice(1)), text: node.textContent?.trim() })));
  check(headings.every((h, i) => i === 0 || h.level <= headings[i - 1].level + 1), `${label}: heading order`, headings);
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no page overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

  const plans = ["free", "silver", "gold", "diamond"];
  for (const planId of plans) {
    const section = page.locator(`section[aria-labelledby="plan-${planId}"]`);
    check(await section.isVisible(), `${label}: ${planId} plan is visible`, (await section.textContent())?.trim());
    const live = livePricing?.plans?.find((plan) => plan.id === planId);
    if (live) {
      const expected = `₦${Number(live.price).toLocaleString("en-NG")}`;
      check((await section.textContent())?.includes(expected), `${label}: ${planId} price matches server authority`, { expected, text: await section.textContent() });
    }
    const expectedHref = planId === "free" ? "/login" : `/subscribe/${planId}`;
    const cta = section.locator(`a[href="${expectedHref}"]`);
    check((await cta.count()) === 1, `${label}: ${planId} CTA targets the correct flow`, await section.locator("a").evaluateAll((links) => links.map((link) => link.getAttribute("href"))));
  }

  const body = (await page.locator("main").textContent()) || "";
  check(!/\d+\s+(?:of\s+\d+\s+)?spots? left/i.test(body), `${label}: no subscriber count leaks through scarcity copy`, body.match(/.{0,30}spots? left.{0,30}/i));
  check(!/WhatsApp VIP|Telegram VIP|booking codes|odds[- ]movement alerts|monthly 1-on-1|guaranteed refund|free week/i.test(body), `${label}: no unavailable or outcome-guaranteed benefit is advertised`, body.match(/WhatsApp VIP|Telegram VIP|booking codes|odds[- ]movement alerts|monthly 1-on-1|guaranteed refund|free week/ig));
  check(/Everything in Free, plus:/.test(body) && /Everything in Silver, plus:/.test(body) && /Everything in Gold, plus:/.test(body), `${label}: tier inheritance is explicit`, "inheritance copy present");
  check(/Cancel any time from your account/.test(body), `${label}: cancellation route is accurately stated`, body.match(/Cancel any time[^.]+\./)?.[0]);
  check(/not a bookmaker/i.test(body) && /18\+/.test(body), `${label}: risk framing is visible`, "disclaimer present");

  const undersized = await smallTargets(page);
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: screenshot, fullPage: true });
  await page.waitForTimeout(250);
  check(events.consoleErrors.length === 0, `${label}: no console errors`, events.consoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  check(events.failedRequests.length === 0, `${label}: no failed requests`, events.failedRequests);
  check(events.badResponses.length === 0, `${label}: no error HTTP responses`, events.badResponses);
  await context.close();
}

await audit({ width: 1440, height: 1000 }, {}, "Desktop", "/private/tmp/bankerai-ui-audit/pricing-desktop.png");
await audit(undefined, devices["Pixel 7"], "Mobile", "/private/tmp/bankerai-ui-audit/pricing-mobile.png");

console.log(JSON.stringify({ page: "/pricing", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
