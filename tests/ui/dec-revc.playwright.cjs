const { defineConfig, devices } = require("../../web/node_modules/@playwright/test");
module.exports = defineConfig({
  testDir: ".", testMatch: "dec-revc.spec.ts", workers: 1, timeout: 120000,
  outputDir: "../../.evidence/dec-revc/browser-" + (process.env.REVC_MISSING_TEST === "1" ? "missing" : "real"),
  use: {
    baseURL: process.env.REVC_TEST_URL || "http://127.0.0.1:3186",
    launchOptions: {args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]},
  },
  projects: [
    { name: "desktop", use: {...devices["Desktop Chrome"], viewport: {width: 1440, height: 1000}} },
    { name: "390", use: {...devices["Desktop Chrome"], viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true} },
  ],
});
