/* Capture a reopened, stored mitigation case, including both camera states. */
const { chromium } = require("../web/node_modules/playwright");
const fs = require("node:fs/promises");
const path = require("node:path");

async function main() {
  const directory = path.resolve(__dirname, "../.evidence/dec-release");
  const runs = JSON.parse(await fs.readFile(path.join(directory, "program-runs.json"), "utf8"));
  const run = runs.find(row => "coastal_risk_multiplier" in row.shocks);
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors = [];
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({viewport: {width, height: width === 390 ? 844 : 1000}, reducedMotion: "reduce"});
      page.on("pageerror", error => errors.push(error.message));
      await page.goto("http://127.0.0.1:3040/pelabuhan?run=" + run.run_id);
      await page.getByRole("heading", {name: "Hasil simulasi tersimpan"}).waitFor({timeout: 45000});
      async function capture(selector, name) {
        await page.locator(selector).first().evaluate(node => node.scrollIntoView({block: "start"}));
        await page.screenshot({path: path.join(directory, name + "-" + width + ".png")});
      }
      await capture("#hasil", "hasil");
      await capture("#bukti", "kebijakan");
      await page.locator("#input details").first().locator("summary").click();
      await capture("#input", "input");
      const editor = page.locator("#tapak");
      if (!await editor.evaluate(node => node.open)) await editor.locator(":scope > summary").click();
      const compare = page.getByRole("button", {name: "Sesudah", exact: true});
      await compare.waitFor();
      const map = page.locator("#tapak [data-map-mode]").first();
      await map.waitFor();
      await page.locator("#tapak [data-map-mode='3d']").first().waitFor({timeout: 45000});
      for (const label of ["Sebelum", "Sesudah"]) {
        await page.getByRole("button", {name: label, exact: true}).click();
        await capture("#tapak [data-map-mode]", label.toLowerCase());
      }
      console.log(width, run.run_id, "input / hasil / kebijakan / sebelum / sesudah");
      await page.close();
    }
    if (errors.length) throw Error(errors.join("\n"));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
