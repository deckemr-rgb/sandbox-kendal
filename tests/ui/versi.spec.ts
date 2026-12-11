import { test, expect, type Page } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";

const noOverflow = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

test("versi: selisih tapak, legenda tinggi asumsi dan penelusuran angka", async ({ page }) => {
  await page.goto("/atlas/simulasi/versi");
  await expect(page.getByRole("heading", { name: "Versi tapak dan asal angka", level: 1 })).toBeVisible();

  // Legenda memisahkan teramati, rencana, tinggi asumsi.
  const legenda = page.getByTestId("legenda-tinggi");
  for (const nama of ["Teramati", "Rencana", "Tinggi asumsi"]) await expect(legenda.getByText(nama, { exact: true })).toBeVisible();
  await expect(legenda).toContainText("asumsi tinggi");
  await expect(legenda).toContainText("tetap dihitung tanpa data tinggi");

  // Pembandingan: toleransi belum disepakati -> label usulan.
  await page.getByLabel("ID alternatif A").fill("alt-a-sintetis");
  await page.getByLabel("ID alternatif B").fill("alt-b-sintetis");
  await page.getByLabel(/Toleransi tambahan warga/).fill("10");
  await page.getByLabel(/Toleransi penghematan waktu/).fill("2");
  await expect(page.getByText("berlabel usulan")).toBeVisible();
  await page.getByRole("button", { name: "Bandingkan versi" }).click();
  const hasil = page.getByTestId("hasil-selisih");
  await expect(hasil).toContainText("Dahulukan opsi A");
  const selisih = hasil.getByRole("table", { name: /Rentang selisih manfaat/ });
  await expect(selisih.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Tambahan warga terlayani/ }) }).getByRole("cell")).toHaveText(["6", "6"]);
  await expect(selisih.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Penghematan waktu per perjalanan/ }) }).getByRole("cell")).toHaveText(["1", "1"]);
  await expect(hasil.getByText("tapak-sintetis-1")).toBeVisible();
  await expect(hasil.getByRole("table", { name: "Kelompok B (berpotensi relokasi)" })).toContainText("Rp12.400.000.000");

  // Penelusuran angka: definisi dari katalog, jejak belum tersedia dari mock -> pesan jelas.
  await page.getByTestId("penelusuran-angka").getByLabel("ID run", { exact: true }).fill("run-sintetis-1");
  await expect(page.getByLabel("Angka yang ditelusuri").locator("option")).not.toHaveCount(1);
  await page.getByLabel("Angka yang ditelusuri").selectOption("additional_people_served");
  await expect(page.getByTestId("definisi-angka")).toContainText("warga");
  await page.getByRole("button", { name: "Telusuri angka" }).click();
  await expect(page.getByText(/Jejak angka belum tersedia dari layanan untuk run ini.*Definisi angka di atas tetap berlaku/)).toBeVisible();
  await noOverflow(page);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
});

test("versi: jejak angka dari layanan ditampilkan bila tersedia (stub uji untuk rute yang belum ada di mock)", async ({ page }) => {
  await page.route("**/api/v4/kendal/runs/*/numbers/*/trace", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ metric_id: "additional_people_served", value: "432000000", status: "illustrative", formula: "nilai induk x rasio pada tiap langkah", reason_codes: [], evidence_ids: [],
      trail: [{ figure_id: "A60-4", value: "432000000", assumptions: ["ratio 0.6"], source_ids: ["sumber-uji"] }] }),
  }));
  await page.goto("/atlas/simulasi/versi");
  await page.getByTestId("penelusuran-angka").getByLabel("ID run", { exact: true }).fill("run-uji");
  await expect(page.getByLabel("Angka yang ditelusuri").locator("option")).not.toHaveCount(1);
  await page.getByLabel("Angka yang ditelusuri").selectOption("additional_people_served");
  await page.getByRole("button", { name: "Telusuri angka" }).click();
  await expect(page.getByTestId("jejak-angka")).toContainText("432000000");
  await expect(page.getByTestId("jejak-angka")).toContainText("ILUSTRATIF");
  await expect(page.getByTestId("jejak-angka")).toContainText("sumber-uji");
});

test("versi: galat 422 isian tidak sah dijelaskan", async ({ page }) => {
  await page.route("**/api/v4/kendal/site-comparisons", route =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-error": "error-422-invalid_input" } }));
  await page.goto("/atlas/simulasi/versi");
  await page.getByLabel("ID alternatif A").fill("x");
  await page.getByLabel("ID alternatif B").fill("y");
  await page.getByLabel(/Toleransi tambahan warga/).fill("1");
  await page.getByLabel(/Toleransi penghematan waktu/).fill("1");
  await page.getByRole("button", { name: "Bandingkan versi" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Isian belum sah" })).toBeVisible();
});
