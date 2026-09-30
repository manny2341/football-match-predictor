import { test, expect } from "playwright/test";

/**
 * Golden-path smoke tests. Ships covers landing → picks → predict →
 * accumulator → track-record → settings → signup flow. Any regression here
 * would materially degrade the demo experience, so this is our safety net.
 */

test.describe("Landing page", () => {
  test("predictor-led hero + accountable picks preview render", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Pick any match.*See what the model sees/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Predict any fixture/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Predict a match free/i }).first()).toHaveAttribute("href", "#match-predictor-tool");
    await expect(page.getByRole("region", { name: /Today's AI picks/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /See verified results/i })).toBeVisible();
  });

  test("start-free CTA opens login", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Start free", exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: /Log in or sign up/i })).toBeVisible();
  });
});

test.describe("Predict", () => {
  test("league picker distinguishes unavailable schedules", async ({ page }) => {
    await page.goto("/predict");
    await expect(page.getByRole("radiogroup", { name: /Choose a league/i })).toBeVisible();
    await expect(page.getByRole("radio", { name: /no fixtures/i }).first()).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Competition" })).toBeVisible();
  });

  test("selecting a live league loads teams", async ({ page }) => {
    await page.goto("/predict");
    await page.getByRole("radio", { name: "La Liga" }).click();
    await expect(page.getByRole("radio", { name: "La Liga" })).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Team (optional)" })).toBeVisible();
  });
});

test.describe("Picks", () => {
  test("shows current filters and honest load state", async ({ page }) => {
    await page.goto("/picks");
    await expect(page.getByRole("heading", { name: /Today's AI Picks/i })).toBeVisible();
    await expect(page.getByRole("group", { name: "Minimum confidence" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Upcoming picks/i })).toBeVisible();
  });

  test("confidence and market filters are keyboard-operable", async ({ page }) => {
    await page.goto("/picks");
    const confidence = page.getByRole("button", { name: "65%+" });
    await confidence.focus();
    await page.keyboard.press("Enter");
    await expect(confidence).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("group", { name: "Market" })).toBeVisible();
  });
});

test.describe("Accumulator", () => {
  test("signed-out users see the paid-feature gate and risk explanation", async ({ page }) => {
    await page.goto("/accumulator");
    await expect(page.getByRole("heading", { name: /Accumulator builder/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Before you build one/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Sign in to build accumulators/i })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });
});

test.describe("Track Record", () => {
  test("settled-only metrics + commitment proof render", async ({ page }) => {
    await page.goto("/track-record");
    await expect(page.getByRole("heading", { name: /Track record/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Historical performance/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Rolling hit rate/i })).toBeVisible();
    await expect(page.getByText(/ROI and profit are therefore not published here/i)).toBeVisible();
    await expect(page.getByText(/SHA-256/i)).toBeVisible();
  });
});

test.describe("Decision tools", () => {
  test("tracker explains signed-out storage and accepts keyboard entry", async ({ page }) => {
    await page.goto("/tracker");
    await expect(page.getByRole("heading", { name: /Personal bet tracker/i })).toBeVisible();
    await expect(page.getByText(/stored in this browser only/i)).toBeVisible();
    const add = page.getByRole("button", { name: /Log a bet/i });
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel(/Selection/i)).toBeVisible();
    await expect(page.getByLabel(/Bookmaker odds/i)).toBeVisible();
  });

  test("coach and privacy disclose saved account data", async ({ page }) => {
    await page.goto("/coach");
    await expect(page.getByRole("heading", { name: "Ask the Coach", exact: true })).toBeVisible();
    await expect(page.getByText(/Chat with a football pundit that can read available form/i)).toBeVisible();
    await page.goto("/privacy");
    await expect(page.getByText(/If you save Coach conversations/i)).toBeVisible();
    await expect(page.getByText(/If you use the signed-in Bet Tracker/i)).toBeVisible();
  });
});

test.describe("Theme toggle", () => {
  test("switching theme adds/removes .light on <html>", async ({ page }) => {
    await page.goto("/");
    const before = await page.evaluate(() => document.documentElement.classList.contains("light"));
    await page.getByRole("button", { name: /Switch to (light|dark) mode/i }).click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(!before);
    await page.getByRole("button", { name: /Switch to (light|dark) mode/i }).click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(before);
  });
});

test.describe("Referral tracking", () => {
  test("ref query param persists to localStorage", async ({ page }) => {
    await page.goto("/?ref=TESTCODE123");
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("bankerai_referred_by")))
      .toBe("TESTCODE123");
  });
});

test.describe("PWA metadata", () => {
  test("manifest.json is served and well-formed", async ({ request, baseURL }) => {
    const r = await request.get(`${baseURL}/manifest.json`);
    expect(r.ok()).toBeTruthy();
    const json = await r.json();
    expect(json.name).toBe("BankerAI");
    expect(json.start_url).toBe("/");
  });
  test("sitemap + robots respond", async ({ request, baseURL }) => {
    const sitemap = await request.get(`${baseURL}/sitemap.xml`);
    expect(sitemap.ok()).toBeTruthy();
    const robots = await request.get(`${baseURL}/robots.txt`);
    expect(robots.ok()).toBeTruthy();
  });
});
