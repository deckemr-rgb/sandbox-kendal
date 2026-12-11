// Pemeriksaan terhadap API NYATA (bukan mock). Jalankan: SANDBOX_WEB_TEST_URL=http://127.0.0.1:3151 playwright test -c tests/ui/diagnosis-nyata.playwright.cjs
const { defineConfig, devices } = require("../../web/node_modules/@playwright/test");

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: ["diagnosis-nyata.real.ts"],
  outputDir: "../../.evidence/diagnosis-nyata",
  workers: 1,
  timeout: 60000,
  use: { baseURL: process.env.SANDBOX_WEB_TEST_URL ?? "http://127.0.0.1:3151", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "390px", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
});
