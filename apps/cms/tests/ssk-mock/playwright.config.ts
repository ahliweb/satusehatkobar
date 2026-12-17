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
  reporter: "list",
  use: {
    headless: true,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }]
});
