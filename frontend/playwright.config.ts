import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";

const port = 3100;
const existing = process.env.PLAYWRIGHT_BASE_URL;
const url = existing ?? `http://127.0.0.1:${port}`;
if (!existing) {
  process.env.PLAYWRIGHT_DATA ??= `.data/e2e/${randomUUID()}`;
  process.env.PLAYWRIGHT_CRON_SECRET ??= randomUUID();
}

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    channel: process.env.PLAYWRIGHT_CHANNEL,
    baseURL: url,
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
  webServer: existing
    ? undefined
    : {
        command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
        url,
        reuseExistingServer: false,
        timeout: 60_000,
        env: {
          SUPABASE_URL: "",
          SUPABASE_SERVICE_ROLE_KEY: "",
          PHOTO_DATA_DIRECTORY: process.env.PLAYWRIGHT_DATA!,
          CRON_SECRET: process.env.PLAYWRIGHT_CRON_SECRET!,
        },
      },
});
