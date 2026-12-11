import { defineConfig, devices } from "../../web/node_modules/@playwright/test";

// Konfigurasi uji TERHADAP API NYATA (tanpa mock, tanpa webServer). Server dijalankan manual; lihat komentar di
// lembar-api-nyata.real.ts. Berkas uji memakai akhiran .real.ts agar tidak ikut dijalankan oleh playwright.config.ts
// (yang memakai mock) dan tidak gagal di sana.
const port = Number(process.env.SANDBOX_WEB_PORT ?? 3152);

export default defineConfig({
  testDir: ".",
  testMatch: ["lembar-api-nyata.real.ts"],
  outputDir: "../../web/test-results-nyata",
  workers: 1,
  timeout: 60000,
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "chromium-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
});
