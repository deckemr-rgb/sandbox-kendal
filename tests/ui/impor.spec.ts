import { test, expect } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";

test("impor: nilai ragu tidak terisi, kutipan dan halaman tampil, konfirmasi manusia", async ({ page }, info) => {
  await page.goto("/atlas/simulasi/impor");
  await expect(page.getByRole("heading", { name: "Impor proposal", level: 1 })).toBeVisible();
  let imported: unknown = null, confirmedBody: unknown = null;
  await page.route("**/api/v4/kendal/proposals/import", async route => { imported = route.request().postDataJSON(); await route.continue(); });
  await page.route("**/api/v4/kendal/proposals/confirm", async route => { confirmedBody = route.request().postDataJSON(); await route.continue(); });
  await expect(page.getByRole("button", { name: "Baca proposal" })).toBeDisabled();
  await page.getByLabel(/Berkas proposal/).setInputFiles({ name: "proposal-uji.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 uji") });
  await page.getByRole("button", { name: "Baca proposal" }).click();
  const tabel = page.getByRole("table", { name: /Nilai hasil pembacaan proposal/ });
  await expect(tabel).toBeVisible();
  expect(imported).toMatchObject({ filename: "proposal-uji.pdf", content_type: "application/pdf", use_language_model: false });

  const belanja = tabel.locator("[data-field=belanja_konstruksi]");
  await expect(belanja).toContainText("Rp12,0 miliar (sintetis)");
  await expect(belanja).toContainText("Halaman 14");
  await expect(belanja.getByLabel(/Nilai Belanja konstruksi/)).toHaveValue("12000000000");

  // Bidang ragu: kosong, tidak terisi otomatis, tidak bisa dikonfirmasi sebelum diisi manusia.
  const kapasitas = tabel.locator("[data-field=kapasitas]");
  await expect(kapasitas).toHaveAttribute("data-ragu", "ya");
  await expect(kapasitas.getByLabel(/Nilai Kapasitas/)).toHaveValue("");
  await expect(kapasitas).toContainText("Belum ada data");
  await expect(kapasitas).toContainText("tidak diisi otomatis");
  await expect(kapasitas.getByRole("checkbox")).toBeDisabled();
  await expect(page.getByTestId("menunggu")).toContainText("Belanja konstruksi, Kapasitas");
  await expect(page.getByRole("button", { name: "Konfirmasi 0 nilai" })).toBeDisabled();

  await page.screenshot({ path: info.outputPath("impor-hasil.png"), fullPage: true, animations: "disabled" });
  await belanja.getByRole("checkbox").check();
  await expect(page.getByRole("button", { name: "Konfirmasi 1 nilai" })).toBeEnabled();
  await expect(page.getByTestId("menunggu")).toContainText("Menunggu konfirmasi: Kapasitas.");
  await page.screenshot({ path: info.outputPath("impor-antes.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Konfirmasi 1 nilai" }).click();
  await expect(page.getByTestId("hasil-konfirmasi")).toContainText("draf-proposal-sintetis-1");
  expect(confirmedBody).toEqual({ import_id: "impor-sintetis-1", confirmed: [{ field: "belanja_konstruksi", value: "12000000000", unit: "IDR" }] });

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
});

test("impor: jenis berkas tidak didukung ditolak dengan pesan jelas", async ({ page }) => {
  await page.goto("/atlas/simulasi/impor");
  await page.getByLabel(/Berkas proposal/).setInputFiles({ name: "catatan.txt", mimeType: "text/plain", buffer: Buffer.from("uji") });
  await page.getByRole("button", { name: "Baca proposal" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Jenis berkas belum didukung" })).toBeVisible();
});
