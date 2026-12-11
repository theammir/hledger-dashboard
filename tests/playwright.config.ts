// E2E tests (ADR 0030): Chromium on the web app the server serves, against the
// server that e2e/global-setup.ts starts (the Docker image under TEST_TARGET=docker).
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  // One server for all specs, whose journal they change: one at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "../.test-run/playwright-report" }]],
  outputDir: "../.test-run/playwright-results",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1600, height: 1000 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
