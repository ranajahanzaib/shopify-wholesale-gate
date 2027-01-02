import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  workers: process.env.CI ? 1 : undefined,
  use: { baseURL: process.env.E2E_URL || "http://localhost:3100" },
  webServer: process.env.E2E_URL
    ? undefined
    : {
        command: "WHOLESALE_DEMO=true pnpm dev --port 3100",
        url: "http://localhost:3100/health",
        reuseExistingServer: true,
        timeout: 60000,
      },
});
