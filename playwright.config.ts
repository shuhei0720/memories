import { defineConfig } from "@playwright/test";

const isCI = !!process.env.CI;

export default defineConfig({
  testDir: "tests/e2e",
  // テストごとに専用のアプリを起動するので、ファイル内のテストも並列に走らせてよい
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : 3,
  timeout: 90_000,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    // 第一対象は iPhone の画面幅
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    trace: isCI ? "retain-on-failure" : "off",
  },
  projects: [{ name: "mobile-chromium", use: { browserName: "chromium" } }],
});
