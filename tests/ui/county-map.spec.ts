import { test, expect, type Page } from "../../web/node_modules/@playwright/test";

async function openCountyMap(page: Page) {
  await page.goto("/riwayat/kabupaten");
  const submitted = page.waitForResponse(response =>
    response.url().endsWith("/api/v2/county/runs") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  const response = await submitted;
  expect(response.ok()).toBe(true);
  await response.finished();
  await expect(page.getByRole("table", { name: "Rincian wilayah" })).toBeVisible();
}

test("snapshot joins 20 districts and 286 villages independently of Atlas", async ({ request }) => {
  const response = await request.get("/wilayah-data/indeks");
  expect(response.ok()).toBe(true);
  const data = await response.json();
  const districts = new Set(data.kecamatan.map((row: { id: string }) => row.id));
  expect(districts.size).toBe(20);
  expect(new Set(data.desa.map((row: { id: string }) => row.id)).size).toBe(286);
  for (const row of data.desa) {
    expect(districts.has(row.districtId)).toBe(true);
    expect(row.id.startsWith(row.districtId + ".")).toBe(true);
    expect(row.centroidLon).toBeGreaterThan(109.9);
    expect(row.centroidLat).toBeLessThan(-6.7);
  }
  expect(data.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(data.desa.find((row: { id: string }) => row.id === "33.24.03.2017")?.nama).toBe("Sukorejo");
});

test("local proxy returns real GLB and exact PMTiles ranges from allowed paths", async ({ request }) => {
  const terrain = "/wilayah-data/medan.pmtiles";
  const head = await request.head(terrain);
  expect(head.ok()).toBe(true);
  expect(head.headers()["accept-ranges"]).toBe("bytes");
  const range = await request.get(terrain, { headers: { Range: "bytes=0-126" } });
  expect(range.status()).toBe(206);
  expect(range.headers()["content-range"]).toMatch(/^bytes 0-126\/\d+$/);
  const pmtiles = await range.body();
  expect(pmtiles.byteLength).toBe(127);
  expect(pmtiles.toString("ascii", 0, 7)).toBe("PMTiles");
  const invalid = await request.get(terrain, { headers: { Range: "bytes=0-1,5-6" } });
  expect(invalid.status()).toBe(416);
  const catalog = await request.get("/wilayah-data/atlas/katalog.json");
  expect(catalog.ok()).toBe(true);
  const entries = await catalog.json();
  expect(entries.landmarks).toHaveLength(2);
  const model = await request.get(entries.landmarks[0].url);
  expect(model.headers()["content-type"]).toBe("model/gltf-binary");
  expect((await model.body()).toString("ascii", 0, 4)).toBe("glTF");
  expect((await request.get("/wilayah-data/atlas/vegetasi/peta2d.pmtiles")).status()).toBe(404);
  expect((await request.get("/wilayah-data/atlas/gabungan/bangunan/14/nonmember.glb")).status()).toBe(404);
  expect((await request.get("/wilayah-data/atlas/gabungan/landmark/%252e%252e%252fmanifest.json")).status()).toBe(404);
});

test("terrain, landmark GLBs and canopy records draw in 3D and turn off in 2D", async ({ page }, testInfo) => {
  const pmtiles = page.waitForResponse(response => response.url().endsWith("/medan.pmtiles") &&
    response.status() === 206 && response.request().headers().range !== "bytes=0-16383");
  await page.addInitScript(() => {
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    const knownPrograms = new WeakMap<WebGLProgram, boolean>();
    const pending = new Set<string>();
    const pixels = new Set<string>();
    WebGL2RenderingContext.prototype.drawArrays = function (mode, first, count) {
      const program = this.getParameter(this.CURRENT_PROGRAM) as WebGLProgram | null;
      if (!program) return draw.call(this, mode, first, count);
      if (!knownPrograms.has(program)) {
        knownPrograms.set(program, this.getUniformLocation(program, "u_atlas_transform") !== null);
      }
      if (!knownPrograms.get(program)) return draw.call(this, mode, first, count);
      // This manifest's GLB index accessors sum to 4782 and 606 vertices.
      const layer = count === 4782 ? "masjid-agung" : count === 606 ? "terminal-kendal" : "canopy";
      if (pending.has(layer) || pixels.has(layer)) return draw.call(this, mode, first, count);
      const query = this.createQuery();
      if (!query) return draw.call(this, mode, first, count);
      pending.add(layer);
      this.beginQuery(this.ANY_SAMPLES_PASSED, query);
      draw.call(this, mode, first, count);
      this.endQuery(this.ANY_SAMPLES_PASSED);
      const collect = () => {
        if (this.isContextLost()) return;
        if (!this.getQueryParameter(query, this.QUERY_RESULT_AVAILABLE)) {
          setTimeout(collect, 25);
          return;
        }
        pending.delete(layer);
        if (this.getQueryParameter(query, this.QUERY_RESULT)) {
          pixels.add(layer);
          this.canvas instanceof HTMLCanvasElement && this.canvas.setAttribute("data-pixels", [...pixels].join(","));
        }
        this.deleteQuery(query);
      };
      setTimeout(collect, 25);
    };
  });
  await openCountyMap(page);
  expect((await pmtiles).headers()["content-range"]).toMatch(/^bytes /);
  const map = page.getByRole("region", { name: "Peta dampak Kabupaten Kendal" });
  await expect(map).toHaveAttribute("data-map-mode", "3d", { timeout: 35000 });
  await page.getByRole("button", { name: "Lihat detail 3D" }).click();
  await expect(map).toHaveAttribute("data-atlas-landmarks", /masjid-agung\.glb/, { timeout: 35000 });
  await expect(map).toHaveAttribute("data-atlas-vegetation", /[1-9]\d*/, { timeout: 35000 });
  await expect(page.getByText("Atlas · bangunan dan vegetasi 3D", { exact: true })).toBeVisible();
  await expect(map.locator("canvas")).toHaveAttribute("data-pixels", /masjid-agung/);
  await expect(map.locator("canvas")).toHaveAttribute("data-pixels", /canopy/);
  await map.screenshot({ path: testInfo.outputPath("atlas-3d.png") });
  await page.getByRole("button", { name: "Tampilkan 2D" }).click();
  await expect(map).toHaveAttribute("data-map-mode", "2d");
  await expect(map).not.toHaveAttribute("data-atlas-vegetation");
  await page.getByRole("button", { name: "Tampilkan 3D" }).click();
  await expect(map).toHaveAttribute("data-atlas-vegetation", /[1-9]\d*/, { timeout: 35000 });
  const recovered = await page.evaluate(async () => {
    const asset = "/wilayah-data/medan.pmtiles";
    const controller = new AbortController();
    const first = await fetch(asset, { headers: { Range: "bytes=0-4194303" }, signal: controller.signal });
    await first.body?.getReader().read();
    controller.abort();
    const retry = await fetch(asset, { headers: { Range: "bytes=0-126" } });
    return retry.status === 206 && (await retry.arrayBuffer()).byteLength === 127;
  });
  expect(recovered).toBe(true);
});

test("WebGL fallback retains signed legend, site marker, and keyboard drill-down", async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, options?: unknown) {
      if (type.startsWith("webgl")) return null;
      return Reflect.apply(getContext, this, [type, options]);
    } as typeof getContext;
  });
  await openCountyMap(page);
  await expect(page.getByText(/WebGL tidak tersedia/)).toBeVisible();
  const map = page.getByRole("img", { name: "Batas wilayah Kendal dua dimensi" });
  await expect(map.locator("path[data-region-id]")).toHaveCount(20);
  await expect(map.locator("[data-site-marker]")).toBeVisible();
  const table = page.getByRole("table", { name: "Rincian wilayah" });
  const sukorejo = table.getByRole("button", { name: "Buka kecamatan Sukorejo", exact: true });
  await sukorejo.focus();
  await page.keyboard.press("Enter");
  await expect(map.locator("path[data-region-id='33.24.03.2017']")).toBeAttached();
  await table.getByRole("button", { name: "Pilih desa Sukorejo", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Desa Sukorejo" })).toBeFocused();
  await page.getByRole("button", { name: "Lingkungan", exact: true }).click();
  await expect(page.getByLabel("Legenda peta")).toContainText("tCO₂e");
  await page.getByRole("button", { name: "Kembali ke kecamatan Sukorejo" }).press("Enter");
  await page.getByRole("button", { name: "Kembali ke Kabupaten Kendal" }).press("Enter");
  await expect(map.locator("path[data-region-id]")).toHaveCount(20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("missing Atlas keeps the offline district boundaries and indexed keyboard table", async ({ page, request }) => {
  const atlas = await request.head("/wilayah-data/medan.pmtiles");
  test.skip(atlas.ok(), "Jalankan instance kedua dengan SANDBOX_ATLAS_ROOT yang tidak ada.");
  await openCountyMap(page);
  await expect(page.getByText(/Aset Atlas tidak tersedia/)).toBeVisible();
  const map = page.getByRole("img", { name: "Batas wilayah Kendal dua dimensi" });
  await expect(map.locator("path[data-region-id]")).toHaveCount(20);
  await expect(page.getByRole("table", { name: "Rincian wilayah" }).getByRole("button", { name: "Buka kecamatan Sukorejo", exact: true })).toBeVisible();
});
