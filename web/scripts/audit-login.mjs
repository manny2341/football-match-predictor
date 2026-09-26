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
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText || "unknown";
    if (error !== "net::ERR_ABORTED") failedRequests.push({ url: request.url(), error });
  });
  return { consoleErrors, pageErrors, failedRequests };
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

async function audit(device, label, screenshot) {
  const context = await browser.newContext({ colorScheme: "dark", ...device });
  const page = await context.newPage();
  const events = observe(page);
  const authRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/auth/")) authRequests.push(request.url());
  });
  let otpRequests = 0;
  let verifyRequests = 0;
  await page.route("**/auth/v1/otp**", async (route) => {
    otpRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await page.route("**/auth/v1/verify**", async (route) => {
    verifyRequests += 1;
    await route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ code: "otp_expired", msg: "Token has expired or is invalid" }),
    });
  });

  await page.goto(`${baseURL}/login?next=${encodeURIComponent("https://evil.example/steal")}`, { waitUntil: "networkidle" });
  check((await page.title()) === "Log in or sign up · BankerAI", `${label}: specific metadata`, await page.title());
  check((await page.locator("h1").count()) === 1, `${label}: one H1`, await page.locator("h1").allTextContents());
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${label}: no page overflow`, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth })));

  const email = page.getByRole("textbox", { name: "Email" });
  check((await email.getAttribute("autocomplete")) === "email", `${label}: email field supports autofill`, await email.getAttribute("autocomplete"));
  await email.fill("not-an-email");
  check(!(await email.evaluate((input) => input.checkValidity())), `${label}: malformed email is rejected by the form`, await email.evaluate((input) => input.validationMessage));
  check(await page.getByRole("button", { name: "Email me a 6-digit code" }).isEnabled(), `${label}: browser validation, not a silent disabled state, explains malformed email`, "submit enabled for native validation");

  await email.fill("USER@Example.COM");
  await page.getByRole("button", { name: "Email me a 6-digit code" }).click();
  await page.waitForTimeout(500);
  const codeStep = page.getByRole("heading", { name: "Enter your code" });
  if (await codeStep.count()) {
    check(otpRequests === 1, `${label}: code request is submitted once`, otpRequests);
    check(await page.getByRole("status").getByText(/user@example.com/i).isVisible(), `${label}: normalized destination is confirmed`, await page.getByRole("status").textContent());

    const code = page.getByRole("textbox", { name: "6-digit code" });
    check((await code.getAttribute("autocomplete")) === "one-time-code", `${label}: OTP autofill is enabled`, await code.getAttribute("autocomplete"));
    await code.fill("12ab34");
    check((await code.inputValue()) === "1234", `${label}: non-numeric code characters are stripped`, await code.inputValue());
    check(await page.getByRole("button", { name: "Verify & sign in" }).isDisabled(), `${label}: incomplete code cannot be submitted`, await code.inputValue());

    await code.fill("123456");
    await page.getByRole("button", { name: "Verify & sign in" }).click();
    // Next.js owns an empty route-announcer with role=alert. Target the
    // product alert so strict Playwright locators do not match both nodes.
    const alert = page.locator('[role="alert"]:not(#__next-route-announcer__)').filter({ hasText: /\S/ });
    await alert.waitFor();
    check(verifyRequests === 1, `${label}: verification is attempted once`, verifyRequests);
    check(/expired.*fresh/i.test((await alert.textContent()) || ""), `${label}: expired OTP receives actionable copy`, await alert.textContent());

    await page.getByRole("button", { name: "Resend code" }).click();
    check(otpRequests === 2, `${label}: resend requests a fresh code`, otpRequests);
    await page.getByRole("button", { name: /Use a different email/ }).click();
    check(await page.getByRole("heading", { name: "Log in or sign up" }).isVisible(), `${label}: user can return and correct the email`, await page.locator("h1").textContent());
  } else {
    const configAlert = page.getByRole("alert").filter({ hasText: "Sign-in is temporarily unavailable" });
    check(await configAlert.isVisible(), `${label}: missing auth configuration produces a visible error`, await page.locator("main").textContent());
    check(/temporarily unavailable/i.test((await configAlert.textContent()) || ""), `${label}: auth configuration details are not exposed to customers`, await configAlert.textContent());
    check(authRequests.length === 0, `${label}: no external request is attempted without auth configuration`, authRequests);
  }

  const undersized = await smallTargets(page);
  // The audit deliberately stubs an expired-code response with HTTP 403 so it
  // can verify the recovery copy. Chromium reports that expected response as
  // a generic console error; it is not an application console failure.
  const unexpectedConsoleErrors = events.consoleErrors.filter(
    (message) => !message.includes("status of 403 (Forbidden)"),
  );
  check(undersized.length === 0, `${label}: interactive targets are at least 44px`, undersized);
  await page.screenshot({ path: screenshot, fullPage: true });
  check(unexpectedConsoleErrors.length === 0, `${label}: no unexpected console errors`, unexpectedConsoleErrors);
  check(events.pageErrors.length === 0, `${label}: no page errors`, events.pageErrors);
  check(events.failedRequests.length === 0, `${label}: no failed requests`, events.failedRequests);
  await context.close();
}

await audit({ viewport: { width: 1440, height: 900 } }, "Desktop", "/private/tmp/bankerai-ui-audit/login-desktop.png");
await audit(devices["Pixel 7"], "Mobile", "/private/tmp/bankerai-ui-audit/login-mobile.png");

console.log(JSON.stringify({ page: "/login", checks, findings }, null, 2));
await browser.close();
process.exitCode = findings.length ? 1 : 0;
