import { expect, test } from "../../web/node_modules/@playwright/test";

test("ringkasan eksekutif menampilkan observasi dan rujukan sejak halaman dibuka", async ({ page }, info) => {
  await page.goto("/atlas/kalkulator-makro");
  const summary = page.getByRole("region", { name: "Ringkasan eksekutif", exact: true });
  await expect(summary.getByText("7,99%", { exact: true })).toBeVisible();
  await expect(summary.getByText("64,59", { exact: true })).toBeVisible();
  await expect(summary.getByText("4,60%", { exact: true })).toBeVisible();
  await expect(summary.getByText(/Agustus 2025/)).toBeVisible();
  await expect(summary.getByRole("link", { name: "Berita Resmi Statistik PDRB Kendal" })).toHaveAttribute("href", /kendalkab\.bps\.go\.id/);

  const history = summary.getByRole("figure", { name: "Tren PDRB riil Kabupaten Kendal" });
  await expect(history.getByText("2021", { exact: true })).toBeVisible();
  await expect(history.getByText("40,19", { exact: true })).toBeVisible();
  await expect(summary.getByText("Industri pengolahan", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth + 1));
  await page.screenshot({ path: info.outputPath("ringkasan-kalkulator.png"), animations: "disabled" });
});

test("kalkulator mengisi input dengan rujukan dan mempertahankan kontrol skenario", async ({ page }) => {
  await page.goto("/atlas/kalkulator-makro");
  const pdrb = page.getByRole("region", { name: "PDRB, pertumbuhan, dan struktur sektor", exact: true });
  const population = pdrb.getByLabel("Penduduk pada tahun yang sama (jiwa)", { exact: true });
  await expect(population).toHaveValue("1076480");
  await expect(pdrb.getByText("60", { exact: true })).toBeVisible();
  await page.getByLabel("Tahun observasi").selectOption("2024");
  await expect(population).toHaveValue("1064810");
  await population.fill("1000000");
  await expect(pdrb.getByText("58,86", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Perubahan deflator per tahun (%)")).toHaveValue("1.62");
  await expect(page.getByLabel("Perubahan penduduk bekerja (orang)")).toHaveValue("0");
  await expect(page.getByLabel("Nilai nominal (Rp miliar)")).toHaveValue("19492.05");
  await expect(page.getByLabel("Kurs (Rp per USD)")).toHaveValue("18392");
  await expect(page.getByRole("combobox", { name: "Indikator Atlas", exact: true })).toHaveValue("realisasi-investasi");
  await expect(page.getByRole("combobox", { name: "Periode acuan Atlas", exact: true })).toHaveValue("2025-01_09");
  await expect(page.getByRole("combobox", { name: "Pembanding Atlas", exact: true })).toHaveValue("2026-01_09");

  const port = page.getByRole("region", { name: "Acuan kajian Pelabuhan Kendal" });
  await expect(port.getByText("750.000", { exact: true })).toBeVisible();
  await expect(port.getByText("F1", { exact: true })).toBeVisible();
});

test("kegagalan seri Atlas dapat dipulihkan tanpa mengosongkan ringkasan", async ({ page }) => {
  const atlasSeries = "**/api/v3/kendal/macro/atlas-series";
  await page.route(atlasSeries, route => route.fulfill({ status: 503 }));
  await page.goto("/atlas/kalkulator-makro");
  const summary = page.getByRole("region", { name: "Ringkasan eksekutif", exact: true });
  await expect(summary.getByText("7,99%", { exact: true })).toBeVisible();
  const retry = page.getByRole("button", { name: "Muat ulang seri" });
  await expect(retry).toBeVisible();
  await page.unroute(atlasSeries);
  await retry.click();
  await expect(page.getByRole("combobox", { name: "Indikator Atlas", exact: true })).toHaveValue("realisasi-investasi");
  await expect(summary.getByText("7,99%", { exact: true })).toBeVisible();
});

test("tab baru menampilkan hasil model PH1 tanpa mengarsipkannya, lalu mengutamakan hasil pengguna", async ({ page }) => {
  const savedRequests: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().endsWith("/api/v3/kendal/macro/simulate")) savedRequests.push(request.url());
  });
  const preview = page.waitForResponse(response => response.url().endsWith("/api/v3/kendal/macro/preview") && response.ok());
  await page.goto("/atlas/kalkulator-makro#simulasi-terakhir");
  const model = await (await preview).json();
  const example = page.getByRole("region", { name: "Contoh bawaan · proyeksi PH1" });
  await expect(example.getByText("Pelabuhan Kendal · skenario presentasi PH1")).toBeVisible();
  const year = example.getByRole("combobox", { name: "Tahun dampak wilayah" });
  const chosenYear = Number(await year.inputValue());
  const result = model.spatial.years.find((item: {year: number}) => item.year === chosenYear);
  const display = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
  await expect(example.locator(".live-macro-kpis dd").first()).toHaveText(display.format(result.county.pdrb_delta));
  expect(savedRequests).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem("kendal:live-macro-impact:v1"))).toBeNull();

  await page.evaluate(previous => sessionStorage.setItem("kendal:live-macro-impact:v1", JSON.stringify({
    ...previous, input: { ...previous.input, scenario_name: "Hasil pengujian pengguna" },
  })), model);
  await page.reload();
  const last = page.getByRole("region", { name: "Pratinjau simulasi terakhir" });
  await expect(last.getByText("Hasil pengujian pengguna", { exact: true })).toBeVisible();
  await expect(example).toHaveCount(0);
});
