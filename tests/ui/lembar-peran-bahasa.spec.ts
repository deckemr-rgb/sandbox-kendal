import { test, expect, type Page } from "../../web/node_modules/@playwright/test";
import fixture from "../../contracts/fixtures/kendal-v4/api/decision-sheets-post.json";

async function susun(page: Page) {
  await page.goto("/atlas/simulasi/lembar");
  await page.getByLabel("ID run hasil simulasi").fill("run-sintetis-1");
  await page.getByLabel("Keputusan yang diminta").fill("Apakah usulan dilanjutkan ke studi kelayakan?");
  await page.getByRole("button", { name: "Susun lembar" }).click();
}

test("peran: pemilih peran dipakai pada penyusunan lembar (tanpa mengatur header lewat route)", async ({ page }) => {
  const roles: string[] = [];
  page.on("request", r => { if (r.method() === "POST" && r.url().endsWith("/api/v4/kendal/decision-sheets")) roles.push(r.headers()["x-sandbox-role"] ?? "(tanpa)"); });
  await page.goto("/atlas/simulasi/lembar");
  await expect(page.getByLabel("Peran sesi Anda")).toHaveValue("perencana");
  await susun(page);
  await expect(page).toHaveURL(/\/lembar\/lembar-sintetis-1$/);
  expect(roles).toEqual(["perencana"]);
  // Ganti peran lalu susun lagi: peran baru ikut terkirim.
  await page.goto("/atlas/simulasi/lembar");
  await page.getByLabel("Peran sesi Anda").selectOption("analis");
  await susun(page);
  await expect(page).toHaveURL(/\/lembar\/lembar-sintetis-1$/);
  expect(roles).toEqual(["perencana", "analis"]);
});

test("peran: 403 menyebut peran yang boleh menyusun lembar", async ({ page }) => {
  await page.route("**/api/v4/kendal/decision-sheets", route =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-error": "error-403-forbidden_role" } }));
  await page.goto("/atlas/simulasi/lembar");
  await page.getByLabel("Peran sesi Anda").selectOption("warga");
  await susun(page);
  const alert = page.getByRole("alert").filter({ hasText: "tidak berwenang" });
  await expect(alert).toContainText("Peran yang boleh: Perencana, Analis, Penelaah, Wali data, Fasilitator");
  await expect(alert).not.toContainText("forbidden_role");
});

test("galat: data pribadi pada alasan tinjauan dijelaskan dengan bahasa awam", async ({ page }) => {
  await susun(page);
  await expect(page.getByTestId("status-lembar")).toBeVisible();
  await page.route("**/api/v4/kendal/decision-sheets/*/reviews", route => route.fulfill({
    status: 422, contentType: "application/json",
    body: JSON.stringify({ code: "invalid_input", message: "Isian tidak sah.", fields: { reason: "memuat data pribadi (telepon)" }, run_id: null }),
  }));
  await page.getByLabel("Alasan").fill("Hubungi 081234567890");
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "data pribadi" });
  await expect(alert).toContainText("Teks memuat data pribadi (telepon, email, atau NIK). Hapus bagian itu lalu kirim lagi.");
  await expect(alert).not.toContainText("invalid_input");
});

test("galat: tahap berbeda tidak boleh dijumlahkan, pesan bisa ditindaklanjuti", async ({ page }) => {
  await susun(page);
  await page.route("**/runs/*/flows?aggregate=*", route =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-error": "error-422-cross_stage_sum_forbidden" } }));
  await page.getByRole("button", { name: "Jumlahkan semua tahap" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Tahap berbeda tidak boleh dijumlahkan: pilih satu tahap" })).toBeVisible();
});

// Teks dasar status di bawah ini adalah keluaran layanan nyata (dicuplik apa adanya), bukan karangan UI.
const nyata = {
  ...fixture.response,
  status_basis: [
    ["capacity (kapasitas efektif)", "status=tidak_ada, kelas=None", "menghambat keputusan lokasi dan pendanaan"],
    ["opex (biaya operasi)", "status=tidak_ada, kelas=None", "menghambat keputusan pendanaan"],
    ["budget (pagu)", "status=terverifikasi, kelas=synthetic", "menghambat keputusan pendanaan"],
    ["vulnerable_route (rute kelompok rentan)", "status=belum_terverifikasi, kelas=observation", "menghambat penilaian dampak bagi kelompok rentan"],
  ].map(([k, s, a]) => ({ rule: "baris_1_bukti_penentu_belum_terverifikasi", metric_id: null, detail: `${k}: ${s}; ${a}` })),
  blockers: ["capacity", "opex", "budget", "vulnerable_route"],
  illustrative_reasons: ["budget: bukti berkelas 'synthetic' bukan observasi"],
  reversal_evidence: ["opex (biaya operasi) terverifikasi dari observasi", "budget (pagu) terverifikasi dari observasi"],
};

test("bahasa: dasar status tanpa jargon mesin, butir digabung, tanpa kontradiksi pagu", async ({ page }) => {
  await page.route("**/api/v4/kendal/decision-sheets", route => route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(nyata) }));
  await susun(page);
  await expect(page.getByTestId("dasar-status")).toBeVisible();
  const body = await page.locator("main").innerText();
  for (const mentah of ["=None", "status=", "kelas=", "synthetic", "opex", "observation", "vulnerable_route", "budget"]) expect(body, mentah).not.toContain(mentah);
  // Satu judul untuk semua butir dengan aturan yang sama.
  await expect(page.getByTestId("dasar-status").getByText("Ada bukti penentu yang belum terverifikasi")).toHaveCount(1);
  await expect(page.getByTestId("dasar-status").locator("li li")).toHaveCount(4);
  await expect(page.getByTestId("dasar-status")).toContainText("Biaya operasi: belum ada datanya");
  await expect(page.getByTestId("dasar-status")).toContainText("Pagu anggaran: tercatat, tetapi baru data sintetis atau perkiraan");
  // Pagu tidak sekaligus "terverifikasi" dan "belum diketahui".
  expect(body).not.toContain("Pagu belum diketahui");
  await expect(page.getByTestId("banner-ilustratif")).toContainText("data sintetis");
});

test("kosong vs nol: pihak terdampak membedakan 0 dilaporkan dari tidak diketahui", async ({ page }) => {
  const opsi = structuredClone(fixture.response.options);
  const b = opsi[1] as { affected?: Record<string, unknown> };
  delete (b.affected as Record<string, unknown>).local_services; // tidak dikirim layanan = tidak diketahui
  await page.route("**/api/v4/kendal/decision-sheets", route => route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ...fixture.response, options: opsi }) }));
  await susun(page);
  const t = page.getByTestId("terdampak");
  await expect(t.locator("div", { hasText: /^Rumah tangga18$/ })).toBeVisible();
  await expect(t.locator("div", { hasText: /^Penyewa0 \(dilaporkan\)$/ })).toBeVisible();
  await expect(t.locator("div", { hasText: /^Layanan lokalTidak diketahui$/ })).toBeVisible();
});
