import { defineConfig, devices } from "@playwright/test";

/**
 * Config of the Satu Sehat Kobar screen tests against the contract mock. It is
 * separate from the admin e2e config on purpose: these tests need no database,
 * no login and no running app, only `tests/ssk-mock/harness.ts`, which the spec
 * starts itself.
 *
 *   bun --bun playwright test -c tests/ssk-mock/playwright.config.ts
 */
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.e2e.ts",
  timeout: 30_000,
  workers: 1,
  // As in the two other browser suites. Chromium ends a running request when a
  // network interface of the host comes or goes (`net::ERR_NETWORK_CHANGED`), and
  // other jobs on the CI host create and remove Docker networks all day: a page
  // then opens, but its script never arrives.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    headless: true,
    trace: "retain-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }]
});
