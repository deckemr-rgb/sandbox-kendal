
import { expect, test } from "../../web/node_modules/@playwright/test";

const api = "/api/v3/kendal";

test("belanja konstruksi PH1 mempertahankan sumber FS saat porsi lokal diisi", async ({page}) => {
  await page.goto("/atlas/simulasi/klasik#simulasi-makro");
  const construction = page.getByRole("group", {name: "Konstruksi", exact: true});
  const source = construction.getByTitle(/Sumber Belanja konstruksi · PH1 · 2027/i);
  await expect(source).toBeVisible();
  await construction.getByLabel("Porsi belanja Kendal (%)", {exact: true}).first().fill("30");
  await source.click();
  const drawer = page.getByRole("dialog", {name: "Sumber dan dasar angka"});
  await expect(drawer.getByRole("link", {name: /CAPEX Aktivasi/})).toHaveAttribute("href", "/api/v3/kendal/macro/port-cost-reference");
  await expect(drawer.getByRole("link", {name: /Kabupaten Kendal Dalam Angka/})).toBeVisible();
  await drawer.getByRole("button", {name: "Tutup panel sumber"}).click();
  await expect(source).toBeFocused();
  await construction.getByLabel(/Belanja riil konstruksi 1/).fill("100");
  await expect(source).toHaveCount(0);
});

test.beforeEach(async ({page}) => {
  const localApi = process.env.DEC_UX_API_ORIGIN;
  if (!localApi) return;
  const target = new URL(localApi);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)) {
    throw new Error("DEC_UX_API_ORIGIN harus menunjuk layanan lokal.");
  }
  await page.route("**" + api + "/**", async route => {
    const path = new URL(route.request().url()).pathname.slice("/api".length);
    await route.fulfill({response: await route.fetch({url: new URL(path, target).href})});
  });
});

test("snapshot lokal menampilkan lima observasi BPS dan peta 3D", async ({page}, info) => {
  const response = page.waitForResponse(row => row.url().endsWith(api + "/snapshot"), {timeout: 35_000});
  await page.goto("/kondisi");
  const received = await response;
  expect(received.status()).toBe(200);
  const snapshot = await received.json();
  const pdrb = snapshot.series.find((row: {metric_id: string}) => row.metric_id === "pdrb_adhk_2010");
  expect(pdrb.publisher).toBe("BPS Kabupaten Kendal");
  expect(pdrb.points.map((row: {year: number}) => row.year)).toEqual([2020, 2021, 2022, 2023, 2024]);
  expect(pdrb.points.at(-1).value).toBe("37201.45");

  await expect(page.getByRole("heading", {name: "Kondisi Kendal", exact: true})).toBeVisible();
  await expect(page.getByRole("heading", {name: "Tren PDRB Kendal"})).toBeVisible();
  await page.getByText("Lihat angka dan sumber").click();
  await expect(page.getByRole("row").filter({hasText: "37.201,45"})).toContainText("sangat sementara");
  await page.getByText("Lihat angka dan sumber").click();
  const region = page.getByRole("region", {name: "Peta kondisi Kabupaten Kendal"});
  await expect(region).toHaveAttribute("data-map-mode", "3d", {timeout: 40_000});
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({path: info.outputPath("kondisi-bps.png"), animations: "disabled"});
  await page.locator(".kd-trend").screenshot({path: info.outputPath("tren-bps.png"), animations: "disabled"});
  await page.getByRole("button", {name: "Kaliwungu", exact: true}).click();
  await expect(page.getByRole("combobox", {name: "Kecamatan", exact: true})).toBeVisible();
});

test("katalog lokal berversi dan menyimpan usulan default melalui API", async ({page}) => {
  const response = page.waitForResponse(row => row.url().endsWith(api + "/program"), {timeout: 35_000});
  await page.goto("/pelabuhan");
  const received = await response;
  expect(received.status()).toBe(200);
  const program = await received.json();
  expect(program.groups).toHaveLength(8);
  expect(program.scenario_matrix).toHaveLength(6);
  expect(program.examples).toHaveLength(1);

  const save = page.waitForResponse(row => row.url().endsWith(api + "/proposals") && row.request().method() === "POST");
  await page.getByRole("button", {name: "Simpan versi usulan"}).click();
  const record = await save;
  expect(record.status()).toBe(201);
  expect(record.request().postDataJSON()).toMatchObject({groups: {}, shocks: {}, patches: [], case_id: "program-12"});
  await expect(page.getByText("Versi 1 tersimpan.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", {name: "Jalankan simulasi"})).toBeEnabled();
  if (process.env.DEC_UX_LIVE_RUN === "1") {
    const submitted = page.waitForResponse(row => row.url().endsWith(api + "/runs") && row.request().method() === "POST", {timeout: 70_000});
    await page.getByRole("button", {name: "Jalankan simulasi"}).click();
    expect((await submitted).ok()).toBe(true);
    await expect(page.getByRole("heading", {name: "Hasil simulasi tersimpan"})).toBeVisible();
    await expect(page.getByRole("link", {name: "JSON", exact: true})).toHaveAttribute("href", /\/runs\/kendal-[a-f0-9]{64}\/export\/json$/);
    await page.reload();
    await expect(page.getByRole("heading", {name: "Hasil simulasi tersimpan"})).toBeVisible();
  }
});
