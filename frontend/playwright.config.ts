import { defineConfig, devices } from "@playwright/test";

// Journeys run against the real API (see README.md, "End-to-end tests"); nothing is mocked.
const baseURL = process.env.PORTAL_URL ?? "http://localhost:5173";
const chrome = devices["Desktop Chrome"];

export default defineConfig({
  testDir: "tests",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...chrome } },
    { name: "mobile-360", use: { ...chrome, viewport: { width: 360, height: 740 } } },
    { name: "no-js", use: { ...chrome, javaScriptEnabled: false } },
  ],
  webServer: process.env.PORTAL_URL
    ? undefined
    : {
        command: "npm run dev -- --port 5173 --strictPort",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      },
});
