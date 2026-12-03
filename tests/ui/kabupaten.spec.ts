import { test, expect } from "../../web/node_modules/@playwright/test";

test("Pemda can project a non-port investment down to the selected village", async ({ page, request }) => {
  const index = await request.get("/wilayah-data/indeks");
  expect(index.ok()).toBe(true);
  const data = await index.json();
  expect(data.kecamatan).toHaveLength(20);
  expect(data.desa).toHaveLength(286);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dampak investasi Kendal" })).toBeVisible();
  await page.getByLabel("Nama proyek").fill("Pengolahan kopi Sukorejo");
  await page.getByLabel("Sektor investasi").selectOption("agro");
  await page.getByLabel("Kecamatan tapak").selectOption({ label: "Sukorejo" });
  const site = page.getByLabel("Desa atau kelurahan tapak");
  await expect(site.locator("option").nth(1)).toBeAttached();
  const village = await site.locator("option").nth(1).textContent();
  await site.selectOption({ index: 1 });
  await page.getByRole("button", { name: "Proyeksikan dampak" }).click();
  await expect(page.getByRole("heading", { name: "Pengolahan kopi Sukorejo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pertimbangan kebijakan" })).toBeVisible();
  await page.getByLabel("Cakupan peta").selectOption("desa");
  await expect(page.getByRole("button", { name: village!.trim(), exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Lingkungan", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Emisi operasi" })).toBeVisible();
  await site.selectOption({ index: 2 });
  await expect(page.getByText("Input berubah. Peta dan tabel masih menampilkan simulasi terakhir.")).toBeVisible();
  const terrain = await request.get("/wilayah-data/medan.pmtiles", { headers: { Range: "bytes=0-126" } });
  expect(terrain.status()).toBe(206);
  expect((await terrain.body()).subarray(0, 7).toString()).toBe("PMTiles");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("county projections conserve annual effects across both government levels", async () => {
  const { initial, project } = await import("../../web/app/kabupaten/projection");
  const districts = [
    { id: "A", nama: "A", centroidLat: -7, centroidLon: 110 },
    { id: "B", nama: "B", centroidLat: -7, centroidLon: 110.01 },
  ];
  const desa = districts.map((row, i) => ({ ...row, id: "D" + i, districtId: row.id, kind: "Desa" }));
  const geo = { kecamatan: districts, desa };
  const input = { ...initial, villageId: "D0" };
  const result = project(input, geo, input.startYear + 4);
  expect(result.county.spillover).toBeCloseTo(6.7375);
  expect(result.villages[1].values.environment).toBe(0);
  expect(result.villages[0].values.environment).toBe(680);
  expect(result.villages[1].values.social).toBeGreaterThan(0);
  for (const key of ["social", "economy", "environment", "spillover"] as const) {
    expect(result.villages.reduce((sum, row) => sum + row.values[key], 0)).toBeCloseTo(result.county[key]);
    expect(result.districts.reduce((sum, row) => sum + row.values[key], 0)).toBeCloseTo(result.county[key]);
    const later = project(input, geo, input.startYear + input.life);
    expect(later.county[key]).toEqual(0);
    expect(later.cumulative[key]).toBeCloseTo(result.county[key] * input.life);
  }
});
