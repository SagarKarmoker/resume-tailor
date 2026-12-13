import { defineConfig, devices } from "@playwright/test";

/**
 * E2E configuration. Only critical journeys are covered here (docs/04-quality/test-strategy-and-plan.md);
 * everything cheaper lives in unit and integration tests.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    // localhost, not 127.0.0.1: Next.js dev blocks its client dev resources for the
    // 127.0.0.1 origin (allowedDevOrigins), so hydration never attaches and client forms
    // fall back to native submission. Requests to localhost are allowed.
    baseURL: process.env.APP_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "smoke",
      testMatch: /.*\.smoke\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
