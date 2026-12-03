import { test, expect } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";
import fixtures from "../../contracts/fixtures/api.json";

test("membandingkan dua opsi, menelusuri bukti dan mengunduh hasil kanonis", async ({ page, request }, info) => {
  await page.goto("/riwayat/pelabuhan");
  await expect(page.getByRole("heading", { name: "Bandingkan skenario" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Langsung ke isi" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  await expect(page.getByText("Dalam antrean", { exact: true })).toBeVisible();
  await expect(page.getByText("Sedang dihitung", { exact: true })).toBeVisible({ timeout: 12000 });
  await expect(page.getByText("Hasil parsial", { exact: true })).toBeVisible({ timeout: 12000 });
  await expect(page.getByRole("heading", { name: "Lima dimensi keputusan" })).toBeVisible();
  await expect(page.locator(".decision-card")).toHaveCount(5);
  await expect(page.getByRole("table", { name: "Jadwal operasi tiap opsi" }).getByRole("row", { name: /Tahap 3.*2042.*Jadwal aktual model/ })).toBeVisible();
  await expect(page.getByText("Tahun konstruksi aktual belum tersedia.")).toBeVisible();
  await expect(page.getByText(/Horizon terpotong/).first()).toBeVisible();
  const chart = page.getByRole("img", { name: /Arus peti kemas.*2026/ });
  const table = page.getByRole("table", { name: "Padanan grafik tahunan" });
  await expect(chart).toBeVisible();
  await expect(table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "2026", exact: true }) }).getByRole("button", { name: "0,00", exact: true })).toHaveCount(2);
  await expect(chart.locator("[data-year='2026'][data-value='0']")).toHaveCount(2);
  await expect(table.getByRole("row", { name: /2028.*—/ })).toBeVisible();
  await expect(chart.locator("[data-year='2028']")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth === innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
  await page.screenshot({ path: info.outputPath("bandingkan.png"), fullPage: true, animations: "disabled" });

  const metric = page.getByRole("button", { name: "NPV finansial", exact: true }).first();
  await metric.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Rumus katalog")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Tutup jejak metrik" })).toBeFocused();
  await expect(dialog.getByText("SYN-KENDAL-V1", { exact: true }).first()).toBeVisible();
  await expect(dialog.getByText("SYN-discount_rate", { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(metric).toBeFocused();

  await page.getByRole("button", { name: "Dampak", exact: true }).click();
  await page.getByLabel("Wilayah seri").selectOption("33");
  await page.getByLabel("Fase seri").selectOption("PH2");
  await page.getByLabel("Tahun sorotan").selectOption("2033");
  await expect(page.getByRole("table", { name: "Padanan grafik tahunan" }).getByRole("row", { name: /2033.*80,00/ })).toBeVisible();
  const exposure = page.getByRole("table", { name: "Paparan menurut wilayah" });
  await expect(exposure.getByText(/Data pembanding habitat belum tersedia/)).toHaveCount(2);
  await expect(page.getByText(/Layer peta belum tersedia/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("dampak.png"), fullPage: true, animations: "disabled" });

  await page.getByRole("button", { name: "Bukti", exact: true }).click();
  await expect(page.getByText("Fixture sintetis Kendal v1")).toBeVisible();
  await page.getByRole("button", { name: "Unduh", exact: true }).click();
  await expect(page.getByText("20261203", { exact: true })).toBeVisible();
  for (const format of ["JSON", "CSV", "HTML"]) {
    const href = await page.getByRole("link", { name: new RegExp(format) }).getAttribute("href");
    expect(href).toMatch(/^\/api\/v1\/runs\//);
    const response = await request.get(href!);
    expect(response.ok()).toBe(true);
    if (format === "JSON") {
      const result = await response.json();
      expect(result.comparisons[0].series.find((point: { year: number; metric_id: string; geography_id: string }) =>
        point.metric_id === "throughput" && point.geography_id === "33.24" && point.year === 2026).value).toBe("0");
    } else {
      const content = await response.text();
      expect(content).toContain("synth-kendal-v1");
      if (format === "CSV") expect(content).toContain('"program-12@1","fnpv","33.24","","2026–2061","4132231404.9586777"');
      else expect(content).toContain("4.132.231.405");
    }
  }
});

test("simpan klon dan tampilkan diff dengan fokus pada kesalahan API", async ({ page }, info) => {
  const cloneId = "uji-klon-sb23-" + info.project.name;
  await page.goto("/riwayat/pelabuhan");
  await page.getByRole("button", { name: "Usulan", exact: true }).click();
  await page.getByLabel("Versi tersimpan").selectOption("program-12@1");
  await page.getByRole("button", { name: "Klon versi" }).click();
  await page.getByLabel("Nama usulan").fill("Uji klon SB-23");
  await page.getByLabel("ID skenario").fill(cloneId);
  await page.getByRole("button", { name: "Lanjut", exact: true }).click();
  await page.getByLabel("Operasi Tahap 2").fill("2028");
  await page.getByRole("button", { name: "Lanjut", exact: true }).click();
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByLabel("Operasi Tahap 2")).toBeFocused();
  await expect(page.getByLabel("Operasi Tahap 2")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Operasi Tahap 2").fill("2033");
  await page.getByRole("button", { name: "Lanjut", exact: true }).click();
  await page.getByLabel("Tingkat diskonto finansial", { exact: true }).fill("0.12");
  await page.route("**/api/v1/scenarios", async route => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ status: 422, json: { code: "invalid_scenario", message: "Periksa isian dari layanan.", fields: { "assumptions.0.value": "Uji validasi layanan." } } });
  }, { times: 1 });
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByLabel("Tingkat diskonto finansial", { exact: true })).toBeFocused();
  await expect(page.getByText("Uji validasi layanan.", { exact: true })).toBeVisible();
  await page.getByLabel("Tingkat diskonto finansial", { exact: true }).fill("0.13");
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByText(new RegExp("Tersimpan sebagai " + cloneId + "@"))).toBeVisible();
  await expect(page.getByRole("table", { name: "Perubahan dari versi asal" }).getByRole("row", { name: /Tingkat diskonto finansial 0,1 0,13/ })).toBeVisible();
  const versions = page.getByLabel("Versi tersimpan");
  await versions.selectOption("program-12@1");
  await expect(page.getByText("0,1 fraksi", { exact: true })).toBeVisible();

  await versions.selectOption(cloneId + "@1");
  await page.getByRole("button", { name: "Versi baru", exact: true }).click();
  await page.getByLabel("Nama usulan").fill("Klon revisi");
  await page.getByRole("button", { name: "3. Asumsi & dana" }).click();
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(versions).toHaveValue(cloneId + "@2");
  await expect(page.getByRole("table", { name: "Perubahan dari versi asal" })).toBeVisible();
  await versions.selectOption(cloneId + "@1");
  await expect(page.getByRole("heading", { name: "Uji klon SB-23", exact: true })).toBeVisible();
});

test("memulihkan job gagal dengan input yang dipatok", async ({ page }) => {
  await page.goto("/riwayat/pelabuhan");
  await page.getByLabel(/Tekanan gabungan/).check();
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  await expect(page.getByText("Komputasi gagal", { exact: true })).toBeVisible({ timeout: 12000 });
  await expect(page.getByText("Worker uji terputus.")).toBeVisible();
  const submitted = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/api/v1/runs"));
  await page.getByRole("button", { name: "Coba ulang input yang sama" }).click();
  expect((await submitted).postDataJSON()).toMatchObject({
    retry_of: expect.any(String),
    baseline_ref: "tanpa-proyek@1",
    scenario_version_ids: expect.arrayContaining(["program-12@1", "program-14@1", "tekanan-gabungan@1"]),
  });
  await expect(page.getByText("Hasil parsial", { exact: true })).toBeVisible({ timeout: 12000 });
});

test("paket beku lama tetap terbaca setelah koneksi status pulih", async ({ page }) => {
  await page.route("**/api/v1/runs/*", async route => {
    await route.fulfill({ status: 503, json: { code: "mock_error", message: "Sambungan mock terputus.", fields: {} } });
  }, { times: 1 });
  await page.route("**/api/v1/runs/*/comparison", async route => {
    const run_id = new URL(route.request().url()).pathname.split("/").at(-2);
    await route.fulfill({ json: { ...fixtures.comparison_response, run_id } });
  });
  await page.goto("/riwayat/pelabuhan");
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Sambungan mock terputus." })).toBeVisible();
  await page.getByRole("button", { name: "Periksa status lagi" }).click();
  await expect(page.getByText(/Paket hasil belum memuat seri tahunan/)).toBeVisible();
  await expect(page.getByText(/Ringkasan sejak operasi belum disediakan layanan/)).toBeVisible();
  await expect(page.getByRole("table", { name: "Jadwal operasi tiap opsi" }).getByText("Usulan · jadwal aktual belum tersedia").first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Lima dimensi keputusan" })).toBeVisible();
});

test("mendukung satu opsi terhadap versi pembanding", async ({ page }) => {
  await page.goto("/riwayat/pelabuhan");
  const selected = page.locator('input[type="checkbox"]:checked');
  await expect(selected).toHaveCount(2);
  await selected.last().uncheck();
  await expect(selected).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Jalankan perbandingan" })).toBeEnabled();
});
