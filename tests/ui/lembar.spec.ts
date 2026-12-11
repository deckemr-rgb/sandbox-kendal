import { test, expect, type Page } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";

// Mock API (tests/ui/mock-api.mjs) melayani fixture v4 yang dibekukan; galat dipilih lewat header X-Mock-Error.
async function susun(page: Page) {
  await page.goto("/atlas/simulasi/lembar");
  await expect(page.getByRole("heading", { name: "Lembar pertimbangan", level: 1 })).toBeVisible();
  await page.getByLabel("ID run hasil simulasi").fill("run-sintetis-1");
  await page.getByLabel("Keputusan yang diminta").fill("Apakah usulan dilanjutkan ke studi kelayakan?");
  await page.getByLabel("Penanggung jawab").fill("Bappeda (sintetis)");
  await page.getByLabel("Tenggat").fill("2027-01-31");
  await page.getByRole("button", { name: "Susun lembar" }).click();
  await expect(page).toHaveURL(/\/atlas\/simulasi\/lembar\/lembar-sintetis-1$/);
  await expect(page.getByTestId("status-lembar")).toBeVisible();
}
const noOverflow = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

test("lembar: status, dasar status, penghambat, opsi, agregat dan label ilustratif", async ({ page }) => {
  await susun(page);
  await expect(page.getByTestId("status-lembar")).toContainText("Perlu verifikasi lapangan");
  await expect(page.getByTestId("status-lembar")).toContainText("bukan keputusan resmi");
  await expect(page.getByTestId("banner-ilustratif")).toContainText("ILUSTRATIF");
  await expect(page.getByTestId("banner-ilustratif")).toContainText("bukti sintetis");
  await expect(page.getByTestId("dasar-status")).toContainText("Ada bukti penentu yang belum terverifikasi");
  await expect(page.getByTestId("dasar-status")).toContainText("kapasitas efektif belum terverifikasi");
  await expect(page.getByRole("heading", { name: "Yang masih menghambat" })).toBeVisible();
  await expect(page.getByText("Kapasitas efektif belum terverifikasi", { exact: true })).toBeVisible();
  await expect(page.getByText("verifikasi kapasitas efektif", { exact: true })).toBeVisible();
  const opsi = page.getByRole("table", { name: /Opsi yang dipertimbangkan/ });
  await expect(opsi.getByRole("row", { name: /Bangunan baru.*Berpotensi ada relokasi.*Rp12\.400\.000\.000.*18/ })).toBeVisible();
  await expect(opsi.getByRole("row", { name: /Pakai aset yang tersedia.*Tanpa relokasi/ })).toBeVisible();
  await expect(page.getByText("Belum ada data — belum ada rencana realisasi")).toBeVisible();
  await expect(page.getByText("Belum ada keberatan tercatat.")).toBeVisible();
  await expect(page.getByText("Bappeda (sintetis) · tenggat 2027-01-31")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rekomendasi dan keputusan forum" })).toBeVisible();
  await expect(page.getByText("Belum ada data — keputusan forum belum dicatat")).toBeVisible();
  await expect(page.getByTestId("penafian").last()).toContainText("bukan persetujuan resmi dan bukan pengganti kajian resmi");
  await noOverflow(page);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
});

// Bukti tambahan (bukan pengganti pemeriksaan halaman penuh di atas): isi lembar sendiri, tanpa kerangka Atlas.
test("lembar: isi utama lembar tidak melaporkan pelanggaran aksesibilitas", async ({ page }) => {
  await susun(page);
  const audit = await new AxeBuilder({ page }).include("#isi-utama").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
});

test("lembar: kirim tinjauan dengan expected_revision dan catat riwayat", async ({ page }) => {
  await susun(page);
  let body: unknown = null;
  await page.route("**/api/v4/kendal/decision-sheets/*/reviews", async route => { body = route.request().postDataJSON(); await route.continue(); });
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  await expect(page.getByText("Tuliskan alasan tinjauan")).toBeVisible();
  await page.getByLabel("Alasan").fill("Kapasitas masih perlu diperiksa di lapangan.");
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  await expect(page.getByText("Tinjauan tercatat pada revisi 1.")).toBeVisible();
  expect(body).toMatchObject({ role: "penelaah", decision: "tetap", expected_revision: 1 });
  const riwayat = page.getByRole("table", { name: "Riwayat tinjauan" });
  await expect(riwayat.getByRole("row", { name: /Penelaah.*tetap/ })).toBeVisible();
  await expect(page.getByText("Ini catatan penelaah, belum tentu keputusan forum.")).toBeVisible();
});

test("lembar: konflik revisi 409 ditampilkan jelas dan lembar dimuat ulang", async ({ page }) => {
  await susun(page);
  let reloads = 0;
  page.on("request", r => { if (r.method() === "GET" && /decision-sheets\/lembar-sintetis-1$/.test(r.url())) reloads++; });
  await page.route("**/api/v4/kendal/decision-sheets/*/reviews", route =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-error": "error-409-revision_conflict" } }));
  await page.getByLabel("Alasan").fill("Alasan uji konflik.");
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "sudah diubah" });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("memuat ulang versi terbaru");
  await expect.poll(() => reloads).toBeGreaterThan(0);
  await expect(page.getByRole("table", { name: "Riwayat tinjauan" })).toHaveCount(0);
});

test("aliran: dua jalur, penerima, sensitivitas porsi, galat 422 lintas tahap", async ({ page }) => {
  await susun(page);
  const panel = page.getByTestId("panel-aliran");
  await expect(panel.getByText("Tahap tidak boleh dijumlahkan.")).toBeVisible();
  const pengadaan = panel.locator("[data-channel=procurement]");
  await expect(pengadaan.getByRole("row")).toHaveCount(5);
  await expect(pengadaan.getByRole("row", { name: /pemasok-lokal.*Rp7\.200\.000\.000.*Rp2\.880\.000\.000/ })).toBeVisible();
  await expect(pengadaan.getByRole("row", { name: /usaha-lokal.*Rp432\.000\.000/ })).toBeVisible();
  await expect(panel.locator("[data-channel=user_saving]")).toContainText("Belum ada data");
  await expect(panel.locator("[data-channel=user_saving]")).toContainText("bukan nol");
  // Sensitivitas: porsi pemasok 40% -> 0% menghentikan aliran hilir (nol, bukan kosong).
  await panel.getByLabel("Porsi pemasok-lokal (persen)").fill("0");
  await expect(pengadaan.getByRole("row", { name: /pemasok-lokal.*Rp0.*Nol karena porsi 0%/ })).toBeVisible();
  await expect(pengadaan.getByRole("row", { name: /usaha-lokal.*Rp0.*Nol karena langkah sebelumnya bernilai nol/ })).toBeVisible();
  await expect(panel.getByText("disimulasikan di layar")).toBeVisible();
  await panel.getByRole("button", { name: "Kembalikan porsi semula" }).click();
  await expect(pengadaan.getByRole("row", { name: /usaha-lokal.*Rp432\.000\.000/ })).toBeVisible();
  // Penerima
  await panel.getByLabel("Penerima").selectOption("usaha-lokal");
  await expect(pengadaan.getByRole("row")).toHaveCount(2);
  // Galat 422 dari layanan
  await page.route("**/runs/*/flows?aggregate=*", route =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-error": "error-422-cross_stage_sum_forbidden" } }));
  await panel.getByRole("button", { name: "Jumlahkan semua tahap" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "tidak boleh dijumlahkan" })).toBeVisible();
  await noOverflow(page);
});

test("lembar: ekspor JSON dan CSV terunduh, banner ilustratif ekspor tampil", async ({ page }) => {
  await susun(page);
  const [json] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Unduh JSON" }).click()]);
  expect(json.suggestedFilename()).toBe("lembar-lembar-sintetis-1-r1.json");
  await expect(page.getByTestId("banner-ekspor")).toContainText("ILUSTRATIF");
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Unduh CSV" }).click()]);
  expect(csv.suggestedFilename()).toBe("lembar-lembar-sintetis-1-r1.csv");
  const [html] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Unduh HTML" }).click()]);
  expect(html.suggestedFilename()).toBe("lembar-lembar-sintetis-1-r1.html");
});

test("lembar: peran tidak berwenang (403) dijelaskan", async ({ page }) => {
  await susun(page);
  await page.route("**/api/v4/kendal/decision-sheets/*/reviews", route =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-error": "error-403-forbidden_role" } }));
  await page.getByRole("form", { name: "Kirim tinjauan" }).getByLabel("Peran").selectOption("warga");
  await page.getByLabel("Alasan").fill("Uji peran.");
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "tidak berwenang" })).toBeVisible();
});
