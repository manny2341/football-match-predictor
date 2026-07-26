import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright config — golden-path smoke tests against a running dev server.
 *
 *   npm run test:e2e        — runs against http://localhost:3000
 *   PW_BASE=... npm run test:e2e — runs against a different URL (e.g. preview)
 *
 * We deliberately don't spin up a dev server here — you should have `next dev`
 * running already, or set PW_BASE to the deployed URL. That keeps the config
 * fast and avoids double-starting Next when the dev server is already up.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.PW_BASE || "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
    },
  ],
});
