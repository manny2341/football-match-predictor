import { test, expect } from "playwright/test";

/**
 * The public match pages that search traffic lands on.
 *
 * Index → competition hub → match page → the Predictor with that exact match
 * selected. Read from the live schedule rather than a hard-coded pairing, so
 * the test survives every round of fixtures.
 */
test("a reader can go from the predictions index to one match in the Predictor", async ({ page }) => {
  await page.goto("/predictions");
  const hubs = page.getByRole("navigation", { name: "Predictions by competition" }).getByRole("link");
  await expect(hubs.first()).toBeVisible();

  // A domestic league, where the model's chances are shown.
  const premier = hubs.filter({ hasText: /^\s*\S*\s*Premier League$/ });
  const hub = (await premier.count()) ? premier.first() : hubs.first();
  await hub.click();
  await expect(page).toHaveURL(/\/predictions\/league\//);
  await expect(page.getByRole("heading", { level: 1, name: /predictions$/i })).toBeVisible();

  await page.locator('main a[href^="/predictions/"]:not([href^="/predictions/league"])').first().click();
  await expect(page.getByRole("heading", { level: 1, name: / vs .* prediction$/i })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/predictions\/[a-z0-9-]+-vs-[a-z0-9-]+$/);

  const open = page.getByRole("link", { name: /Open this match in the Predictor/i });
  if (await open.count()) {
    await expect(page.getByRole("heading", { name: "BankerAI model chances" })).toBeVisible();
    await open.click();
    await expect(page).toHaveURL(/\/predict\?ctx=1&/);
    await expect(page.getByRole("button", { name: /Show the prediction/i })).toBeVisible();
  }
});

test("an unknown competition hub is a 404, not an empty page", async ({ page }) => {
  const response = await page.goto("/predictions/league/not-a-real-competition");
  expect(response?.status()).toBe(404);
});
