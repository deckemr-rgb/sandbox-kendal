
const { defineConfig, devices } = require("../../web/node_modules/@playwright/test");

module.exports = defineConfig({
  testDir: ".",
  testMatch: process.env.DEC_UX_LIVE === "1" ? "dec-ux.live.spec.ts" : "dec-ux.spec.ts",
  outputDir: process.env.DEC_UX_LIVE === "1" ? "../../.evidence/dec-ux/live-browser" : "../../.evidence/dec-ux/browser",
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: process.env.DEC_UX_URL || "http://127.0.0.1:3188",
    launchOptions: {args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]},
  },
  projects: [
    {name: "desktop", use: {...devices["Desktop Chrome"], viewport: {width: 1440, height: 1000}}},
    {name: "390", use: {...devices["Desktop Chrome"], viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}},
  ],
});
