/* Capture the same localhost preview on desktop and mobile for release review. */
const { chromium } = require("../web/node_modules/playwright");
const { mkdir, writeFile } = require("node:fs/promises");
const path = require("node:path");

async function capture(browser, origin, directory, viewport, route, label) {
  const context = await browser.newContext({
    viewport,
    reducedMotion: "reduce",
    isMobile: viewport.width === 390,
    hasTouch: viewport.width === 390,
  });
  try {
    const page = await context.newPage();
    const failures = [];
    page.on("pageerror", error => failures.push(error.message));
    const response = await page.goto(new URL(route, origin).href, { waitUntil: "domcontentloaded" });
    await page.locator("h1").first().waitFor();
    await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    if (route === "/") {
      await page.locator('[aria-label="Peta kondisi Kabupaten Kendal"][data-map-mode="3d"]').waitFor({timeout: 60000});
    }
    if (route === "/") {
      await page.waitForFunction(() => Number(document.querySelector("[data-map-mode]")?.getAttribute("data-wilayah-rendered")) > 0, undefined, {timeout: 60000});
    }
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => ({
      viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
      heading: document.querySelector("h1")?.textContent,
      mode: document.querySelector("[data-map-mode]")?.getAttribute("data-map-mode"),
      labels: Array.from(document.querySelectorAll(".kd-place-marker:not([hidden])"), el => el.textContent),
      canvases: Array.from(document.querySelectorAll("canvas"), canvas => {
        const rect = canvas.getBoundingClientRect();
        return { width: rect.width, height: rect.height, top: rect.top };
      }),
    }));
    const screenshot = label + "-" + viewport.width + ".png";
    await page.screenshot({ path: path.join(directory, screenshot) });
    return { route, status: response.status(), screenshot, ...layout, failures };
  } finally {
    await context.close();
  }
}

async function main() {
  const origin = "http://127.0.0.1:3040";
  const directory = path.resolve(__dirname, "../.evidence/dec-release");
  await mkdir(directory, { recursive: true });
  const browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const observations = [];
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      for (const [route, label] of [["/", "kondisi"], ["/pelabuhan", "pelabuhan"]]) {
        observations.push(await capture(browser, origin, directory, viewport, route, label));
      }
    }
    await writeFile(path.join(directory, "layout.json"), JSON.stringify(observations, null, 2));
    console.table(observations.map(({ route, status, viewport, documentWidth, heading }) =>
      ({ route, status, viewport, documentWidth, heading })));
    if (observations.some(row => row.status !== 200 || row.documentWidth > row.viewport || row.failures.length)) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
