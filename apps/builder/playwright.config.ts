import { defineConfig, devices } from "@playwright/test";

// Browser tests run against a production build on their own port, so they work
// while `npm run dev` is serving port 3000.
const port = 3100;
const baseURL = `http://127.0.0.1:${port}`;
const inCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  // In CI, a worker for each of the runner's processors (Playwright's default is
  // half of them): on two processors the block scan took 5.2 minutes with two
  // workers and 9.5 with one (docs/decisions.md, M2-T10).
  ...(inCI ? { workers: "100%" } : {}),
  forbidOnly: inCI,
  retries: 0,
  reporter: inCI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    headless: true,
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `next build && next start --port ${port} --hostname 127.0.0.1`,
    url: baseURL,
    reuseExistingServer: !inCI,
    timeout: 240_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
