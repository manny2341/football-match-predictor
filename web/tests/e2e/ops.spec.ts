import { expect, test } from "playwright/test";

const health = {
  generated_at: "2026-09-27T16:00:00+00:00",
  picks: {
    total: 120,
    graded: 100,
    pending: 20,
    invalid_missing_date: 0,
    latest_graded: "2026-09-27",
    earliest_pending: "2026-09-28",
    last_write: "2026-09-27T15:50:00+00:00",
  },
  invalid_rows: [],
  leagues: [{
    code: "E0",
    name: "Premier League",
    source: "football-data.co.uk per season",
    latest_fixture: "2026-10-03",
    latest_result: "2026-09-26",
    days_behind: 1,
    picks_total: 24,
    picks_graded: 20,
    picks_pending: 4,
    latest_graded: "2026-09-26",
    stale: false,
    dormant: false,
  }],
  stale_leagues: [],
  dormant_leagues: [],
  payments: { mode: "live", email_configured: true, warnings: [] },
  sync: { last_success: "2026-09-27T15:45:00+00:00", last_failure: null, grading_failures: 0 },
};

const stats = {
  total: 24,
  by_tier: { waitlist: 10, free: 8, silver: 3, gold: 2, diamond: 1 },
  with_future_expiry: 6,
  founding: { spots_used: 6, cap: 500, spots_left: 494, open: true, warn_at: 450 },
  as_of: "2026-09-27T16:00:00+00:00",
};

test.describe("Admin monitor", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/admin/pick-health", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(health) });
    });
    await page.route("**/admin/stats", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(stats) });
    });
  });

  test("opens with the admin token and renders operational totals", async ({ page }) => {
    await page.goto("/ops");
    await page.getByLabel("Admin token").fill("test-admin-token");
    await page.getByRole("button", { name: "Open dashboard" }).click();

    await expect(page.getByText("Monitor connected")).toBeVisible();
    await expect(page.getByText("All monitored checks pass")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Customers & access" })).toBeVisible();
    await expect(page.getByText("Paid members").locator("..").getByText("6", { exact: true })).toBeVisible();
    await expect(page.getByText("Stored predictions").locator("..").getByText("120", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Feed health by league" })).toBeVisible();
  });

  test("rejects an invalid admin token without opening the monitor", async ({ page }) => {
    await page.unroute("**/admin/pick-health");
    await page.unroute("**/admin/stats");
    await page.route("**/admin/**", async (route) => {
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "invalid admin token" }) });
    });

    await page.goto("/ops");
    await page.getByLabel("Admin token").fill("wrong-token");
    await page.getByRole("button", { name: "Open dashboard" }).click();

    await expect(page.getByText("Invalid admin token.", { exact: true })).toBeVisible();
    await expect(page.getByText("Monitor connected")).toHaveCount(0);
    await expect.poll(async () => page.evaluate(() => sessionStorage.getItem("bankerai_ops_token"))).toBeNull();
  });
});
