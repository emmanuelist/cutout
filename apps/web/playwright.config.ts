import { defineConfig, devices } from "@playwright/test";

const PORT = "4173";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.CUTOUT_URL ?? `http://localhost:${PORT}`,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Tests the production build under the enforced CSP. Set CUTOUT_URL to test a deployed origin.
  webServer: process.env.CUTOUT_URL
    ? undefined
    : [
        {
          command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
          url: `http://localhost:${PORT}`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
        {
          command:
            "pnpm exec vite build -c vite.sdk-test.config.ts && pnpm exec vite preview -c vite.sdk-test.config.ts --port 4174 --strictPort",
          url: "http://localhost:4174",
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      ],
});
