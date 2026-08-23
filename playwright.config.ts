import { defineConfig } from "@playwright/test";

/**
 * Browser-level acceptance tests live in tests/e2e and manage their own
 * `next dev` servers (with temp DBs) so they can restart the app mid-test.
 * Port 3177 never collides with other worktrees' default 3000.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    headless: true,
  },
});
