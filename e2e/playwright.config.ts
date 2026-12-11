import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive the REAL web app and API (dev servers on :3000 / :8000) with a real headless browser.
// Run:  $env:PLAYWRIGHT_BROWSERS_PATH="<repo>\.dev\pw-browsers"; npx playwright test
export default defineConfig({
  testDir: "./tests",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  outputDir: "../.dev/e2e-artifacts",
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3000",
    trace: "off",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
  },
  projects: [{ name: "chromium" }],
});
