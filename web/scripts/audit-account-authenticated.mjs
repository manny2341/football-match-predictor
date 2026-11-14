import { chromium, devices } from "playwright";

const baseURL = process.env.PW_BASE || "http://localhost:3010";
const apiBase = "https://bankerai-production.up.railway.app";
const browser = await chromium.launch({ headless: true });
const checks = [];
const findings = [];

function check(condition, name, evidence) {
  checks.push({ name, pass: Boolean(condition), evidence });
  if (!condition) findings.push({ name, evidence });
}

function sessionCookie(email) {
  const now = Math.floor(Date.now() / 1000);
  const session = {
    access_token: "verified-test-token",
    refresh_token: "refresh-test-token",
    expires_in: 3600,
    expires_at: now + 3600,
    token_type: "bearer",
    user: {
      id: "00000000-0000-4000-8000-000000000001",
      aud: "authenticated",
      role: "authenticated",
      email,
      email_confirmed_at: new Date().toISOString(),
      phone: "",
      confirmed_at: new Date().toISOString(),
      last_sign_in_at: new Date().toISOString(),
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: {},
      identities: [],
      created_at: "2026-01-15T10:00:00.000Z",
      updated_at: new Date().toISOString(),
      is_anonymous: false,
    },
  };
  return `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
}

async function smallTargets(page) {
  return page.locator("button:visible, a:visible, summary:visible").evaluateAll((nodes) => nodes
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || node.textContent?.trim(), width: Math.round(rect.width), height: Math.round(rect.height) };
    })
    .filter((node) => node.name !== "Open Next.js Dev Tools")
    .filter((node) => node.width < 44 || node.height < 44));
}

async function contextFor(device, email) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  await context.addCookies([{ name: "sb-supabase-auth-token", value: sessionCookie(email), url: baseURL }]);
  return context;
}

async function mockAccount(page, tier, autoRenews) {
  const me = {
    exists: true,
    tier,
    tier_label: tier[0].toUpperCase() + tier.slice(1),
    tier_expires_at: tier === "free" ? null : "2026-10-25T00:00:00Z",
    auto_renews: autoRenews,
    referral_code: "BKOWNER1",
    entitlements: {
      version: 1,
      picks: {
        daily_limit: tier === "free" ? 3 : tier === "silver" ? 10 : tier === "gold" ? 25 : 40,
        weekend_daily_limit: tier === "free" ? 3 : tier === "silver" ? 20 : tier === "gold" ? 50 : 80,
      },
      predictor: {
        used_today: tier === "free" ? 2 : null,
        daily_limit: tier === "free" ? 5 : tier === "silver" ? 20 : tier === "gold" ? 60 : null,
        scope: tier === "diamond" ? "unlimited" : "daily",
        per_league_limit: null,
        exempt_until: null,
      },
      coach: {
        used_today: 0,
        daily_limit: tier === "diamond" ? 110 : tier === "gold" ? 30 : tier === "silver" ? 10 : 0,
      },
    },
  };
  await page.route(`${apiBase}/auth/ensure_user`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }));
  await page.route(new RegExp(`${apiBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/me\\?email=`), (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(me) }));
  await page.route("**/picks/history**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      picks: [
        { date: "2026-09-20", league: "E0", league_name: "Premier League", flag: "🏴", home: "Arsenal", away: "Chelsea", pick_label: "Arsenal", pick_team: "Arsenal", market: "1X2", pick_prob: 0.7, confidence: 70, fair_odds: 1.43, correct: true },
        { date: "2026-09-21", league: "SP1", league_name: "La Liga", flag: "🇪🇸", home: "Barcelona", away: "Real Madrid", pick_label: "Draw", pick_team: "Draw", market: "1X2", pick_prob: 0.4, confidence: 40, fair_odds: 2.5, correct: false },
      ],
      returned: 2,
    }),
  }));
  await page.route(`${apiBase}/pricing`, (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ available: true, cap: 500, founding_open: true, plans: [
      { id: "free", name: "Free", price: 0, list_price: 0, founding_price: 0, picks_per_day: 3, discounted: false, discount_pct: 0 },
      { id: "silver", name: "Silver", price: 1500, list_price: 3000, founding_price: 1500, picks_per_day: 10, discounted: true, discount_pct: 50 },
      { id: "gold", name: "Gold", price: 3500, list_price: 7000, founding_price: 3500, picks_per_day: 25, discounted: true, discount_pct: 50 },
      { id: "diamond", name: "Diamond", price: 10000, list_price: 15000, founding_price: 10000, picks_per_day: 40, discounted: true, discount_pct: 33 },
    ] }),
  }));
}

async function auditFree() {
  const context = await contextFor({ viewport: { width: 1440, height: 1000 } }, "free@example.com");
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockAccount(page, "free", false);
  await page.goto(`${baseURL}/account`, { waitUntil: "networkidle" });
  check((await page.title()) === "Account · BankerAI", "Account Free: specific metadata", await page.title());
  check(await page.getByRole("heading", { name: "Free Account" }).isVisible(), "Account Free: correct plan heading", await page.locator("h1").textContent());
  check((await page.getByText("5 predictor requests per day").count()) === 1, "Account Free: real predictor allowance is shown", await page.locator("main").textContent());
  check((await page.getByText("Membership actions").count()) === 0, "Account Free: paid billing actions stay hidden", "hidden");
  const upgrade = page.getByRole("link", { name: /Upgrade to Silver/ });
  check((await upgrade.getAttribute("href")) === "/subscribe/silver", "Account Free: upgrade skips invalid Free checkout", await upgrade.getAttribute("href"));
  check((await upgrade.textContent())?.includes("₦1,500/mo"), "Account Free: upgrade uses live server price", await upgrade.textContent());
  check((await page.getByText("50%", { exact: true }).count()) === 1, "Account Free: settled accuracy is rendered", await page.locator("main").textContent());
  const body = (await page.locator("main").textContent()) || "";
  check(!/ROI|WhatsApp VIP|booking codes|odds alerts|free week|strategy call|review credit/i.test(body), "Account Free: no unsupported performance or benefit claims", body.match(/ROI|WhatsApp VIP|booking codes|odds alerts|free week|strategy call|review credit/ig));
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Account Free: no horizontal overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  check((await smallTargets(page)).length === 0, "Account Free: interactive targets are at least 44px", await smallTargets(page));
  await page.screenshot({ path: "/private/tmp/bankerai-ui-audit/account-free-desktop.png", fullPage: true });
  check(errors.length === 0, "Account Free: no page errors", errors);
  await context.close();
}

async function auditDiamond() {
  const context = await contextFor(devices["Pixel 7"], "diamond@example.com");
  const page = await context.newPage();
  const errors = [];
  let cancelRequest = null;
  page.on("pageerror", (error) => errors.push(error.message));
  await mockAccount(page, "diamond", true);
  await page.route(`${apiBase}/subscribe/cancel`, async (route) => {
    cancelRequest = { headers: route.request().headers(), body: route.request().postDataJSON() };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, message: "Cancellation submitted." }) });
  });
  await page.goto(`${baseURL}/account`, { waitUntil: "networkidle" });
  check(await page.getByRole("heading", { name: "Diamond Membership" }).isVisible(), "Account Diamond: correct plan heading", await page.locator("h1").textContent());
  check((await page.getByText("AI Coach — 110 questions/day").count()) === 1, "Account Diamond: real Coach allowance is shown", await page.locator("main").textContent());
  check(await page.getByRole("button", { name: /Cancel renewal/ }).isVisible(), "Account Diamond: recurring renewal exposes cancellation", "visible");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: /Cancel renewal/ }).click();
  await page.getByRole("status").filter({ hasText: /Future renewals are cancelled/ }).waitFor();
  check(cancelRequest?.body?.email === "diamond@example.com", "Account Diamond: cancellation sends the signed-in owner", cancelRequest);
  check(cancelRequest?.headers?.authorization === "Bearer verified-test-token", "Account Diamond: cancellation carries the verified token", cancelRequest?.headers);
  check(await page.getByRole("button", { name: "Renewal cancelled" }).isDisabled(), "Account Diamond: duplicate cancellation is disabled", await page.getByRole("button", { name: "Renewal cancelled" }).isDisabled());
  await page.getByText("Account details").click();
  check(await page.getByText("No recurring renewal", { exact: true }).isVisible(), "Account Diamond: billing state updates after cancellation", await page.locator("main").textContent());
  const body = (await page.locator("main").textContent()) || "";
  check(!/ROI|WhatsApp VIP|booking codes|odds alerts|free week|strategy call|review credit|24\s*\/\s*7|<\s*15 min/i.test(body), "Account Diamond: no unsupported claims", body.match(/ROI|WhatsApp VIP|booking codes|odds alerts|free week|strategy call|review credit|24\s*\/\s*7|<\s*15 min/ig));
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Account Diamond: no mobile overflow", await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));
  check((await smallTargets(page)).length === 0, "Account Diamond: interactive targets are at least 44px", await smallTargets(page));
  await page.screenshot({ path: "/private/tmp/bankerai-ui-audit/account-diamond-mobile.png", fullPage: true });
  check(errors.length === 0, "Account Diamond: no page errors", errors);
  await context.close();
}

await auditFree();
await auditDiamond();
console.log(JSON.stringify({ page: "/account", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
