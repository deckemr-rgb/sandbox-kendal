import { test, expect } from "../../web/node_modules/@playwright/test";

test("validasi: porsi aliran di luar 0-100 ditolak dengan pesan inline dan angka lama tetap", async ({ page }) => {
  await page.goto("/atlas/simulasi/aliran?run=run-sintetis-1");
  const porsi = page.getByLabel("Porsi pemasok-lokal (persen)");
  await expect(porsi).toHaveValue("40");
  await porsi.fill("150");
  await expect(page.getByRole("alert").filter({ hasText: "Porsi harus antara 0 dan 100 persen." })).toBeVisible();
  await expect(porsi).toHaveAttribute("aria-invalid", "true");
  // Angka hilir tidak berubah oleh porsi tak sah.
  await expect(page.locator("[data-channel=procurement]").getByRole("row", { name: /usaha-lokal.*Rp432\.000\.000/ })).toBeVisible();
  await porsi.fill("abc");
  await expect(page.getByRole("alert").filter({ hasText: "Porsi harus berupa angka" })).toBeVisible();
  await porsi.fill("50");
  await expect(page.getByRole("alert").filter({ hasText: "Porsi harus" })).toHaveCount(0);
});

test("validasi: /versi menampilkan pesan Indonesia dan memakai kalimat netral", async ({ page }) => {
  await page.goto("/atlas/simulasi/versi");
  await expect(page.getByText("B dengan potensi relokasi", { exact: false }).first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("menggusur");
  const cmp = page.getByTestId("pembandingan-tapak");
  await cmp.getByRole("button", { name: "Bandingkan versi" }).click();
  await expect(cmp.getByRole("alert")).toContainText("Isi ID alternatif A dan B. ID alternatif adalah kode pilihan");
  await cmp.getByLabel("ID alternatif A").fill("a");
  await cmp.getByLabel("ID alternatif B").fill("b");
  await cmp.getByRole("button", { name: "Bandingkan versi" }).click();
  await expect(cmp.getByRole("alert")).toContainText("Isi kedua toleransi dengan angka nol atau lebih");
  const diff = page.getByTestId("selisih-versi");
  await diff.getByRole("button", { name: "Lihat selisih versi" }).click();
  await expect(diff.getByRole("alert")).toContainText("Isi ID run serta ID versi sebelum dan sesudah");
  const trace = page.getByTestId("penelusuran-angka");
  await trace.getByRole("button", { name: "Telusuri angka" }).click();
  await expect(trace.getByRole("alert").or(trace.getByRole("status")).first()).toContainText("Isi ID run dan pilih angka");
});

test("jalan buntu: impor tanpa angka terbaca dan tautan langkah berikutnya", async ({ page }) => {
  await page.route("**/api/v4/kendal/proposals/import", route => route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ import_id: "impor-kosong", fields: [], unconfirmed: [] }) }));
  await page.goto("/atlas/simulasi/impor");
  await page.getByLabel(/Berkas proposal/).setInputFiles({ name: "kosong.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await page.getByRole("button", { name: "Baca proposal" }).click();
  await expect(page.getByText("Tidak ada angka yang terbaca dari berkas ini.")).toBeVisible();
  await expect(page.getByRole("table", { name: /Nilai hasil pembacaan proposal/ })).toHaveCount(0);
});

test("jalan buntu: daftar lembar menjelaskan bahwa daftar berdasar peramban", async ({ page }) => {
  await page.goto("/atlas/simulasi/lembar");
  await expect(page.getByText("hanya memuat lembar yang Anda susun atau buka di peramban ini")).toBeVisible();
  await expect(page.getByRole("link", { name: "halaman Simulasi" })).toBeVisible();
});
