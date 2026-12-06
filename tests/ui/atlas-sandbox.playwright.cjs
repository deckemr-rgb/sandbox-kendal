const { defineConfig, devices } = require("../../web/node_modules/@playwright/test");

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: ["atlas-sandbox.spec.ts", "project-points.spec.ts", "project-impact.spec.ts", "macro-dashboard.spec.ts"],
  outputDir: "../../.evidence/atlas-sandbox-browser",
  workers: 1,
  timeout: 65000,
  use: {
    baseURL: process.env.SANDBOX_WEB_TEST_URL ?? "http://localhost:3040",
    trace: "retain-on-failure",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "390px", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
});
