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

async function enterPortConstruction(page: import("../../web/node_modules/@playwright/test").Page) {
  const construction = page.getByRole("group", {name: "Konstruksi", exact: true});
  await construction.getByLabel("Belanja riil konstruksi 1 (Rp miliar)", {exact: true}).fill("100");
  await construction.getByLabel("Porsi belanja Kendal (%)", {exact: true}).first().fill("60");
  await construction.getByLabel("Porsi nilai tambah (%)", {exact: true}).first().fill("50");
  await construction.getByLabel("Pekerjaan langsung (FTE-tahun)", {exact: true}).first().fill("40");
}

async function enterPortIndirect(page: import("../../web/node_modules/@playwright/test").Page, calibrated = false) {
  await enterPortConstruction(page);
  await page.getByRole("checkbox", {name: "Hitung dampak tidak langsung", exact: true}).check();
  if (calibrated) {
    await page.getByRole("checkbox", {name: "Gunakan rasio nilai tambah pemasok dari BPS Jawa Tengah", exact: true}).check();
  } else {
    await page.getByLabel("Porsi nilai tambah pemasok (%)", {exact: true}).fill("40");
  }
  await page.getByLabel("Porsi pengadaan ke UMKM (%)", {exact: true}).fill("50");
  await page.getByLabel("Porsi upah dari nilai tambah pemasok (%)", {exact: true}).fill("50");
  await page.getByLabel("Porsi upah dari nilai tambah langsung (%)", {exact: true}).fill("40");
  await page.getByLabel("Porsi pendapatan yang dibelanjakan kembali di Kendal (%)", {exact: true}).fill("60");
  const allocation = [
    ["33.24.08.2014", "60", "0"],
    ["33.24.08.2015", "30", "40"],
    ["33.24.09.2010", "0", "40"],
  ];
  for (const [index, [id, supplier, household]] of allocation.entries()) {
    await page.getByRole("button", {name: "Tambah desa penerima", exact: true}).click();
    await page.getByRole("combobox", {name: "Desa atau kelurahan penerima " + (index + 1), exact: true}).selectOption(id, {timeout: 12000});
    await page.getByLabel("Bobot pemasok " + (index + 1) + " (%)", {exact: true}).fill(supplier);
    await page.getByLabel("Bobot rumah tangga " + (index + 1) + " (%)", {exact: true}).fill(household);
  }
}

test("rincian Pelabuhan Kendal memperbarui dampak dan mengirim pratinjau ke kalkulator", async ({ page }, info) => {
  test.setTimeout(100000);
  await page.goto("/atlas/simulasi#simulasi-makro");
  const panel = page.getByRole("region", { name: "Dampak makro langsung", exact: true });
  const table = panel.getByRole("region", { name: "Tabel dampak kecamatan dan desa" });
  const sources = page.getByRole("region", {name: "Data dan asumsi Pelabuhan Kendal PH1"});
  const investment = sources.getByRole("button", {name: "Rp310 miliar", exact: true});
  await investment.click();
  const citation = page.getByRole("dialog", {name: "Sumber dan dasar angka"});
  await expect(citation.getByRole("link", {name: "Kajian FS Pelabuhan Kendal · CAPEX Aktivasi"}))
    .toHaveAttribute("href", "/api/v3/kendal/macro/port-cost-reference");
  await citation.getByRole("button", {name: "Tutup panel sumber"}).click();
  await expect(investment).toBeFocused();
  await expect(sources.getByText(/Realisasi pengoperasian dan pemeliharaan/)).toContainText("481.511.500");
  await expect(sources.getByRole("region", {name:"Data penduduk sekitar pelabuhan"}).getByRole("row")).toHaveCount(5);
  const construction = page.getByRole("group", {name: "Konstruksi", exact: true});
  await expect(construction.getByLabel("Porsi belanja Kendal (%)", {exact: true}).first()).toHaveValue("");
  await expect(construction.getByLabel("Pekerjaan langsung (FTE-tahun)", {exact: true}).first()).toHaveValue("");
  await expect(panel.getByText(/Pelabuhan Kendal · skenario presentasi PH1/).first()).toBeVisible({ timeout: 20000 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await expect(table.getByRole("row", {name: /Kecamatan Kaliwungu/})).toBeVisible();
  await expect(table.getByRole("row", {name: /Wonorejo/})).toBeVisible();
  await enterPortConstruction(page);
  await page.getByRole("button", {name: "Tambah tahun pembanding", exact: true}).click();
  await page.getByLabel("Tahun pembanding", {exact: true}).fill("2027");
  await page.getByLabel("PDRB yang berpindah (Rp miliar)", {exact: true}).fill("0");
  await page.getByLabel("PDRB dari alternatif dana (Rp miliar)", {exact: true}).fill("0");
  await page.getByLabel("Konstruksi dari alternatif (FTE-tahun)", {exact: true}).fill("0");
  const kpis = panel.locator(":scope > dl");
  await expect(kpis.getByText("30", {exact: true})).toBeVisible();
  await expect(kpis.getByText("40", {exact: true})).toBeVisible();
  await page.getByLabel("Belanja riil konstruksi 1 (Rp miliar)", {exact: true}).fill("120");
  await expect(kpis.getByText("36", {exact: true})).toBeVisible();

  await expect(table.getByRole("row", {name: /Wonorejo/}).getByRole("cell", {name: "36", exact: true})).toBeVisible();
  await table.scrollIntoViewIfNeeded();
  await page.screenshot({path: info.outputPath("pelabuhan-dampak-wilayah.png"), animations: "disabled"});

  await panel.getByRole("link", {name: "Buka hasil di Kalkulator Makro"}).click();
  const linked = page.getByRole("region", {name: "Pratinjau simulasi terakhir"});
  await expect(linked.getByRole("region", {name: "Tabel dampak kecamatan dan desa"})
    .getByRole("row", {name: /Wonorejo/}).getByRole("cell", {name: "36", exact: true})).toBeVisible();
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
  await page.getByRole("button", { name: "Simulasi kebijakan", exact: true }).click();
  await page.getByLabel("Nama kebijakan", { exact: true }).fill("Skenario layanan uji");
  await page.getByRole("combobox", { name: "Lapangan usaha terdampak", exact: true }).selectOption("P");
  await fillMicro(page);
  const panel = page.getByRole("region", { name: "Dampak makro langsung", exact: true });
  await expect(panel.getByText(/Skenario berlaku untuk seluruh kabupaten/)).toBeVisible();
  await expect(panel.locator("dl").getByText("0,4", {exact: true})).toBeVisible();
  await page.getByRole("button", { name: "Pilih lokasi kebijakan", exact: true }).click();
  const aim = page.getByRole("button", {name: /Pilih koordinat tapak/});
  await expect(aim).toBeVisible({timeout: 20000});
  await aim.press("Enter");
  await expect(page.getByLabel("Nama kebijakan", {exact: true})).toHaveValue("Skenario layanan uji");
  await expect(panel.getByRole("row", { name: /Pekuncen/ })).toContainText("0,4");
  await expect(panel.getByRole("row", { name: /Kecamatan Pegandon/ })).toBeVisible();
  await expect(page.getByRole("region", {name: "Peta lokasi proyek Kabupaten Kendal"})
    .getByRole("button", {name: "Skenario layanan uji", exact: true})).toHaveCount(0);
});

test("rincian Pelabuhan Kendal menampilkan pemasok, UMKM, dan pendapatan rumah tangga", async ({ page }, info) => {
  test.setTimeout(100000);
  await page.goto("/atlas/simulasi#simulasi-makro");
  await enterPortIndirect(page);
  const indirect = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
  const metrics = indirect.locator("dl");
  await expect(metrics.getByText("30", {exact: true})).toBeVisible({timeout: 20000});
  await expect(metrics.getByText("15", {exact: true})).toBeVisible();
  await expect(metrics.getByText("6", {exact: true})).toBeVisible();
  const table = indirect.getByRole("region", {name: "Tabel dampak tidak langsung"});
  await expect(table.getByRole("row", {name: /Wonorejo/})).toContainText("18");
  await expect(table.getByRole("row", {name: /Mororejo/})).toContainText("9");
  await expect(table.getByRole("row", {name: /Belum teralokasi/})).toContainText("3");
  await page.getByRole("combobox", {name: "Indikator dampak tidak langsung", exact: true}).selectOption("household_supplier_income");
  await page.getByRole("combobox", {name: "Tingkat wilayah dampak tidak langsung", exact: true}).selectOption("kecamatan");
  await expect(table.getByRole("row", {name: /Kecamatan Kaliwungu/})).toContainText("2,4");
  await expect(table.getByRole("row", {name: /Kecamatan Brangsong/})).toContainText("2,4");
  await expect(table.getByRole("row", {name: /Belum teralokasi/})).toContainText("1,2");
  await table.scrollIntoViewIfNeeded();
  await expect(page.getByRole("heading", { name: "Dampak tidak langsung", exact: true })).toBeVisible();
  await page.screenshot({path: info.outputPath("pelabuhan-dampak-lanjutan.png"), animations: "disabled"});
  await page.getByRole("link", {name: "Buka hasil di Kalkulator Makro"}).click();
  await expect(page.getByRole("region", {name: "Sebaran dampak tidak langsung"}).getByText("15", {exact: true})).toBeVisible({timeout: 15000});
});

test("kalibrasi Pelabuhan Kendal menampilkan nilai, sumber, dan keyakinan", async ({ page }, info) => {
  test.setTimeout(95000);
  await page.goto("/atlas/simulasi#simulasi-makro");
  await enterPortIndirect(page, true);
  const panel = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
  const selectLayer = panel.getByRole("combobox", {name: "Lapisan bukti dan hasil", exact: true});
  const table = panel.getByRole("region", {name: "Tabel dampak tidak langsung", exact: true});
  await expect(table.getByRole("row", {name: /Wonorejo/})).toContainText("Rendah", {timeout: 17000});
  await panel.getByRole("combobox", {name: "Indikator dampak tidak langsung", exact: true}).selectOption("supplier_va");
  await selectLayer.selectOption("quality");
  await expect(table.getByRole("row", {name: /Wonorejo/})).toContainText("Rendah");
  await expect(table.getByRole("row", {name: /Belum teralokasi/})).toBeVisible();
  await expect(panel.getByRole("link", {name: /Tabel I-O Jawa Tengah 2016/}).last()).toBeVisible();
  await table.scrollIntoViewIfNeeded();
  await page.screenshot({path: info.outputPath("pelabuhan-keyakinan-desa.png"), animations: "disabled"});
  await selectLayer.selectOption("industry");
  const official = panel.getByRole("region", {name: "Data resmi per wilayah"});
  await expect(official.getByRole("caption")).toHaveText("20 wilayah · 2019");
  await expect(official.getByRole("row", {name: /Kaliwungu 196 Tinggi/})).toBeVisible();
  await selectLayer.selectOption("residents");
  await expect(official.getByRole("caption")).toHaveText("286 wilayah · 2024");
  await panel.getByRole("searchbox", {name: "Cari wilayah pada data resmi"}).fill("33.24.08.2014");
  await expect(official.getByRole("row", {name: /Wonorejo/})).toContainText("4.730");
  await panel.getByText("Sumber dan dasar kalibrasi Pelabuhan Kendal", {exact: true}).click();
  await expect(panel.getByText("Rp3.489.893", {exact: true})).toBeVisible();
  await expect(panel.getByRole("link", {name: /Tabel I-O Jawa Tengah 2016/}).first()).toBeVisible();
});

test("audit Atlas dan FS menunjukkan cakupan bukti Pelabuhan Kendal per desa dan kecamatan", async ({page}) => {
  await page.goto("/atlas/simulasi#simulasi-makro");
  const panel = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
  const layer = panel.getByRole("combobox", {name: "Lapisan bukti dan hasil"});
  await layer.selectOption("audit", {timeout: 15000});
  const table = panel.getByRole("table", {name: /Ketersediaan bukti per wilayah/});
  await expect(table.getByRole("caption")).toContainText("286 dari 286 wilayah");
  const search = panel.getByRole("searchbox", {name: "Cari wilayah audit"});
  await search.fill("33.24.08.2014");
  await expect(table.getByRole("row", {name: /Wonorejo/}).getByRole("cell", {name: "Belum cukup", exact: true})).toHaveCount(3);
  await panel.getByRole("combobox", {name: "Tingkat wilayah dampak tidak langsung"}).selectOption("kecamatan");
  await expect(table.getByRole("caption")).toContainText("dari 20 wilayah");
  await search.fill("Kaliwungu");
  await expect(table.getByRole("row", {name: /Kaliwungu/}).first().getByRole("cell", {name: "Belum cukup", exact: true})).toHaveCount(3);
  const reported = panel.getByLabel("Realisasi agregat yang ditemukan");
  await expect(reported.getByText("Rp481.511.500", {exact: true})).toBeVisible();
  await expect(reported.getByText("4 orang", {exact: true})).toBeVisible();
  await panel.getByText("Anggaran historis Pelabuhan Kendal dalam FS", {exact: true}).click();
  const budget = panel.getByRole("table", {name: /Anggaran operasional 2018–2022/});
  await expect(budget.getByRole("row", {name: /2021/})).toContainText("2.979.750.000");
});

test("impor Pelabuhan Kendal memperbarui dampak desa dan kecamatan", async ({page, request}) => {
  test.setTimeout(95000);
  await page.goto("/atlas/simulasi#simulasi-makro");
  const form = page.getByRole("group", {name: "Impor bukti Pelabuhan Kendal"});
  const panel = page.getByRole("region", {name: "Sebaran dampak tidak langsung"});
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
  const kaliwungu = table.getByRole("row", {name: /Kecamatan Kaliwungu/});
  const brangsong = table.getByRole("row", {name: /Kecamatan Brangsong/});
  await expect(kaliwungu.getByRole("cell", {name: "2,5", exact: true})).toBeVisible();
  await expect(kaliwungu).toContainText("Terbatas");
  await expect(brangsong.getByRole("cell", {name: "1,5", exact: true})).toBeVisible();
  await expect(brangsong).toContainText("Terbatas");
  await expect(panel.getByText("Upah dan domisili", {exact: true}).first()).toBeVisible();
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
  await page.getByRole("button", { name: "Simulasi kebijakan", exact: true }).click();
  await page.getByLabel("Nama kebijakan", { exact: true }).fill("Tarif layanan pendidikan uji");
  await page.getByRole("button", { name: "Pilih lokasi kebijakan", exact: true }).click();
  const aim = page.getByRole("button", {name: /Pilih koordinat tapak/});
  await expect(aim).toBeVisible({timeout: 20000});
  await aim.press("ArrowRight");
  await aim.press("Enter");
  await page.getByRole("combobox", { name: "Lapangan usaha terdampak", exact: true }).selectOption("P");
  await fillMicro(page);
  const data = await simulate(page, "policy");
  expect(data.input.sector_id).toBe("P");
  expect(data.input.context).toMatchObject({ latitude: -7.008, longitude: 110.143 });
  expect(data.spatial.method).toBe("point");
  const exported = await request.get(await page.getByRole("link", { name: "Unduh hasil JSON" }).getAttribute("href") ?? "");
  expect(exported.ok()).toBe(true);
  expect((await exported.json()).run_id).toBe(data.run_id);
  await page.getByRole("heading", { name: "Hasil mikro tahunan", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("dampak-kebijakan.png"), animations: "disabled" });
  await expect(page.getByLabel("Nama kebijakan", { exact: true })).toHaveValue("Tarif layanan pendidikan uji");
  await expect(page.getByRole("region", {name: "Peta lokasi proyek Kabupaten Kendal"})
    .getByRole("button", {name: "Tarif layanan pendidikan uji", exact: true})).toBeVisible();
});

test("katalog menempatkan stok berskala meter pada peta 3D lalu menghitung dampaknya", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Render WebGL ditelusuri pada viewport desktop.");
  await page.goto("/katalog");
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
  const panel = page.getByRole("region", {name: "Simulasi PDRB dan tenaga kerja", exact: true});
  await panel.getByLabel("Tahun konstruksi 1", {exact: true}).fill("2027");
  await panel.getByLabel("Belanja riil konstruksi 1 (Rp miliar)", {exact: true}).fill("20");
  await panel.getByLabel("Porsi belanja Kendal (%)", {exact: true}).fill("50");
  await panel.getByLabel("Porsi nilai tambah (%)", {exact: true}).fill("40");
  const run = page.waitForResponse(response => response.url().endsWith("/macro/simulate") && response.request().method() === "POST");
  await panel.getByRole("button", {name: "Jalankan simulasi makro", exact: true}).click();
  const response = await run;
  expect(response.ok(), await response.text()).toBe(true);
  const data = await response.json();
  expect(data.input.context).toMatchObject({ latitude: movedLatitude, longitude: movedLongitude, template_id: "sekolah-satu-lantai", area_m2: 360 });
  expect(data.input.context.template_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(data.input.context.asset_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(data.years.find((row: {year: number}) => row.year === 2027).pdrb_delta_real_idr_billion).toBe(4);
});
