import { expect, test } from "../../web/node_modules/@playwright/test";

const reference = process.env.ATLAS_REFERENCE_URL ?? "http://127.0.0.1:3020";
const hrefs = (items: string[]) => items.map(href => href.split("?")[0]).filter(href => !["/atlas/simulasi", "/atlas/kalkulator-makro"].includes(href));

test("Atlas asli dan navigasi simulasi berada pada satu alamat", async ({ page, context, request }, info) => {
  const source = await context.newPage();
  try {
    await source.goto(reference + "/atlas/ikhtisar");
    await page.goto("/");
    await expect(page).toHaveURL(/\/atlas\/ikhtisar(?:\?.*)?$/, { timeout: 12000 });
    await expect(page).toHaveTitle(/Simulator Ekonomi Daerah Kabupaten Kendal/);
    await expect(page.locator(".sidebar .merek strong")).toHaveText("Simulator Ekonomi Daerah");
    const sourceNav = source.locator("nav[aria-label='Navigasi Atlas']").first();
    const targetNav = page.locator("nav[aria-label='Navigasi Atlas']").first();
    const links = await sourceNav.locator("a[href]").evaluateAll(list => list.map(link => link.getAttribute("href") ?? ""));
    expect(links.length).toBeGreaterThan(10);
    const mergedLinks = await targetNav.locator("a[href]").evaluateAll(list => list.map(link => link.getAttribute("href") ?? ""));
    expect(hrefs(mergedLinks)).toEqual(hrefs(links));
    const originalAsset = await page.locator("link[rel='stylesheet'][href*='/_next/']").first().getAttribute("href");
    expect(originalAsset).toBeTruthy();
    const css = await request.get(originalAsset!);
    expect(css.ok()).toBe(true);
    expect(css.headers()["content-type"]).toContain("text/css");
    const module = await request.get("/atlas/peta?wilayah=33.24");
    expect(module.ok()).toBe(true);
    const node = page.locator("body");
    const resultColor = await node.evaluate(element => getComputedStyle(element).backgroundColor);
    const originalColor = await source.locator("body").evaluate(element => getComputedStyle(element).backgroundColor);
    expect(resultColor).toBe(originalColor);
    await expect(page.getByRole("heading", { name: "Ekonomi Kendal", exact: true })).toBeVisible({ timeout: 22000 });
    await expect(source.getByRole("heading", { name: "Ekonomi Kendal", exact: true })).toBeVisible({ timeout: 22000 });
    await source.screenshot({ path: info.outputPath("atlas-acuan.png"), animations: "disabled" });
    await page.screenshot({ path: info.outputPath("atlas-ikhtisar.png"), animations: "disabled" });
    await page.getByLabel("Periode", { exact: true }).selectOption("2025");
    const link = page.locator("nav[aria-label='Navigasi Atlas'] a[href^='/atlas/simulasi']:visible");
    if (!(await link.count())) {
      await page.getByRole("button", { name: /buka (menu|navigasi)|menu/i }).first().click();
    }
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", /[?&]periode=2025(?:&|$)/);
    await link.click();
    await expect(page).toHaveURL(/\/atlas\/simulasi\?.*periode=2025/);
    await expect(page.getByRole("heading", { name: /simulasi/i, level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath("atlas-simulasi.png"), animations: "disabled" });
  } finally {
    await source.close();
  }
});

test("kalkulator menghitung PDRB, tenaga kerja, harga, dan seri Atlas", async ({ page, request }, info) => {
  await page.goto("/atlas/kalkulator-makro");
  await expect(page.getByRole("heading", { name: "Kalkulator Makro", level: 1 })).toBeVisible();
  await page.getByLabel("Pertumbuhan riil skenario (%)", { exact: true }).fill("0");
  await page.getByLabel("Perubahan deflator per tahun (%)", { exact: true }).fill("10");
  await page.getByLabel("Horizon proyeksi (tahun)", { exact: true }).fill("1");
  const projection = page.getByRole("region", { name: "Lintasan PDRB" });
  await expect(projection.getByRole("row").last()).toContainText("40.192,08");
  await expect(projection.getByRole("row").last()).toContainText("71.049,88");
  await page.getByLabel("Perubahan penduduk bekerja (orang)", { exact: true }).fill("1000");
  const labor = page.getByRole("region", { name: "Tenaga kerja dan pengangguran", exact: true });
  await expect(labor.getByText("28.801", { exact: true })).toBeVisible();
  await page.getByLabel("Perubahan penduduk bekerja (orang)", { exact: true }).fill("30000");
  await expect(labor.getByRole("status")).toContainText("Angkatan kerja harus positif");
  await page.getByLabel("Nilai nominal (Rp miliar)", { exact: true }).fill("110");
  await page.getByLabel("Inflasi konsumen satu periode (%)", { exact: true }).fill("10");
  const prices = page.getByRole("region", { name: "Harga, suku bunga, dan kurs", exact: true });
  await expect(prices.getByText("100", { exact: true })).toBeVisible();
  const series = await request.get("/api/v3/kendal/macro/atlas-series");
  expect(series.ok()).toBe(true);
  expect((await series.json()).series.length).toBeGreaterThan(50);
  const comparison = page.getByRole("region", { name: "Perbandingan indikator Atlas", exact: true });
  await comparison.getByRole("combobox", { name: "Pembanding Atlas", exact: true }).selectOption("manual");
  await comparison.getByRole("spinbutton", { name: /Nilai pembanding asumsi/ }).fill("12345");
  await expect(comparison.getByText("12.345", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("kalkulator-makro.png"), animations: "disabled" });
});

async function fillMicro(page: import("../../web/node_modules/@playwright/test").Page) {
  const panel = page.getByRole("region", { name: "Dampak ekonomi", exact: true });
  await panel.getByLabel("Tahun dampak", { exact: true }).fill("2028");
  await panel.getByLabel("Satuan volume", { exact: true }).fill("layanan");
  await panel.getByLabel("Volume tanpa skenario", { exact: true }).fill("100000");
  await panel.getByLabel("Volume dengan skenario", { exact: true }).fill("150000");
  await panel.getByLabel("Harga satuan tanpa skenario (Rp)", { exact: true }).fill("20000");
  await panel.getByLabel("Harga satuan dengan skenario (Rp)", { exact: true }).fill("18000");
  await panel.getByLabel("Input antara tanpa skenario (Rp miliar)", { exact: true }).fill("0.8");
  await panel.getByLabel("Input antara dengan skenario (Rp miliar)", { exact: true }).fill("1.1");
  await panel.getByLabel("Upah tanpa skenario (Rp miliar)", { exact: true }).fill("0.4");
  await panel.getByLabel("Upah dengan skenario (Rp miliar)", { exact: true }).fill("0.6");
  await panel.getByLabel("Pekerjaan langsung tanpa skenario (FTE)", { exact: true }).fill("5");
  await panel.getByLabel("Pekerjaan langsung dengan skenario (FTE)", { exact: true }).fill("7");
}

async function simulate(page: import("../../web/node_modules/@playwright/test").Page, kind: string) {
  await expect(page.getByRole("region", { name: "Dampak ekonomi", exact: true }).getByText(/Data resmi · ADHK 2010/)).toBeVisible();
  const response = page.waitForResponse(response =>
    response.url().endsWith("/macro/simulate") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Jalankan simulasi", exact: true }).click();
  const result = await response;
  const data = await result.json();
  expect(result.ok(), JSON.stringify(data).slice(0, 1000)).toBe(true);
  expect(data.input.scenario_kind).toBe(kind);
  expect(data.micro.delta.worker_wages_real_idr_billion).toBeCloseTo(0.2);
  expect(data.micro.common_volume_user_saving_real_idr_billion).toBeCloseTo(0.2);
  const year = data.years.find((item: { year: number }) => item.year === 2028);
  expect(year.pdrb_delta_real_idr_billion).toBeCloseTo(0.4);
  expect(year.operation_net_fte).toBe(2);
  await expect(page.getByRole("heading", { name: "Hasil mikro tahunan", exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "Tabel dampak mikro tahunan", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hasil proyeksi tahunan", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  return data;
}

test("Pelabuhan Kendal memperbarui dampak lintas desa dan kalkulator secara langsung", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Geser titik 3D diuji dengan tetikus desktop.");
  test.setTimeout(100000);
  await page.goto("/atlas/simulasi");
  const panel = page.getByRole("region", { name: "Dampak makro langsung", exact: true });
  const table = panel.getByRole("region", { name: "Tabel dampak kecamatan dan desa" });
  await expect(panel.getByText(/Pelabuhan Kendal · data kajian · hasil parsial/)).toBeVisible({ timeout: 20000 });
  await expect(table.getByRole("row", {name: /Kecamatan Kaliwungu/})).toBeVisible();
  await expect(table.getByRole("row", {name: /Wonorejo/})).toContainText("—");
  await page.getByRole("button", {name: "Isi asumsi uji Pelabuhan Kendal", exact: true}).click();
  const kpis = panel.locator(":scope > dl");
  await expect(kpis.getByText("30", {exact: true})).toBeVisible();
  await expect(kpis.getByText("40", {exact: true})).toBeVisible();
  await page.getByLabel("Belanja riil konstruksi 1 (Rp miliar)", {exact: true}).fill("120");
  await expect(kpis.getByText("36", {exact: true})).toBeVisible();

  await page.getByLabel("Lintang (latitude)", {exact: true}).fill("-6.9267");
  await page.getByRole("button", {name: "Lihat tapak", exact: true}).click();
  const map = page.getByRole("region", {name: "Penempatan di peta"});
  await expect(map.locator("[data-map-mode='3d']")).toBeVisible({ timeout: 45000 });
  const marker = map.getByLabel("Geser titik tapak", {exact: true});
  await marker.scrollIntoViewIfNeeded();
  await expect(table.getByRole("row", {name: /Wonorejo/})).toBeVisible();
  const markerBox = (await marker.boundingBox())!;
  const x = markerBox.x + markerBox.width / 2;
  const y = markerBox.y + markerBox.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 125, {steps: 14});
  await page.mouse.up();
  await expect.poll(async () => Number(await page.getByLabel("Lintang (latitude)", {exact: true}).inputValue())).toBeLessThan(-6.927);
  await expect(table.getByRole("row", {name: /Mororejo/})).toBeVisible({ timeout: 15000 });
  await expect(kpis.getByText("36", {exact: true})).toBeVisible();

  await page.getByLabel("Bujur (longitude)", {exact: true}).fill("110.247");
  await page.getByLabel("Lintang (latitude)", {exact: true}).fill("-6.9204");
  await expect(table.getByRole("row", {name: /Kecamatan Brangsong/})).toBeVisible({ timeout: 12000 });
  await expect(kpis.getByText("36", {exact: true})).toBeVisible();
  await table.scrollIntoViewIfNeeded();
  await page.screenshot({path: info.outputPath("pelabuhan-dampak-wilayah.png"), animations: "disabled"});

  await panel.getByRole("link", {name: "Buka hasil di Kalkulator Makro"}).click();
  await expect(page.getByRole("region", {name: "Pratinjau simulasi terakhir"}).getByRole("row", {name: /Brangsong/})).toBeVisible();
  await page.getByRole("combobox", {name: "Pertumbuhan riil acuan", exact: true}).selectOption("high");
  await page.getByLabel("Horizon proyeksi (tahun)", {exact: true}).fill("3");
  await page.getByRole("link", {name: "Pakai acuan dan horizon ini di Simulasi"}).click();
  await expect(page).toHaveURL(/\/atlas\/simulasi\?acuan=high&akhir=2028#simulasi-makro$/);
  await expect(page.getByRole("combobox", {name: "Pertumbuhan tanpa proyek", exact: true})).toHaveValue("high", {timeout: 20000});
  await expect(page.getByLabel("Tahun akhir proyeksi (opsional)", {exact: true})).toHaveValue("2028");
  await expect(page.getByRole("combobox", {name: "Tahun dampak wilayah", exact: true}).locator("option").last()).toHaveText("2028", {timeout: 15000});
});

test("kebijakan titik menghitung ulang sebaran tanpa menyimpan simulasi", async ({ page }) => {
  await page.goto("/atlas/simulasi");
  await page.getByRole("radio", { name: "Kebijakan", exact: true }).check();
  await page.getByLabel("Nama kebijakan", { exact: true }).fill("Skenario layanan uji");
  await page.getByRole("combobox", { name: "Lapangan usaha terdampak", exact: true }).selectOption("P");
  await fillMicro(page);
  const panel = page.getByRole("region", { name: "Dampak makro langsung", exact: true });
  await expect(panel.getByText(/Skenario berlaku untuk seluruh kabupaten/)).toBeVisible();
  await expect(panel.locator("dl").getByText("0,4", {exact: true})).toBeVisible();
  await page.getByLabel("Bujur kebijakan (longitude)").fill("110.282");
  await page.getByLabel("Lintang kebijakan (latitude)").fill("-6.934");
  await expect(panel.getByRole("row", { name: /Mororejo/ })).toContainText("0,4");
  await expect(panel.getByRole("row", { name: /Kecamatan Kaliwungu/ })).toBeVisible();
});

test("Pelabuhan Kendal menampilkan pemasok, UMKM, dan pendapatan rumah tangga pada peta 3D", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Lapisan WebGL diperiksa pada desktop.");
  test.setTimeout(100000);
  await page.goto("/atlas/simulasi");
  await page.getByRole("button", {name: "Isi asumsi uji Pelabuhan Kendal", exact: true}).click({timeout: 20000});
  const indirect = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
  const metrics = indirect.locator("dl");
  await expect(metrics.getByText("30", {exact: true})).toBeVisible({timeout: 20000});
  await expect(metrics.getByText("15", {exact: true})).toBeVisible();
  await expect(metrics.getByText("6", {exact: true})).toBeVisible();
  const table = indirect.getByRole("region", {name: "Tabel dampak tidak langsung"});
  await expect(table.getByRole("row", {name: /Wonorejo/})).toContainText("18");
  await expect(table.getByRole("row", {name: /Mororejo/})).toContainText("9");
  await expect(table.getByRole("row", {name: /Belum teralokasi/})).toContainText("3");
  const map = page.getByRole("region", {name: "Peta dampak Kabupaten Kendal", exact: true});
  await expect(map).toHaveAttribute("data-map-mode", "3d", {timeout: 42000});
  await expect(map).toHaveAttribute("data-impact-level", "desa");
  await expect(map).toHaveAttribute("data-impact-regions", "2");
  await page.getByRole("combobox", {name: "Indikator dampak tidak langsung", exact: true}).selectOption("household_supplier_income");
  await page.getByRole("combobox", {name: "Tingkat wilayah dampak tidak langsung", exact: true}).selectOption("kecamatan");
  await expect(table.getByRole("row", {name: /Kecamatan Kaliwungu/})).toContainText("2,4");
  await expect(table.getByRole("row", {name: /Kecamatan Brangsong/})).toContainText("2,4");
  await expect(table.getByRole("row", {name: /Belum teralokasi/})).toContainText("1,2");
  await expect(map).toHaveAttribute("data-impact-level", "kecamatan");
  await expect(map).toHaveAttribute("data-impact-regions", "2");
  await page.getByRole("button", {name: "Lihat sebaran kabupaten", exact: true}).click();
  await map.scrollIntoViewIfNeeded();
  await expect(page.getByRole("heading", { name: "Dampak tidak langsung", exact: true })).toBeVisible();
  await page.screenshot({path: info.outputPath("pelabuhan-peta-3d-dampak-lanjutan.png"), animations: "disabled"});
  await page.getByRole("link", {name: "Buka hasil di Kalkulator Makro"}).click();
  await expect(page.getByRole("region", {name: "Sebaran dampak tidak langsung"}).getByText("15", {exact: true})).toBeVisible({timeout: 15000});
});

test("kalibrasi Pelabuhan Kendal menampilkan nilai, sumber, dan keyakinan pada peta 3D", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Lapisan bukti 3D diperiksa pada desktop.");
  test.setTimeout(95000);
  await page.goto("/atlas/simulasi");
  await page.getByRole("button", {name: "Uji Pelabuhan Kendal dengan rasio BPS", exact: true}).click({timeout: 23000});
  const panel = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
  const map = page.getByRole("region", {name: "Peta dampak Kabupaten Kendal", exact: true});
  const selectLayer = panel.getByRole("combobox", {name: "Lapisan bukti dan hasil", exact: true});
  const table = panel.getByRole("region", {name: "Tabel dampak tidak langsung", exact: true});
  await expect(table.getByRole("row", {name: /Wonorejo/})).toContainText("Rendah", {timeout: 17000});
  await expect(map).toHaveAttribute("data-map-mode", "3d", {timeout: 42000});
  await panel.getByRole("combobox", {name: "Indikator dampak tidak langsung", exact: true}).selectOption("supplier_va");
  await selectLayer.selectOption("quality");
  await expect(map).toHaveAttribute("data-impact-mode", "quality");
  await expect(map).toHaveAttribute("data-impact-regions", "2");
  await expect(page.getByLabel("Legenda peta", {exact: true})).toContainText("BPS Provinsi Jawa Tengah");
  await expect(page.getByLabel("Legenda peta", {exact: true})).toContainText("Di luar alokasi");
  await page.getByRole("button", {name: "Lihat sebaran kabupaten", exact: true}).click();
  await map.scrollIntoViewIfNeeded();
  await page.screenshot({path: info.outputPath("pelabuhan-keyakinan-desa-3d.png"), animations: "disabled"});
  await selectLayer.selectOption("industry");
  await expect(map).toHaveAttribute("data-impact-level", "kecamatan");
  await expect(map).toHaveAttribute("data-impact-regions", "20");
  const official = panel.getByRole("region", {name: "Data resmi per wilayah"});
  await expect(official.getByRole("row", {name: /Kaliwungu 196 Tinggi/})).toBeVisible();
  await selectLayer.selectOption("residents");
  await expect(map).toHaveAttribute("data-impact-level", "desa");
  await expect(map).toHaveAttribute("data-impact-regions", "286");
  await panel.getByRole("searchbox", {name: "Cari wilayah pada data resmi"}).fill("33.24.08.2014");
  await expect(official.getByRole("row", {name: /Wonorejo/})).toContainText("4.730");
  await panel.getByText("Sumber dan dasar kalibrasi Pelabuhan Kendal", {exact: true}).click();
  await expect(panel.getByText("Rp3.489.893", {exact: true})).toBeVisible();
  await expect(panel.getByRole("link", {name: /Tabel I-O Jawa Tengah 2016/}).first()).toBeVisible();
});

test("audit Atlas dan FS menunjukkan cakupan bukti Pelabuhan Kendal per desa dan kecamatan", async ({page}, info) => {
  test.skip(info.project.name !== "desktop", "Peta audit diperiksa pada desktop.");
  await page.goto("/atlas/simulasi");
  const panel = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
  const layer = panel.getByRole("combobox", {name: "Lapisan bukti dan hasil"});
  await expect(layer).toHaveValue("audit", {timeout: 15000});
  const angle = page.getByRole("region", {name: "Peta dampak Kabupaten Kendal", exact: true});
  await expect(angle).toHaveAttribute("data-map-mode", "3d", {timeout: 42000});
  await expect(angle).toHaveAttribute("data-impact-mode", "quality");
  await expect(angle).toHaveAttribute("data-impact-regions", "286");
  const table = panel.getByRole("table", {name: /Ketersediaan bukti per wilayah/});
  const search = panel.getByRole("searchbox", {name: "Cari wilayah audit"});
  await search.fill("33.24.08.2014");
  await expect(table.getByRole("row", {name: /Wonorejo/}).getByRole("cell", {name: "Belum cukup", exact: true})).toHaveCount(3);
  await panel.getByRole("combobox", {name: "Tingkat wilayah dampak tidak langsung"}).selectOption("kecamatan");
  await expect(angle).toHaveAttribute("data-impact-regions", "20");
  await search.fill("Kaliwungu");
  await expect(table.getByRole("row", {name: /Kaliwungu/}).first().getByRole("cell", {name: "Belum cukup", exact: true})).toHaveCount(3);
  const reported = panel.getByLabel("Realisasi agregat yang ditemukan");
  await expect(reported.getByText("Rp481.511.500", {exact: true})).toBeVisible();
  await expect(reported.getByText("4 orang", {exact: true})).toBeVisible();
  await panel.getByText("Anggaran historis Pelabuhan Kendal dalam FS", {exact: true}).click();
  const budget = panel.getByRole("table", {name: /Anggaran operasional 2018–2022/});
  await expect(budget.getByRole("row", {name: /2021/})).toContainText("2.979.750.000");
});

test("impor Pelabuhan Kendal memperbarui dampak desa dan kecamatan pada peta 3D", async ({page, request}, info) => {
  test.skip(info.project.name !== "desktop", "Impor dan peta WebGL diperiksa pada desktop.");
  test.setTimeout(95000);
  await page.goto("/atlas/simulasi");
  const form = page.getByRole("group", {name: "Impor bukti Pelabuhan Kendal"});
  const panel = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
  const map = page.getByRole("region", {name: "Peta dampak Kabupaten Kendal", exact: true});
  const table = panel.getByRole("region", {name: "Tabel dampak tidak langsung"});
  const prefix = "/api/v3/kendal/macro/port-import/";
  async function csv(label: string, kind: string, rows: string, valid = true) {
    const template = await request.get(prefix + kind + "/template");
    expect(template.ok()).toBe(true);
    const completed = page.waitForResponse(response => response.url().includes(prefix + kind + "/csv"));
    await form.getByLabel(label, {exact: true}).setInputFiles({
      name: kind + ".csv", mimeType: "text/csv", buffer: Buffer.from(await template.text() + rows),
    });
    const uploaded = await completed;
    expect(uploaded.status(), await uploaded.text()).toBe(valid ? 200 : 422);
  }
  await csv("Transaksi pemasok", "suppliers", "INV-1,2027,KONSTRUKSI,SUP-A,33.24.08.2014,,15000000000,NOMINAL,150,DOC-1\n" +
    "INV-2,2027,KONSTRUKSI,SUP-B,33.24.09.2010,TIDAK,3000000000,ADHK2010,,DOC-2\n" +
    "INV-3,2027,KONSTRUKSI,SUP-C,TIDAK_DIKETAHUI,YA,4000000000,ADHK2010,,DOC-3\n");
  const wonorejo = table.getByRole("row", {name: /Wonorejo/});
  await expect(wonorejo.getByRole("cell", {name: "10", exact: true})).toBeVisible({timeout: 24000});
  await expect(wonorejo).toContainText("Terbatas");
  await expect(panel.getByText(/lokasi tidak diketahui Rp4 miliar/)).toBeVisible();
  const indicator = panel.getByRole("combobox", {name: "Indikator dampak tidak langsung"});
  await indicator.selectOption("sme_sales");
  await expect(wonorejo).toContainText("Belum cukup");
  await csv("Register status UMKM", "sme", "SUP-A,2027,YA,RUJ-1\n");
  await expect(wonorejo.getByRole("cell", {name: "10", exact: true})).toBeVisible();
  await expect(wonorejo).toContainText("Terbatas");
  await csv("Upah dan domisili", "payroll", "PAY-1,2027,PROYEK,33.24.08.2015,2500000000,ADHK2010,,DOC-1\n" +
    "PAY-2,2027,PEMASOK,33.24.09.2010,1500000000,ADHK2010,,DOC-2\n");
  await csv("Upah dan domisili", "payroll", "INVALID,2027,PROYEK,BAD,999,ADHK2010,,DOC-X\n", false);
  await expect(form.getByRole("alert")).toContainText("Kode desa tidak dikenal");
  await indicator.selectOption("household_total_income");
  await panel.getByRole("combobox", {name: "Tingkat wilayah dampak tidak langsung"}).selectOption("kecamatan");
  await panel.getByRole("combobox", {name: "Lapisan bukti dan hasil"}).selectOption("quality");
  await expect(map).toHaveAttribute("data-map-mode", "3d", {timeout: 42000});
  await expect(map).toHaveAttribute("data-impact-level", "kecamatan");
  await expect(map).toHaveAttribute("data-impact-regions", "2");
  await expect(map).toHaveAttribute("data-impact-mode", "quality");
  const kaliwungu = table.getByRole("row", {name: /Kecamatan Kaliwungu/});
  const brangsong = table.getByRole("row", {name: /Kecamatan Brangsong/});
  await expect(kaliwungu.getByRole("cell", {name: "2,5", exact: true})).toBeVisible();
  await expect(kaliwungu).toContainText("Terbatas");
  await expect(brangsong.getByRole("cell", {name: "1,5", exact: true})).toBeVisible();
  await expect(brangsong).toContainText("Terbatas");
  await expect(page.getByLabel("Legenda peta", {exact: true})).toContainText("Upah dan domisili");
  const run = page.waitForResponse(response => response.url().endsWith("/macro/simulate"));
  await page.getByRole("button", {name: "Jalankan simulasi", exact: true}).click();
  const response = await run;
  expect(response.ok(), await response.text()).toBe(true);
  const saved = await response.json();
  expect(saved.port_import).toHaveLength(3);
  expect(saved.indirect.years.find((row: {year: number}) => row.year === 2027).county.household_total_income).toBe(4);
});

test("kebijakan menghitung dampak pelaku usaha dan PDRB pada run yang sama", async ({ page, request }, info) => {
  await page.goto("/atlas/simulasi");
  await page.getByRole("radio", { name: "Kebijakan", exact: true }).check();
  await page.getByLabel("Nama kebijakan", { exact: true }).fill("Tarif layanan pendidikan uji");
  await page.getByLabel("Bujur kebijakan (longitude)").fill("110.061");
  await page.getByLabel("Lintang kebijakan (latitude)").fill("-7.0683");
  const model = page.getByRole("combobox", { name: "Model 3D kebijakan (opsional)", exact: true });
  await expect(model).toHaveValue("");
  await model.selectOption("sekolah-satu-lantai");
  await expect(page.getByLabel("Panjang model kebijakan (m)", { exact: true })).toHaveValue("30");
  if (info.project.name === "desktop") {
    await page.getByRole("button", { name: "Lihat lokasi", exact: true }).click();
    await expect(page.locator("[data-map-mode='3d']")).toBeVisible({ timeout: 35000 });
    await expect(page.getByLabel("Geser titik tapak", { exact: true })).toBeVisible();
  }
  await page.getByRole("combobox", { name: "Lapangan usaha terdampak", exact: true }).selectOption("P");
  await fillMicro(page);
  const data = await simulate(page, "policy");
  expect(data.input.sector_id).toBe("P");
  expect(data.input.context).toMatchObject({
    latitude: -7.0683, longitude: 110.061, template_id: "sekolah-satu-lantai", template_version: "1",
    length_m: 30, width_m: 12, height_m: 6, area_m2: 360, rotation_deg: 0,
  });
  expect(data.input.context.template_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(data.input.context.asset_hash).toMatch(/^[0-9a-f]{64}$/);
  const exported = await request.get(await page.getByRole("link", { name: "Unduh hasil JSON" }).getAttribute("href") ?? "");
  expect(exported.ok()).toBe(true);
  expect((await exported.json()).run_id).toBe(data.run_id);
  await page.getByRole("heading", { name: "Hasil mikro tahunan", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("dampak-kebijakan.png"), animations: "disabled" });
  await page.getByRole("radio", { name: "Proyek", exact: true }).check();
  await page.getByRole("radio", { name: "Kebijakan", exact: true }).check();
  await expect(page.getByLabel("Nama kebijakan", { exact: true })).toHaveValue("Tarif layanan pendidikan uji");
  await expect(model).toHaveValue("sekolah-satu-lantai");
  await expect(page.getByRole("heading", { name: "Hasil mikro tahunan", exact: true })).toBeVisible();
});

test("proyek menempatkan stok berskala meter pada peta 3D lalu menghitung dampaknya", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Render WebGL ditelusuri pada viewport desktop.");
  await page.goto("/atlas/simulasi");
  await page.getByRole("radio", { name: "Proyek", exact: true }).check();
  await page.getByRole("combobox", { name: "Jenis proyek", exact: true }).selectOption("sekolah");
  await page.getByLabel("Nama usulan").fill("Sekolah uji Sukomangli");
  await page.getByLabel("Bujur (longitude)").fill("110.061");
  await page.getByLabel("Lintang (latitude)").fill("-7.0683");
  await page.getByRole("button", { name: "Lihat tapak" }).click();
  await expect(page.getByRole("list", { name: "Irisan desa" }).getByText("Sukomangli")).toBeVisible({ timeout: 20000 });
  await expect(page.locator("[data-map-mode='3d']")).toBeVisible({ timeout: 42000 });
  const marker = page.getByLabel("Geser titik tapak", { exact: true });
  await expect(marker).toBeVisible();
  const map = page.getByRole("region", { name: "Penempatan di peta" });
  await map.scrollIntoViewIfNeeded();
  await expect.poll(async () => {
    const point = await marker.boundingBox();
    const bounds = await map.boundingBox();
    return !!point && !!bounds && point.x > bounds.x + 100 && point.x < bounds.x + bounds.width - 100;
  }, { timeout: 15000 }).toBe(true);
  const markerBox = (await marker.boundingBox())!;
  const centerX = markerBox.x + markerBox.width / 2;
  const centerY = markerBox.y + markerBox.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 24, centerY, { steps: 8 });
  await page.mouse.up();
  const longitude = page.getByLabel("Bujur (longitude)");
  await expect(longitude).not.toHaveValue("110.061");
  const movedLongitude = Number(await longitude.inputValue());
  const movedLatitude = Number(await page.getByLabel("Lintang (latitude)").inputValue());
  expect(Math.abs(movedLongitude - 110.061)).toBeLessThan(0.01);
  await page.screenshot({ path: info.outputPath("tapak-usulan-3d.png"), animations: "disabled" });
  await fillMicro(page);
  const data = await simulate(page, "project");
  expect(data.input.context).toMatchObject({ latitude: movedLatitude, longitude: movedLongitude, template_id: "sekolah-satu-lantai", area_m2: 360 });
});
