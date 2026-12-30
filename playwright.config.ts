import { existsSync } from "node:fs";
import os from "node:os";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.PW_PORT || 4175);
const baseURL = `http://127.0.0.1:${port}`;
const useDevServer = process.env.PW_DEV_SERVER === "1";

export default defineConfig({
  testDir: "./tests",
  testIgnore: ["**/unit/**"],
  outputDir: process.env.PW_OUTPUT_DIR || "test-results",
  fullyParallel: true,
  workers: process.env.PW_WORKERS
    ? Number(process.env.PW_WORKERS)
    : Math.max(2, Math.min(os.cpus().length, 6)),
  projects: [
    {
      name: "parallel",
      grepInvert: /@clipboard/,
      fullyParallel: true,
    },
    {
      name: "clipboard",
      grep: /@clipboard/,
      fullyParallel: false,
    },
  ],
  use: {
    baseURL,
    headless: true,
    launchOptions: existsSync("/usr/bin/chromium")
      ? { executablePath: "/usr/bin/chromium" }
      : {},
  },
  webServer: {
    command: useDevServer
      ? `vite --mode e2e --host 127.0.0.1 --port ${port} --strictPort`
      : `node scripts/e2e-server.mjs --port ${port}`,
    url: baseURL,
    reuseExistingServer: process.env.PW_REUSE_SERVER === "1",
  },
});
