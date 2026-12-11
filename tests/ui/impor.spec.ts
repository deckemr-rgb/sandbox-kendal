import { test, expect } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";
import confirmFixture from "../../contracts/fixtures/kendal-v4/api/proposals-confirm.json";

// Berkas uji sintetis kecil, dibangkitkan di tes (bukan proposal nyata).
const sintetis = Buffer.from("%PDF-1.4\n% DOKUMEN SINTETIS UNTUK TES - BUKAN PROPOSAL NYATA\n%%EOF\n");

test("impor: nilai ragu tidak terisi, kutipan dan halaman tampil, konfirmasi manusia", async ({ page }) => {
  await page.goto("/atlas/simulasi/impor");
  await expect(page.getByRole("heading", { name: "Impor proposal", level: 1 })).toBeVisible();
  let imported: unknown = null, confirmedBody: unknown = null;
  await page.route("**/api/v4/kendal/proposals/import", async route => { imported = route.request().postDataJSON(); await route.continue(); });
  // Mock API belum melayani alamat /proposals/{id}/confirm; layanan nyata melayaninya (diuji di lembar-api-nyata.spec.ts).
  let confirmUrl = "";
  await page.route("**/api/v4/kendal/proposals/*/confirm", async route => {
    confirmedBody = route.request().postDataJSON(); confirmUrl = route.request().url();
    await route.fulfill({ status: confirmFixture.http_status, contentType: "application/json", body: JSON.stringify(confirmFixture.response) });
  });
  await expect(page.getByRole("button", { name: "Baca proposal" })).toBeDisabled();
  await page.getByLabel(/Berkas proposal/).setInputFiles({ name: "proposal-uji.pdf", mimeType: "application/pdf", buffer: sintetis });
  await page.getByRole("button", { name: "Baca proposal" }).click();
  const tabel = page.getByRole("table", { name: /Nilai hasil pembacaan proposal/ });
  await expect(tabel).toBeVisible();
  expect(imported).toMatchObject({ filename: "proposal-uji.pdf", content_type: "application/pdf", use_language_model: false, size_bytes: sintetis.length, content_base64: sintetis.toString("base64") });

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

  await belanja.getByRole("checkbox").check();
  await expect(page.getByRole("button", { name: "Konfirmasi 1 nilai" })).toBeEnabled();
  await expect(page.getByTestId("menunggu")).toContainText("Menunggu konfirmasi: Kapasitas.");
  await page.getByRole("button", { name: "Konfirmasi 1 nilai" }).click();
  await expect(page.getByTestId("hasil-konfirmasi")).toContainText("draf-proposal-sintetis-1");
  expect(confirmUrl).toMatch(/\/proposals\/impor-sintetis-1\/confirm$/);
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

test("impor: berkas lebih dari 5 MiB ditolak di klien dengan pesan jelas dan tidak dikirim", async ({ page }) => {
  await page.goto("/atlas/simulasi/impor");
  let sent = 0;
  await page.route("**/api/v4/kendal/proposals/import", async route => { sent++; await route.continue(); });
  await page.getByLabel(/Berkas proposal/).setInputFiles({ name: "besar.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 65) });
  await page.getByRole("button", { name: "Baca proposal" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Batasnya 5 MiB" })).toBeVisible();
  expect(sent).toBe(0);
});

test("impor: CSV diterima dan dikirim sebagai formulir (application/json)", async ({ page }) => {
  await page.goto("/atlas/simulasi/impor");
  let body: { content_type?: string; content_base64?: string } = {};
  await page.route("**/api/v4/kendal/proposals/import", async route => { body = route.request().postDataJSON(); await route.continue(); });
  const csv = Buffer.from("field,value\nbelanja_konstruksi,12000000000\n");
  await page.getByLabel(/Berkas proposal/).setInputFiles({ name: "formulir-uji.csv", mimeType: "text/csv", buffer: csv });
  await page.getByRole("button", { name: "Baca proposal" }).click();
  await expect(page.getByRole("table", { name: /Nilai hasil pembacaan proposal/ })).toBeVisible();
  expect(body.content_type).toBe("application/json");
  expect(body.content_base64).toBe(csv.toString("base64"));
});
