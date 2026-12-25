import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.SITE_URL ?? "http://127.0.0.1:4180/spectra/",
    trace: "retain-on-failure",
  },
  webServer: process.env.SITE_URL
    ? undefined
    : {
        command: "node scripts/serve.mjs",
        url: "http://127.0.0.1:4180/spectra/",
        reuseExistingServer: !process.env.CI,
      },
});
