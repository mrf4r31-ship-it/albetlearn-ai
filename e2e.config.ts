import fs from "node:fs";
import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";
import { google } from "@ai-sdk/google";

if (fs.existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const isCI = Boolean(
  process.env.CI && !["", "0", "false"].includes(process.env.CI.toLowerCase())
);
const useProdServer =
  isCI ||
  (process.env.E2E_USE_DEV !== "1" && fs.existsSync(".next/BUILD_ID"));

const hasGoogleKey = Boolean(
  process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY
);

const app = {
  url: "http://localhost:3105",
  command: {
    executable: process.execPath,
    args: [
      "node_modules/next/dist/bin/next",
      useProdServer ? "start" : "dev",
      "-p",
      "3105",
    ],
    startupTimeout: 120_000,
    reuseExisting: !isCI,
    log: ".e2e/logs/app.log",
  },
};

export default {
  tests: "tests/**/*.e2e.ts",
  workers: 1,
  targets: [
    {
      name: "desktop",
      engine: web({
        viewport: { width: 1280, height: 800 },
      }),
      app,
    },
    {
      name: "mobile",
      engine: web({
        viewport: { width: 390, height: 844 },
      }),
      app,
    },
  ],
  ...(hasGoogleKey
    ? {
        agents: {
          default: {
            model: google(process.env.E2E_GEMINI_MODEL ?? "gemini-2.5-flash"),
            system:
              "You are a thorough QA agent for AlbetLearn.ai (Indonesian adaptive learning web app). Verify every outcome on screen.",
          },
        },
      }
    : {}),
} satisfies E2EConfig;
