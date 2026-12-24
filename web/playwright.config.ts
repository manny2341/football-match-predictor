import { defineConfig, devices } from "playwright/test";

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
const baseURL = process.env.PW_BASE || "http://localhost:3000";

// bankerai.ng challenges automated visitors, GitHub's runners included. A
// firewall rule lets through requests carrying this cookie. It is a cookie
// and not a header because headers would also go to the API and other hosts.
const firewallPass = process.env.E2E_FIREWALL_PASS || "";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  // Against the live site, a blocked or broken site fails every test. Stop
  // early so the run reports a failure instead of being cancelled on time.
  maxFailures: firewallPass ? 20 : 0,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    // Traces record cookies and are uploaded with the report.
    trace: firewallPass ? "off" : "on-first-retry",
    ...(firewallPass && {
      storageState: {
        cookies: [{
          name: "e2e_pass",
          value: firewallPass,
          domain: new URL(baseURL).hostname,
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: baseURL.startsWith("https:"),
          sameSite: "Lax" as const,
        }],
        origins: [],
      },
    }),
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
