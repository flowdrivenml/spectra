// Logic tests only: no build and no web server needed.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: /(logic|sampling-.*|bench-.*)\.spec\.ts/,
  fullyParallel: true,
});
