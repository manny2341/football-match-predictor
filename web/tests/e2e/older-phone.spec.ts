import { test, expect } from "playwright/test";

/**
 * Phones a few years old. Chrome before 103 has no AbortSignal.timeout, which
 * nearly every request the site makes from the browser uses. On 24 Dec 2026 a
 * member paid for Silver on Chrome 97 and none of /picks, the Match Predictor
 * or the payment confirmation could reach the API. See lib/browserCompat.ts.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (AbortSignal as unknown as Record<string, unknown>).timeout;
    delete (window as unknown as Record<string, unknown>).structuredClone;
  });
});

test("an older phone can load its picks", async ({ page }) => {
  const picks = page.waitForResponse(
    (r) => /\/picks\?mode=upcoming/.test(r.url()) && r.request().method() === "GET", { timeout: 12_000 });
  await page.goto("/picks");
  expect((await picks).ok()).toBe(true);
});

test("an older phone can load the Match Predictor's fixtures", async ({ page }) => {
  const fixtures = page.waitForResponse((r) => /\/fixtures\?/.test(r.url()), { timeout: 12_000 });
  await page.goto("/predict");
  expect((await fixtures).ok()).toBe(true);
});
