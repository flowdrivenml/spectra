// Logic tests only: no build and no web server needed.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: /(logic|sampling-.*|bench-.*|feature-.*)\.spec\.ts/,
  fullyParallel: true,
});
