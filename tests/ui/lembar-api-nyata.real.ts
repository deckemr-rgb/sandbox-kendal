import { readFileSync } from "node:fs";
import { test, expect, type APIRequestContext, type Page } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";

/*
 * UJI UI TERHADAP API NYATA (bukan mock). Dijalankan manual, bukan oleh playwright.config.ts.
 *
 * 1. Runtime kosong + data demo sintetis (urutan seperti scripts/verify-v4.py):
 *      python tests/ui/lembar-api-nyata.seed.py <runtime-kosong>      -> menulis <runtime>/ids.json
 * 2. API nyata:  SANDBOX_RUNTIME_DIR=<runtime> python -m uvicorn service.app:app --host 127.0.0.1 --port 3162
 * 3. Web:        SANDBOX_API_URL=http://127.0.0.1:3162 next dev --webpack -p 3152
 * 4. Uji (dari web/):
 *      SANDBOX_REAL_IDS_FILE=<runtime>/ids.json SANDBOX_REAL_API_URL=http://127.0.0.1:3162 SANDBOX_WEB_PORT=3152 \
 *      npx playwright test -c ../tests/ui/lembar-api-nyata.config.ts
 * Tanpa SANDBOX_REAL_IDS_FILE dan SANDBOX_REAL_API_URL, uji GAGAL dengan pesan jelas (tidak dilewati).
 */
const idsFile = process.env.SANDBOX_REAL_IDS_FILE;
const apiUrl = process.env.SANDBOX_REAL_API_URL;
const setup = () => {
  if (!idsFile || !apiUrl) throw new Error("API nyata belum disiapkan: setel SANDBOX_REAL_IDS_FILE (ids.json dari lembar-api-nyata.seed.py) dan SANDBOX_REAL_API_URL. Lihat komentar di lembar-api-nyata.real.ts.");
  return JSON.parse(readFileSync(idsFile, "utf8")) as { run_id: string; sheet_id: string; run_id_tinjau: string; sheet_id_tinjau: string; alts: string[] };
};
const H = (role: string) => ({ "X-Sandbox-Role": role });
const axe = async (page: Page) => {
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
};

// PDF sintetis kecil (berlabel) dibangkitkan di tes; halaman ke-14 memuat dua baris isian.
function pdfSintetis(): Buffer {
  const label = "DOKUMEN SINTETIS UNTUK TES - BUKAN PROPOSAL NYATA";
  const pages = Array.from({ length: 13 }, (_, n) => [label, `Halaman ${n + 1} (sintetis)`])
    .concat([[label, "Belanja konstruksi | Rp12,0 miliar (sintetis)", "Kapasitas | sekitar 5 (belum pasti)", "Kecamatan : Kendal"]]);
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objects: Record<number, string> = {};
  const ids: number[] = [];
  let next = 4;
  for (const lines of pages) {
    const stream = "BT /F1 10 Tf 12 TL 40 800 Td " + lines.map(l => `(${esc(l)}) Tj`).join(" T* ") + " ET";
    objects[next] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    objects[next + 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${next} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`;
    ids.push(next + 1); next += 2;
  }
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${ids.map(i => `${i} 0 R`).join(" ")}] /Count ${ids.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  let out = "%PDF-1.4\n"; const off: Record<number, number> = {};
  for (const n of Object.keys(objects).map(Number).sort((a, b) => a - b)) { off[n] = out.length; out += `${n} 0 obj\n${objects[n]}\nendobj\n`; }
  const start = out.length, count = Object.keys(objects).length + 1;
  out += `xref\n0 ${count}\n0000000000 65535 f \n` + Object.keys(objects).map(Number).sort((a, b) => a - b).map(n => `${String(off[n]).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

async function stale(request: APIRequestContext, run_id: string) {
  // Revisi baru lewat API supaya tinjauan berdasar revisi lama harus ditolak 409.
  const res = await request.post(`${apiUrl}/api/v4/kendal/decision-sheets`, { headers: H("perencana"), data: {
    run_id, requested_decision: "Apakah usulan ditunda? (revisi uji " + Date.now() + ")", // unik: permintaan identik bersifat idempoten
    inputs: { budget_ceiling: null, financial_feasibility: "missing_input", vulnerable_route_verified: false }, follow_ups: [] } });
  expect([200, 201]).toContain(res.status());
}

test("API nyata: lembar dimuat dari layanan, bukan dari salinan peramban", async ({ page }) => {
  const ids = setup();
  await page.goto("/atlas/simulasi/lembar/" + ids.sheet_id);
  await expect(page.getByTestId("status-lembar")).toContainText("Perlu verifikasi lapangan");
  await expect(page.getByText("salinan tersimpan di peramban")).toHaveCount(0);
  await expect(page.getByTestId("banner-ilustratif")).toContainText("bukan observasi lapangan");
  await expect(page.getByTestId("banner-ilustratif")).not.toContainText("kelas_bukti_tidak_tegas");
  await expect(page.getByTestId("dasar-status")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Yang masih menghambat" })).toBeVisible();
  await expect(page.getByTestId("dasar-status")).toContainText("Pagu kelas buktinya belum jelas");
  await expect(page.getByText("Pagu anggaran belum cukup kuat sebagai bukti", { exact: true })).toBeVisible();
  // Tanpa jargon mesin dan tanpa pagu "terverifikasi" sekaligus "belum diketahui".
  const teks = await page.locator("main").innerText();
  for (const mentah of ["=None", "status=", "kelas=", "synthetic", "opex", "observation", "vulnerable_route", "kelas_bukti_tidak_tegas"]) expect(teks, mentah).not.toContain(mentah);
  expect(teks).not.toContain("Pagu belum diketahui");
  await expect(page.getByTestId("dasar-status").getByText("Ada bukti penentu yang belum terverifikasi")).toHaveCount(1);
  await expect(page.getByTestId("terdampak").first()).toContainText("0 (dilaporkan)");
  await expect(page.getByRole("table", { name: /Opsi yang dipertimbangkan/ }).getByRole("row", { name: /Bangunan baru.*Rp12\.400\.000\.000/ })).toBeVisible();
  await expect(page.getByTestId("penafian").last()).toContainText("bukan persetujuan resmi");
  await expect(page.getByTestId("panel-aliran").locator("[data-channel=procurement]").getByRole("row")).toHaveCount(5);
  await axe(page);
});

test("API nyata: ekspor JSON/CSV/HTML dari layanan terunduh", async ({ page }) => {
  const ids = setup();
  await page.goto("/atlas/simulasi/lembar/" + ids.sheet_id);
  await expect(page.getByTestId("status-lembar")).toBeVisible();
  for (const [label, ext] of [["Unduh JSON", "json"], ["Unduh CSV", "csv"], ["Unduh HTML", "html"]]) {
    const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: label }).click()]);
    expect(d.suggestedFilename()).toMatch(new RegExp(`^lembar-${ids.sheet_id}-r\\d+\\.${ext}$`));
  }
});

test("API nyata: tinjauan tercatat, lalu revisi lama ditolak 409 dengan pesan jelas", async ({ page, request }) => {
  const ids = setup();
  await page.goto("/atlas/simulasi/lembar/" + ids.sheet_id_tinjau);
  await expect(page.getByTestId("status-lembar")).toBeVisible();
  await page.getByLabel("Alasan").fill("Kapasitas perlu diperiksa (uji API nyata).");
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  await expect(page.getByText(/Tinjauan tercatat pada revisi/)).toBeVisible();
  await stale(request, ids.run_id_tinjau);
  await page.getByLabel("Alasan").fill("Tinjauan berdasar revisi lama.");
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "sudah diubah" })).toBeVisible();
});

test("API nyata: panel aliran dari run nyata dan penolakan jumlah lintas tahap", async ({ page }) => {
  const ids = setup();
  await page.goto("/atlas/simulasi/aliran?run=" + ids.run_id);
  const p = page.locator("[data-channel=procurement]");
  await expect(p.getByRole("row", { name: /usaha-lokal.*Rp432\.000\.000/ })).toBeVisible();
  await expect(page.getByText("Tahap tidak boleh dijumlahkan.")).toBeVisible();
  await expect(page.locator("[data-channel=user_saving]")).toContainText("Belum ada data");
  await page.getByRole("button", { name: "Jumlahkan semua tahap" }).click();
  await expect(page.getByText(/Layanan tidak menjumlahkan tahap|tidak boleh dijumlahkan/).last()).toBeVisible();
  await axe(page);
});

test("API nyata: versi tapak, selisih versi, perbandingan dan penelusuran angka", async ({ page, request }) => {
  const ids = setup();
  const post = (version: object) => request.post(`${apiUrl}/api/v4/kendal/runs/${ids.run_id}/versions`, { headers: H("perencana"), data: version });
  expect([200, 201]).toContain((await post({ version_id: "v1", site_candidate_id: "tapak-sintetis-1", network_time_min: 12, capacity: 300, hours: [["08:00", "16:00"]], metrics: { additional_people_served: 280 } })).status());
  expect([200, 201]).toContain((await post({ version_id: "v2", site_candidate_id: "tapak-sintetis-1", network_time_min: 10, capacity: 320, hours: [["08:00", "18:00"]], metrics: { additional_people_served: 300 } })).status());
  await page.goto("/atlas/simulasi/versi");
  // selisih versi
  const diff = page.getByTestId("selisih-versi");
  await diff.getByLabel("ID run").fill(ids.run_id);
  await diff.getByLabel("ID versi sebelum").fill("v1");
  await diff.getByLabel("ID versi sesudah").fill("v2");
  await diff.getByRole("button", { name: "Lihat selisih versi" }).click();
  const hasil = page.getByTestId("hasil-diff");
  await expect(hasil).toContainText("tidak dipisahkan");
  await expect(hasil.getByRole("row", { name: /Waktu jaringan jalan.*Berubah.*12.*10/ })).toBeVisible();
  await expect(hasil.getByRole("row", { name: /Tambahan warga terlayani.*280.*300.*20/ })).toBeVisible();
  // versi tidak ada -> 404 jelas
  await diff.getByLabel("ID versi sesudah").fill("tidak-ada");
  await diff.getByRole("button", { name: "Lihat selisih versi" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Versi tapak tidak ditemukan" })).toBeVisible();
  // perbandingan tapak dari alternatif nyata
  const cmp = page.getByTestId("pembandingan-tapak");
  await cmp.getByLabel("ID alternatif A").fill(ids.alts[0]);
  await cmp.getByLabel("ID alternatif B").fill(ids.alts[1]);
  await cmp.getByLabel(/Toleransi tambahan warga/).fill("10");
  await cmp.getByLabel(/Toleransi penghematan waktu/).fill("2");
  // Toleransi belum disepakati: layanan nyata menahan hasil di tahap telaah (F-TOL) dan memberi label usulan.
  await cmp.getByRole("button", { name: "Bandingkan versi" }).click();
  await expect(page.getByTestId("hasil-selisih")).toContainText("Perlu ditelaah manusia");
  await expect(page.getByTestId("hasil-selisih")).toContainText("usulan—belum disepakati");
  // Setelah disepakati: A didahulukan.
  await cmp.getByLabel("Toleransi ini sudah disepakati").check();
  await cmp.getByLabel("Disepakati oleh").fill("fasilitator-uji");
  await cmp.getByLabel("Tanggal kesepakatan").fill("2026-12-11");
  await cmp.getByRole("button", { name: "Bandingkan versi" }).click();
  await expect(page.getByTestId("hasil-selisih")).toContainText("Dahulukan opsi A");
  // penelusuran angka nyata
  const t = page.getByTestId("penelusuran-angka");
  await t.getByLabel("ID run", { exact: true }).fill(ids.run_id);
  await expect(t.getByLabel("Angka yang ditelusuri").locator("option")).not.toHaveCount(1);
  await t.getByLabel("Angka yang ditelusuri").selectOption("worker_spending_local");
  await t.getByRole("button", { name: "Telusuri angka" }).click();
  const jejak = page.getByTestId("jejak-angka");
  await expect(jejak).toContainText("432000000");
  await expect(jejak.getByRole("row", { name: /A60-1.*7200000000/ })).toBeVisible();
  await axe(page);
});

test("API nyata: impor PDF sintetis, bidang ragu kosong, konfirmasi lewat /proposals/{id}/confirm", async ({ page }) => {
  setup();
  const pdf = pdfSintetis();
  await page.goto("/atlas/simulasi/impor");
  await page.getByLabel(/Berkas proposal/).setInputFiles({ name: "proposal-sintetis.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.getByRole("button", { name: "Baca proposal" }).click();
  const tabel = page.getByRole("table", { name: /Nilai hasil pembacaan proposal/ });
  await expect(tabel).toBeVisible();
  const ragu = tabel.locator("[data-ragu=ya]");
  expect(await ragu.count()).toBeGreaterThan(0);
  for (const row of await ragu.all()) await expect(row.getByRole("textbox")).toHaveValue("");
  const yakin = tabel.locator("[data-ragu=tidak]");
  expect(await yakin.count()).toBeGreaterThan(0);
  await expect(yakin.first()).toContainText("Halaman");
  await yakin.first().getByRole("checkbox").check();
  await page.getByRole("button", { name: "Konfirmasi 1 nilai" }).click();
  await expect(page.getByTestId("hasil-konfirmasi")).toContainText("draf-");
  await axe(page);
});

test("API nyata: pemilih peran dipakai; lembar disusun dari UI tanpa mengatur peran lewat route", async ({ page }) => {
  const ids = setup();
  const roles: string[] = [];
  page.on("request", r => { if (r.method() === "POST" && r.url().endsWith("/api/v4/kendal/decision-sheets")) roles.push(r.headers()["x-sandbox-role"] ?? "(tanpa)"); });
  await page.goto("/atlas/simulasi/lembar");
  await page.getByLabel("ID run hasil simulasi").fill(ids.run_id_tinjau);
  await page.getByLabel("Keputusan yang diminta").fill("Apakah usulan dilanjutkan? (uji UI " + Date.now() + ")");
  await page.getByRole("button", { name: "Susun lembar" }).click();
  await expect(page).toHaveURL(/\/atlas\/simulasi\/lembar\/lembar-/);
  await expect(page.getByTestId("status-lembar")).toBeVisible();
  expect(roles).toEqual(["perencana"]);
});

test("API nyata: peran warga ditolak 403 dan pesan menyebut peran yang boleh", async ({ page }) => {
  const ids = setup();
  await page.goto("/atlas/simulasi/lembar");
  await page.getByLabel("Peran sesi Anda").selectOption("warga");
  await page.getByLabel("ID run hasil simulasi").fill(ids.run_id_tinjau);
  await page.getByLabel("Keputusan yang diminta").fill("Uji peran warga");
  await page.getByRole("button", { name: "Susun lembar" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "tidak berwenang" });
  await expect(alert).toContainText("Peran yang boleh: Perencana, Analis, Penelaah, Wali data, Fasilitator");
});

test("API nyata: data pribadi pada alasan tinjauan ditolak dengan pesan awam", async ({ page }) => {
  const ids = setup();
  await page.goto("/atlas/simulasi/lembar/" + ids.sheet_id_tinjau);
  await expect(page.getByTestId("status-lembar")).toBeVisible();
  await page.getByLabel("Alasan").fill("Hubungi 081234567890 untuk konfirmasi.");
  await page.getByRole("button", { name: "Kirim tinjauan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "data pribadi" })).toContainText("Hapus bagian itu lalu kirim lagi.");
});

test("API nyata: angka tanpa jejak dicatat menampilkan pesan awam", async ({ page }) => {
  const ids = setup();
  await page.goto("/atlas/simulasi/versi");
  const t = page.getByTestId("penelusuran-angka");
  await t.getByLabel("ID run", { exact: true }).fill(ids.run_id);
  await expect(t.getByLabel("Angka yang ditelusuri").locator("option")).not.toHaveCount(1);
  await t.getByLabel("Angka yang ditelusuri").selectOption("additional_people_served");
  await t.getByRole("button", { name: "Telusuri angka" }).click();
  await expect(page.getByText("Asal angka untuk metrik ini belum dicatat pada run ini.")).toBeVisible();
});
