import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

const live = process.env.SANDBOX_WEB_TEST_URL;
const portfolio = process.env.SANDBOX_PORTFOLIO_TEST === "1";
const uiPort = localPort(process.env.SANDBOX_WEB_PORT, 3140);
const apiPort = localPort(process.env.SANDBOX_MOCK_PORT, 3142);
if (uiPort === apiPort) throw new Error("Port UI dan mock harus berbeda.");
const ui = `http://127.0.0.1:${uiPort}`;
const api = `http://127.0.0.1:${apiPort}`;

function localPort(value: string | undefined, fallback: number) {
  const port = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || [3020, 3040, 3041].includes(port)) {
    throw new Error("Pilih port lokal yang diizinkan untuk SB-23.");
  }
  return port;
}

export default defineConfig({
  testDir: "../tests/ui",
  testMatch: live
    ? ["live.spec.ts", "county-live.spec.ts", "county-map.spec.ts", "katalog-live.spec.ts"]
    : portfolio ? ["portfolio.spec.ts"] : ["workbench.spec.ts", "kabupaten.spec.ts", "diagnosis*.spec.ts", "lembar*.spec.ts", "versi*.spec.ts", "impor*.spec.ts"],
  outputDir: "test-results",
  workers: 1,
  timeout: live ? 90000 : 50000,
  use: {
    baseURL: live ?? ui,
    trace: "retain-on-failure",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "chromium-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: live ? undefined : [
    { command: portfolio ? `"${resolve(__dirname,"../.venv",process.platform==="win32" ? "Scripts/python.exe" : "bin/python")}" ../tests/ui/portfolio_server.py ${apiPort}` : "node ../tests/ui/mock-api.mjs",
      url: api + (portfolio ? "/v3/kendal/portfolio/state" : "/health"), env: { SB23_MOCK_PORT: String(apiPort) }, timeout: 60000 },
    {
      // --webpack: Turbopack menolak junction node_modules pada worktree penulis.
      command: `node node_modules/next/dist/bin/next dev --webpack -H 127.0.0.1 -p ${uiPort}`,
      url: ui,
      env: { SANDBOX_API_URL: api, NEXT_TELEMETRY_DISABLED: "1" },
      timeout: 90000,
    },
  ],
});
