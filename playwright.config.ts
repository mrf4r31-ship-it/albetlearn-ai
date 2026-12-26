import fs from "node:fs";
import path from "node:path";
import { chromium, defineConfig, devices } from "@playwright/test";

function resolveChromiumLaunchOptions(): {
  channel?: "chrome" | "msedge";
  launchOptions?: { executablePath: string };
} {
  try {
    if (fs.existsSync(chromium.executablePath())) {
      return {};
    }
  } catch {
    // Fall through to cached/local browser lookup
  }

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const cacheDir = path.join(localAppData, "ms-playwright");
    if (fs.existsSync(cacheDir)) {
      const dirs = fs
        .readdirSync(cacheDir)
        .filter((d) => d.startsWith("chromium-"))
        .sort()
        .reverse();
      for (const dir of dirs) {
        const candidate = path.join(cacheDir, dir, "chrome-win64", "chrome.exe");
        if (fs.existsSync(candidate)) {
          return { launchOptions: { executablePath: candidate } };
        }
      }
    }
  }

  return { channel: "chrome" };
}

const browserConfig = resolveChromiumLaunchOptions();

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  timeout: 60_000,
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
    acceptDownloads: true,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...browserConfig,
      },
    },
  ],
  webServer: {
    command: "node node_modules/next/dist/bin/next start -p 3100 -H 127.0.0.1",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "ignore",
  },
});
