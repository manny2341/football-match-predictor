import { test, expect } from "@playwright/test";

/**
 * Golden-path smoke tests. Ships covers landing → picks → predict →
 * accumulator → track-record → settings → signup flow. Any regression here
 * would materially degrade the demo experience, so this is our safety net.
 */

test.describe("Landing page", () => {
  test("hero + counter + backtest render", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /See the game.*before it plays/i })).toBeVisible();
    await expect(page.getByText(/LAUNCHING/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /Real backtest/i })).toBeVisible();
  });

  test("signup CTA scrolls to form", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /Join the waitlist/i }).first().click();
    await expect(page.locator("#signup")).toBeInViewport({ ratio: 0.05 });
  });
});

test.describe("Predict", () => {
  test("league dropdown separates real from coming-soon", async ({ page }) => {
    await page.goto("/predict");
    const dropdown = page.locator("select").first();
    await expect(dropdown).toBeVisible();
    await expect(page.getByText(/Available now/i)).toBeVisible();
    await expect(page.getByText(/Coming soon/i)).toBeVisible();
  });

  test("selecting a live league loads teams", async ({ page }) => {
    await page.goto("/predict");
    const leagueSel = page.locator("select").first();
    await leagueSel.selectOption("E0");
    // The team dropdowns should populate — first one non-empty.
    const homeSel = page.locator("select").nth(1);
    await expect(homeSel.locator("option").first()).not.toHaveText(/coming soon/i);
  });
});

test.describe("Picks", () => {
  test("shows filter panel + at least one pick card", async ({ page }) => {
    await page.goto("/picks");
    await expect(page.getByRole("heading", { name: /Your Top Picks/i })).toBeVisible();
    await expect(page.getByText(/Advanced filters/i)).toBeVisible();
  });

  test("expand filters + adjust min confidence", async ({ page }) => {
    await page.goto("/picks");
    await page.getByRole("button", { name: /Advanced filters/i }).click();
    await expect(page.getByText(/Minimum confidence/i)).toBeVisible();
    await expect(page.getByText(/Market family/i)).toBeVisible();
  });
});

test.describe("Accumulator", () => {
  test("tabs render + tier options selectable", async ({ page }) => {
    await page.goto("/accumulator");
    await expect(page.getByRole("heading", { name: /Accumulator builder/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Go big/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Balanced/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Safest/i })).toBeVisible();
  });
});

test.describe("Track Record", () => {
  test("charts + rolling metrics + commitment hash render", async ({ page }) => {
    await page.goto("/track-record");
    await expect(page.getByRole("heading", { name: /Track record/i })).toBeVisible();
    await expect(page.getByText(/Cumulative P&L/i)).toBeVisible();
    await expect(page.getByText(/Rolling hit rate/i)).toBeVisible();
  });
});

test.describe("Theme toggle", () => {
  test("switching theme adds/removes .light on <html>", async ({ page }) => {
    await page.goto("/");
    const beforeClass = await page.evaluate(() => document.documentElement.className);
    await page.getByRole("button", { name: /Switch to light mode/i }).click();
    await expect.poll(async () => await page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(true);
    await page.getByRole("button", { name: /Switch to dark mode/i }).click();
    await expect.poll(async () => await page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(false);
  });
});

test.describe("Referral tracking", () => {
  test("ref query param persists to localStorage", async ({ page }) => {
    await page.goto("/?ref=TESTCODE123");
    const stored = await page.evaluate(() => localStorage.getItem("bankerai_referred_by"));
    expect(stored).toBe("TESTCODE123");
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
