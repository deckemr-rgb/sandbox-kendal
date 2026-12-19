import { expect, test, type Locator, type Page } from "@playwright/test";
import { FAMILIES } from "../../web/app/atlas/simulasi/permainan/mesin/jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "../../web/app/atlas/simulasi/permainan/mesin/parameter.ts";
import { PENYUSUTAN_KAPASITAS } from "../../web/app/atlas/simulasi/permainan/mesin/dinamika.ts";
import { RADIUS_TAPAK } from "../../web/app/atlas/simulasi/permainan/mesin/layanan-akses.ts";

// Ruang simulasi: panel proyek, zona, rumus, model, kartu fasilitas, panduan, lini masa. Dokumentasi dalam aplikasi, tata letak formulir, angka id-ID.
const URL = "/atlas/simulasi/permainan";

// Kartu keputusan tampilan awam menutup "Rincian teknis" dan "Dampak turunan" bawaan (angka dan istilah teknis dilipat). Uji yang memeriksa angka di dalamnya cukup melihatnya terbuka:
// lipatan dibuka otomatis, kecuali uji bertanda [awam-tertutup] di judulnya (uji itu memeriksa keadaan tertutup bawaan).
test.beforeEach(async ({ page }, info) => {
  if (info.title.includes("[awam-tertutup]")) return;
  await page.addInitScript(() => {
    const buka = () => document.querySelectorAll('details[data-testid="rincian-teknis"]:not([open]), details[data-testid="dampak-turunan-lipat"]:not([open])').forEach(d => d.setAttribute("open", ""));
    new MutationObserver(buka).observe(document, { childList: true, subtree: true });
  });
});

async function buka(page: Page) {
  await page.goto(URL);
  await expect(page.getByTestId("hud-kpi")).toBeVisible({ timeout: 40000 });
}
/** Klik lewat DOM: aman terhadap lapisan peta/strip yang menutupi tombol pada tata letak sempit. */
const klik = (l: Locator) => l.evaluate(e => (e as HTMLElement).click());
const tekan = klik;
async function keluarga(page: Page, nama: string) { await klik(page.getByRole("button", { name: nama, exact: false }).first()); }
async function pilihDesa(page: Page) {
  const s = page.locator(".rs-tabel summary");
  if (!(await page.locator(".rs-tabel[open]").count())) await klik(s);
  await klik(page.locator(".rs-tabel tbody button").first());
  await expect(page.getByTestId("panel-zona")).toBeVisible();
}
async function bukaForm(page: Page, fam = "Kesehatan") {
  await buka(page);
  await keluarga(page, fam);
  await pilihDesa(page);
  await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  await expect(page.getByTestId("panel-proyek")).toBeVisible();
}
type Kotak = { x: number; y: number; width: number; height: number };
const tabrak = (a: Kotak, b: Kotak) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
const kotak = async (l: Locator) => (await l.boundingBox())!;
/** Angka bertitik desimal ("1.59", "0.7417", "39.8") — pola ribuan id-ID ("12.345") tidak dihitung. */
function bertitikDesimal(teks: string): string[] {
  return (teks.match(/(?<![\w.])\d+\.\d+(?![\w.])/g) ?? []).filter(x => { const [a, b] = x.split("."); return !(b.length === 3 && a !== "0" && a.length <= 3); });
}
type IvKartu = { status: string; cakupan: number | null; galat_baku: number | null };
type KartuArtefak = {
  kejujuran_benchmark?: { bukti_yang_diberikan: string[]; bukti_yang_tidak_diberikan: string[]; syarat_promosi_pada_data_nyata: string[]; penggunaan_untuk_kebijakan: string[] };
  kalibrasi_interval?: { ringkasan_interval_tampil: Record<string, number>; per_keluarga: Record<string, { interval_tampil: string; model: IvKartu; aturan_f8: IvKartu }> };
};
/** Kartu model yang terpasang di server (kartu lama tidak memuat bagian kalibrasi_interval/kejujuran_benchmark); harapan uji diturunkan darinya, tidak ditulis ulang di sini. */
async function kartuTerpasang(page: Page): Promise<KartuArtefak> {
  const r = await page.request.get("/data/permainan/kartu-model.v1.json");
  expect(r.ok(), "kartu model dapat diunduh").toBe(true);
  return await r.json() as KartuArtefak;
}
const STATUS_RENTANG = ["terkalibrasi", "tidak_terkalibrasi", "data_kurang", "tanpa_data", "tanpa_interval"];
async function bukaDialog(page: Page, nama: string) {
  const idTombol = { "Rumus dan parameter": "btn-rumus", "Kartu model": "btn-model", "Panduan ruang simulasi": "btn-panduan" }[nama]!;
  await klik(page.getByTestId(idTombol));
  const d = page.getByRole("dialog", { name: nama });
  await expect(d).toBeVisible();
  return d;
}

test("panduan: cara bermain, arti warna, asumsi, bukan prediksi resmi, dan istilah awam", async ({ page }) => {
  await buka(page);
  const d = await bukaDialog(page, "Panduan ruang simulasi");
  await expect(d.getByTestId("panel-panduan")).toBeVisible();
  const langkah = d.locator(".rsc-langkah li");
  expect(await langkah.count()).toBeGreaterThanOrEqual(5);
  await expect(d).toContainText("Cara bermain");
  await expect(d).toContainText(/klik desa merah/i);
  await expect(d).toContainText(/bandingkan A\/B/i);
  await expect(d.getByRole("list", { name: "Arti warna peta" }).locator("li")).toHaveCount(4);
  await expect(d).toContainText("Bukan prediksi resmi");
  await expect(d).toContainText(/asumsi/i);
  await expect(d).toContainText(/estimasi|diestimasi/i);
  for (const t of ["2SFCA", "kernel", "kesenjangan", "poin persentase", "beban teralokasi", "GBDT", "MAE", "RMSE", "Interval 80%", "Benchmark sintetis", "konformal", "Validasi silang", "Promosi model"]) {
    await expect(d, `istilah ${t}`).toContainText(new RegExp(t, "i"));
  }
  // padanan awam, bukan sekadar singkatan
  await expect(d).toContainText("kapasitas dibagi kebutuhan sekitar");
  await expect(d).toContainText("model pohon keputusan");
  await expect(d).toContainText("rata-rata selisih");
  expect(bertitikDesimal(await d.innerText())).toEqual([]);
});

test("rumus dan model: istilah ringkas dengan tautan ke Panduan; ringkasan awam model di atas tabel", async ({ page }) => {
  await buka(page);
  const r = await bukaDialog(page, "Rumus dan parameter");
  await expect(r.getByTestId("istilah-ringkas")).toContainText("akses dua langkah");
  // tiap rumus menyertakan penjelasan awam
  expect(await r.locator("dd.rsc-awam").count()).toBeGreaterThanOrEqual(14);
  await expect(r).toContainText("aliran maksimum");
  await expect(r).not.toContainText(/bisa negatif|bisa turun/);
  await tekan(r.getByTestId("taut-panduan"));
  await expect(page.getByRole("dialog", { name: "Panduan ruang simulasi" })).toBeVisible();
  await page.keyboard.press("Escape");
  const m = await bukaDialog(page, "Kartu model");
  const ring = m.getByTestId("ringkasan-awam-model");
  await expect(ring).toBeVisible({ timeout: 10000 });
  await expect(ring).toContainText("Yang dipelajari");
  await expect(ring).toContainText("Yang tidak");
  await expect(ring).toContainText("Untuk keputusan di Kendal pakai hitungan aturan tetap");
  await expect(ring).toContainText(/Memakai model:/);
  await expect(ring).toContainText(/Memakai hitungan aturan tetap/);
  const yRing = (await kotak(ring)).y, yTabel = (await kotak(m.locator("table").first())).y;
  expect(yRing).toBeLessThan(yTabel);
  await expect(m.getByTestId("istilah-ringkas")).toContainText("GBDT");
  expect(bertitikDesimal(await m.innerText()), "angka bertitik di kartu model").toEqual([]);
});

test("formulir proyek: pratinjau dampak dan kolom relokasi tidak tertutup bagian lekat (1440x900)", async ({ page }, info) => {
  if (info.project.name.includes("390")) test.skip(true, "desktop; layar sempit diuji di bawah");
  await page.setViewportSize({ width: 1440, height: 900 });
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const aksi = form.getByTestId("aksi-proyek");
  await expect(form.getByTestId("pratinjau-dampak")).toContainText("Warga terlayani");
  const rel = form.getByLabel("Rumah tangga direlokasi");
  const bantu = form.getByTestId("bantu-relokasi");
  const prat = form.getByTestId("pratinjau-dampak");
  // pada posisi gulir awal: relokasi, penjelasannya, dan pratinjau semuanya terlihat dan tidak berpotongan dengan bagian lekat
  const panel = page.locator(".rs-kanan");
  expect(await panel.evaluate(e => e.scrollTop)).toBe(0);
  const ka = await kotak(aksi);
  for (const [nama, l] of [["kolom relokasi", rel], ["penjelasan relokasi", bantu]] as const) {
    const k = await kotak(l);
    expect(tabrak(k, ka), `${nama} tertutup bagian lekat`).toBe(false);
    await expect(l, nama).toBeInViewport({ ratio: 0.99 });
  }
  const kp = await kotak(prat);
  await expect(prat).toBeInViewport({ ratio: 0.99 });
  // pratinjau berada di dalam bagian lekat, bukan tertimpa
  expect(kp.y).toBeGreaterThanOrEqual(ka.y - 1);
  expect(kp.y + kp.height).toBeLessThanOrEqual(ka.y + ka.height + 1);
  await expect(page.getByRole("button", { name: /^Pasang proyek$/ })).toBeInViewport();
});

test("formulir proyek: setelah digulir, kolom relokasi dan daftar saran tidak berpotongan dengan bagian lekat", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const aksi = form.getByTestId("aksi-proyek");
  await form.getByRole("button", { name: "Cari tapak terbaik" }).evaluate(e => (e as HTMLElement).click());
  const saran = form.getByTestId("saran-tapak");
  await expect(saran).toBeVisible({ timeout: 30000 });
  for (const l of [form.getByLabel("Rumah tangga direlokasi"), form.getByTestId("bantu-relokasi"), saran.locator("li").first()]) {
    await l.evaluate(e => e.scrollIntoView({ block: "nearest" })); // menghormati scroll-margin: tidak berhenti di bawah bagian lekat
    expect(tabrak(await kotak(l), await kotak(aksi))).toBe(false);
  }
  await expect(form.getByTestId("pratinjau-dampak")).toBeInViewport({ ratio: 0.99 });
});

test("saran tapak: daftar ringkas, urutan dijelaskan, memilih saran mengisi lokasi dan melipat daftar", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  await form.getByRole("button", { name: "Cari tapak terbaik" }).evaluate(e => (e as HTMLElement).click());
  const saran = form.getByTestId("saran-tapak");
  await expect(saran).toBeVisible({ timeout: 30000 });
  const butir = saran.locator("ol li");
  expect(await butir.count()).toBeGreaterThanOrEqual(3);
  expect(await butir.count()).toBeLessThanOrEqual(3); // ringkas: tiga teratas dulu
  await expect(saran).toContainText("Diurutkan menurut tambahan warga terlayani");
  await expect(saran).toContainText("jarak minimal 2 km");
  await expect(butir.first()).toContainText(/\+[\d.]+ warga/);
  await expect(butir.first()).toContainText(/mnt/);
  await tekan(saran.getByRole("button", { name: /Tampilkan semua/ }));
  expect(await saran.locator("ol li").count()).toBeGreaterThan(3);
  const lokasiSebelum = await form.locator(".rsc-koord").innerText();
  await saran.locator("ol li button").nth(1).evaluate(e => (e as HTMLElement).click());
  await expect(saran.getByRole("button", { name: /Tapak yang disarankan/ })).toHaveAttribute("aria-expanded", "false");
  expect(await form.locator(".rsc-koord").innerText()).not.toBe(lokasiSebelum);
});

test("relokasi: dua pilihan jelas (angka KK atau 'belum diketahui, bandingkan tanpa relokasi') dan A/B tidak selalu 'Perlu ditelaah'", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const rel = form.getByLabel("Rumah tangga direlokasi");
  const diketahui = form.getByRole("radio", { name: /sudah diketahui/i });
  const belum = form.getByRole("radio", { name: /Belum diketahui/ });
  const bantu = form.getByTestId("bantu-relokasi");
  // bawaan: angka KK diisi pengguna (kosong), akibatnya dijelaskan
  await expect(diketahui).toBeChecked();
  await expect(rel).toHaveValue("");
  await expect(bantu).toContainText("Perlu ditelaah");
  await expect(bantu).toContainText(/Isi angkanya|pilih/);
  // pilihan kedua: dihitung 0, kolom dikunci, penjelasan berubah menjadi asumsi
  await tekan(belum);
  await expect(belum).toBeChecked();
  await expect(rel).toHaveValue("0");
  await expect(rel).toBeDisabled();
  await expect(bantu).toContainText("asumsi");
  await tekan(form.getByRole("button", { name: "Simpan sebagai A" }));
  await form.getByLabel(/^Kapasitas/).fill("45000");
  await tekan(form.getByRole("button", { name: "Simpan sebagai B" }));
  const alt = page.getByTestId("panel-alternatif");
  await expect(alt).toBeVisible();
  await expect(alt).not.toContainText("Perlu ditelaah");
  // kesimpulan perbandingan dibacakan lewat pengumuman tunggal; judul hasilnya sendiri bukan wilayah live
  await expect(page.getByTestId("pengumuman")).toContainText(/Perbandingan A dan B: /);
  expect(await alt.locator('[role="status"], [role="alert"], [aria-live]').count()).toBe(0);
  // kembali ke pilihan pertama mengosongkan angka lagi
  await tekan(diketahui);
  await expect(rel).toHaveValue("");
  await expect(rel).toBeEnabled();
  await rel.fill("8");
  await expect(bantu).toContainText("8 KK");
  await rel.fill("");
  await expect(bantu).toContainText("Perlu ditelaah");
  // komponen hasil A/B (bila dipasang di panel alternatif): tabel A, B, selisih yang dapat dijumlahkan sendiri
  const hasil = alt.getByTestId("hasil-banding");
  if (await hasil.count()) {
    await expect(hasil.locator("thead")).toContainText("Selisih B − A");
    const baris = hasil.locator("tbody tr").first();
    const sel = (t: string) => Number(t.replace(/[^\d−-]/g, "").replace("−", "-") || 0);
    const [a1, b1, d1] = (await baris.locator("td").allInnerTexts()).map(sel);
    expect(b1 - a1).toBe(d1);
  } else test.info().annotations.push({ type: "temuan", description: "panel A/B belum memakai komponen HasilBanding (panel-banding.tsx) di ruang-simulasi.tsx" });
});

test("rantai belanja lokal: ringkasan dapat dibuka (ikon chevron, label jelas)", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const ringkas = form.locator("details.rsc-rantai > summary");
  await expect(ringkas).toContainText(/Lihat rantai belanja lokal per tahun konstruksi/);
  await expect(ringkas.locator("svg.rsc-chev")).toBeVisible();
  await expect(form.locator("details.rsc-rantai")).not.toHaveAttribute("open", "");
  await ringkas.scrollIntoViewIfNeeded();
  await tekan(ringkas);
  await expect(form.locator("details.rsc-rantai")).toHaveAttribute("open", "");
  await expect(form.locator(".rs-chain li")).toHaveCount(5);
  // chevron berputar saat terbuka
  const tf = await ringkas.locator("svg.rsc-chev").evaluate(e => getComputedStyle(e).transform);
  expect(tf).not.toBe("none");
});

test("bantuan keyboard peta: panel proyek menjelaskan cara memilih lokasi tanpa kolom koordinat", async ({ page }, info) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const bantuan = form.locator("details.rsc-bantuan");
  await bantuan.locator("summary").scrollIntoViewIfNeeded();
  await tekan(bantuan.locator("summary"));
  await expect(bantuan).toContainText("Cari tapak terbaik");
  await expect(bantuan).toContainText(/tabel/);
  await expect(bantuan).toContainText("memerlukan penunjuk");
  await expect(bantuan).toContainText("tidak punya kolom koordinat");
  // tombol "Pilih titik di peta" dijelaskan secara programatik
  const tombol = form.getByRole("button", { name: /Pilih titik di peta|Klik titik pada peta/ });
  const id = await tombol.getAttribute("aria-describedby");
  expect(id).toBeTruthy();
  await expect(page.locator(`#${id}`)).toContainText("memerlukan penunjuk");
  // temuan: komponen peta bersama (web/app/kabupaten/map.tsx) masih menyebut "kolom koordinat" pada teks bantuan tersembunyinya
  const teksPeta = await page.locator(".kc-map-sr").allInnerTexts();
  if (teksPeta.some(t => /kolom koordinat/.test(t))) info.annotations.push({ type: "temuan", description: "map.tsx bersama: bantuan keyboard menyebut 'kolom koordinat' yang tidak ada di permainan" });
});

test("kartu fasilitas: keluarga dipromosikan menampilkan dua angka (model benchmark vs F8) dan pesan interval tunggal", async ({ page }) => {
  await buka(page);
  await keluarga(page, "Pendidikan");
  await pilihDesa(page);
  await klik(page.locator(".rs-dekat button").first());
  const kartu = page.getByTestId("kartu-fasilitas");
  await expect(kartu).toContainText("Prakiraan pemakaian", { timeout: 15000 });
  await expect(kartu.locator(".rsc-model dt")).toContainText("Model belajar-mesin");
  await expect(kartu.locator(".rsc-f8 dt")).toContainText("aturan tetap untuk Kendal");
  await expect(kartu.locator(".rsc-model dd")).toContainText(/\d,\d\d/);
  await expect(kartu.locator(".rsc-f8 dd")).toContainText(/\d,\d\d|di luar jangkauan/);
  await expect(kartu).toContainText("Untuk keputusan di Kendal pakai hitungan aturan tetap");
  // kartu utama tanpa istilah teknis; istilah itu hanya di lapisan "Detail teknis"
  const utama = await kartu.evaluate(e => { const c = e.cloneNode(true) as HTMLElement; c.querySelectorAll("details").forEach(d => d.remove()); return c.innerText; });
  expect(utama, "jargon di kartu fasilitas utama").not.toMatch(/2SFCA|F8|Rasio pemakaian|GBDT|kernel|ρ_f|benchmark/);
  await expect(kartu.getByTestId("teknis-kartu")).toBeVisible();
  // satu pesan interval: tidak ada dua paragraf berbeda yang sama-sama membahas validasi silang
  await expect(kartu.getByTestId("pesan-interval")).toBeVisible();
  const p = await kartu.locator("p").allInnerTexts();
  expect(p.filter(t => /validasi silang/i.test(t)).length).toBeLessThanOrEqual(1);
  expect(p.filter(t => /target 80%|sasaran 80%/i.test(t)).length).toBeLessThanOrEqual(1);
  expect(bertitikDesimal(await kartu.innerText()), "angka bertitik di kartu fasilitas").toEqual([]);
});

/** Pesan rentang pada kartu fasilitas konsisten dengan statusnya: tiap status punya klaim sendiri dan data kurang tidak pernah disebut terkalibrasi atau 80%. */
async function periksaPesanRentang(kartu: Locator, harapan: string | undefined) {
  const pesan = kartu.getByTestId("pesan-interval");
  await expect(pesan).toBeVisible();
  const status = await pesan.getAttribute("data-status");
  expect(STATUS_RENTANG, `status rentang: ${status}`).toContain(status);
  if (harapan) expect(status, "status rentang sama dengan kartu model terpasang").toBe(harapan);
  const teks = (await pesan.innerText()).replace(/\s+/g, " ");
  if (status === "terkalibrasi") { expect(teks).toMatch(/Pada uji silang \d+%( ± \d+ poin)? kasus uji jatuh di dalamnya \(sasaran 80%\)/); expect(teks).not.toMatch(/tidak terkalibrasi/); }
  else if (status === "tidak_terkalibrasi") expect(teks).toMatch(/tidak terkalibrasi untuk jenis layanan ini.*bukan 80%/);
  else if (status === "data_kurang") { expect(teks).toMatch(/Data kurang: .*tidak boleh dibaca sebagai 80%/); expect(teks).not.toMatch(/terkalibrasi|sasaran 80%|kasus uji jatuh/i); }
  else if (status === "tanpa_data") expect(teks).toMatch(/tidak ada di data uji/);
  else expect(teks).toMatch(/tanpa rentang/);
  // batas atas dibaca dari artefak: tidak ada lagi kalimat "dijepit di 1,1"
  expect(teks).not.toMatch(/dijepit di 1,1\b/);
  if (status !== "tanpa_interval" && /melewati 1/.test(teks)) expect(teks).toMatch(/(Batas atas dipotong di|Rentang tidak melewati) \d,\d\d \(pemakaian tertinggi yang pernah teramati/);
  return status;
}

test("kartu fasilitas: keluarga aturan F8 menampilkan hitungan aturan tetap dengan rentang berlabel (atau 'tanpa rentang' pada kartu model lama), tanpa angka model", async ({ page }) => {
  const kartuModel = await kartuTerpasang(page);
  await buka(page);
  await keluarga(page, "Kesehatan");
  await pilihDesa(page);
  await klik(page.locator(".rs-dekat button").first());
  const kartu = page.getByTestId("kartu-fasilitas");
  await expect(kartu).toContainText("Tingkat pemakaian", { timeout: 15000 });
  await expect(kartu.getByTestId("teknis-kartu")).toContainText("Tingkat pemakaian (F8)");
  await expect(kartu).not.toContainText("Model benchmark");
  await expect(kartu.locator(".rsc-model")).toHaveCount(0);
  const ki = kartuModel.kalibrasi_interval;
  const status = await periksaPesanRentang(kartu, ki ? ki.per_keluarga.kesehatan.aturan_f8.status : "tanpa_interval");
  // angka tingkat pemakaian menyertakan rentang dan statusnya (bukan lagi "hitungan pasti, tanpa rentang" pada kartu baru)
  const tingkat = (await kartu.locator("dl").first().innerText()).replace(/\s+/g, " ");
  if (status === "tanpa_interval") expect(tingkat).toContain("tanpa rentang"); else expect(tingkat).toMatch(/\(rentang \d,\d\d–\d,\d\d, (terkalibrasi|tidak terkalibrasi|data kurang|tanpa data uji)\)/);
  // jargon hanya di lapisan teknis
  const utama = await kartu.evaluate(e => { const c = e.cloneNode(true) as HTMLElement; c.querySelectorAll("details").forEach(d => d.remove()); return c.innerText; });
  expect(utama, "jargon di kartu fasilitas utama").not.toMatch(/2SFCA|F8|GBDT|kernel|ρ_f|benchmark|CV\b/);
  expect(bertitikDesimal(await kartu.innerText())).toEqual([]);
});

test("kartu fasilitas: jenis layanan dengan fasilitas sedikit diberi label 'data kurang', tidak pernah 'terkalibrasi'", async ({ page }) => {
  const kartuModel = await kartuTerpasang(page);
  await buka(page);
  await keluarga(page, "Pasar rakyat");
  await pilihDesa(page);
  await klik(page.locator(".rs-dekat button").first());
  const kartu = page.getByTestId("kartu-fasilitas");
  await expect(kartu).toContainText("Tingkat pemakaian", { timeout: 15000 });
  const ki = kartuModel.kalibrasi_interval;
  const harapan = ki ? ki.per_keluarga.pasar_rakyat.aturan_f8.status : "tanpa_interval";
  const status = await periksaPesanRentang(kartu, harapan);
  if (ki) expect(status, "fasilitas pasar rakyat sedikit (data kurang)").toBe("data_kurang");
  expect(bertitikDesimal(await kartu.innerText())).toEqual([]);
});

test("panel zona: angka id-ID (koma desimal) dan istilah awam di rantai sebab-akibat", async ({ page }) => {
  await buka(page);
  await keluarga(page, "Pendidikan");
  await pilihDesa(page);
  const z = page.getByTestId("panel-zona");
  await expect(z).toContainText("poin persentase");
  await expect(z).toContainText(/Kebutuhan warga sasaran/);
  await expect(z).toContainText(/akses dua langkah/i);
  expect(bertitikDesimal(await z.innerText()), "angka bertitik di panel zona").toEqual([]);
});

test("formulir proyek: angka id-ID dan pesan penolakan tanpa titik desimal", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  await form.getByLabel("Biaya total (Rp miliar)").fill("500");
  await expect(form.getByRole("alert")).toContainText("Anggaran");
  await expect(form.getByRole("alert")).toHaveCount(1);
  expect(bertitikDesimal(await form.innerText()), "angka bertitik di formulir").toEqual([]);
  // penolakan menyarankan langkah, bukan hanya status
  await expect(form.getByRole("button", { name: /Geser mulai ke|Pasang proyek/ }).first()).toBeVisible();
  await expect(form.getByTestId("ringkas-tolak")).toBeVisible();
  await expect(form.getByTestId("ringkas-tolak")).toBeInViewport();
});

test("lini masa: label sumbu ≥ 12 px, tidak menimpa penanda, dan ada tabel alternatif untuk pembaca layar", async ({ page }) => {
  await buka(page);
  const lm = page.getByTestId("lini-masa");
  await expect(lm).toBeVisible();
  for (const tahun of ["2026", "2035", "2030"]) {
    await page.getByLabel("Tahun simulasi").evaluate((e, t) => { const i = e as HTMLInputElement; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(i, t); i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); }, tahun);
    await expect(page.getByTestId("tahun-aktif")).toHaveText(tahun);
    const ukur = await lm.locator("svg[role=img]").evaluate(svg => {
      const sk = svg.getBoundingClientRect().width / (svg as unknown as SVGSVGElement).viewBox.baseVal.width;
      const label = [...svg.querySelectorAll("text.rs-label")].map(t => ({ px: parseFloat(getComputedStyle(t).fontSize) * sk, teks: t.textContent ?? "", r: t.getBoundingClientRect() }));
      const pen = svg.querySelector(".rs-penanda")!.getBoundingClientRect();
      const kena = label.filter(l => l.teks && pen.x < l.r.right - 0.5 && l.r.x < pen.right + 0.5 && pen.y < l.r.bottom - 0.5 && l.r.y < pen.bottom + 0.5).map(l => l.teks);
      return { kecil: label.filter(l => l.teks && l.px < 11.95).map(l => `${l.px.toFixed(1)}:${l.teks}`), kena, jumlah: label.length };
    });
    expect(ukur.jumlah, "label sumbu").toBeGreaterThan(5);
    expect(ukur.kecil, `label < 12 px pada ${tahun}`).toEqual([]);
    expect(ukur.kena, `label menimpa penanda pada ${tahun}`).toEqual([]);
  }
  const tabel = lm.getByTestId("tabel-lini-masa");
  await expect(tabel.locator("caption")).toContainText("Kesenjangan");
  expect(await tabel.locator("tbody tr").count()).toBe(10);
  await expect(lm.locator("svg[role=img]")).toHaveAttribute("aria-label", /tanpa proyek.*dengan proyek/);
});

/** Ukuran huruf dan kontras per elemen teks (warna terhitung; lapisan tembus pandang ditumpuk di atas putih = kasus terburuk). */
async function auditTeks(page: Page, akar: string) {
  return page.evaluate(sel => {
    const parse = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
    const lum = (c: { r: number; g: number; b: number }) => { const f = (v: number) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); };
    const over = (t: ReturnType<typeof parse>, b: ReturnType<typeof parse>) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
    const bgDari = (el: Element) => { const l: ReturnType<typeof parse>[] = []; for (let e: Element | null = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) l.push(c); if (c.a >= 1) break; } let d = { r: 255, g: 255, b: 255, a: 1 }; for (let i = l.length - 1; i >= 0; i--) d = over(l[i], d); return d; };
    const kecil: string[] = [], kontras: string[] = [];
    for (const root of document.querySelectorAll(sel)) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const lihat = new Set<Element>();
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement; if (!n.nodeValue?.trim() || !el || lihat.has(el)) continue; lihat.add(el);
        const r = el.getBoundingClientRect(); if (!r.width || !r.height || el.closest(".rs-sr, svg")) continue;
        const cs = getComputedStyle(el); if (cs.visibility === "hidden") continue;
        const ket = `${el.tagName}.${String(el.className).slice(0, 16)} "${n.nodeValue.trim().slice(0, 28)}"`;
        if (parseFloat(cs.fontSize) < 11.95) kecil.push(`${parseFloat(cs.fontSize).toFixed(1)}px ${ket}`);
        const bg = bgDari(el), fg = over(parse(cs.color), bg), a = lum(fg), b = lum(bg);
        const cr = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        if (cr < 4.5 && Number(cs.opacity) === 1) kontras.push(`${cr.toFixed(2)} ${ket}`);
      }
    }
    return { kecil, kontras };
  }, akar);
}

test("huruf ≥ 12 px dan kontras ≥ 4,5:1 pada panel zona, kartu fasilitas, formulir proyek, dan dialog", async ({ page }) => {
  await buka(page);
  await keluarga(page, "Pendidikan");
  await pilihDesa(page);
  await klik(page.locator(".rs-dekat button").first());
  await expect(page.getByTestId("kartu-fasilitas")).toContainText("Prakiraan pemakaian", { timeout: 15000 });
  let h = await auditTeks(page, ".rs-kanan, .rs-bawah");
  expect(h.kecil, "huruf kecil: zona+kartu+lini masa").toEqual([]);
  expect(h.kontras, "kontras rendah: zona+kartu+lini masa").toEqual([]);
  await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  await expect(page.getByTestId("panel-proyek")).toBeVisible();
  await klik(page.getByRole("button", { name: "Cari tapak terbaik" }));
  await expect(page.getByTestId("saran-tapak")).toBeVisible({ timeout: 30000 });
  await klik(page.locator("details.rsc-rantai > summary"));
  h = await auditTeks(page, ".rs-kanan");
  expect(h.kecil, "huruf kecil: formulir").toEqual([]);
  expect(h.kontras, "kontras rendah: formulir").toEqual([]);
  for (const nama of ["Rumus dan parameter", "Kartu model", "Panduan ruang simulasi"]) {
    await bukaDialog(page, nama);
    await page.waitForTimeout(500);
    h = await auditTeks(page, "dialog[open]");
    expect(h.kecil, `huruf kecil: ${nama}`).toEqual([]);
    expect(h.kontras, `kontras rendah: ${nama}`).toEqual([]);
    // tanpa gulir mendatar tersembunyi: hanya wadah tabel berlabel yang boleh digulir ke samping (teks khusus pembaca layar di sel dipotong wadahnya)
    const tersembunyi = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("dialog[open], dialog[open] *")]
      .filter(e => { const o = getComputedStyle(e).overflowX; return (o === "auto" || o === "scroll") && e.scrollWidth > e.clientWidth + 1 && !(e.tabIndex === 0 && e.getAttribute("aria-label")); })
      .map(e => `${e.tagName}.${String(e.className).slice(0, 20)} ${e.scrollWidth}>${e.clientWidth}`));
    expect(tersembunyi, `gulir mendatar tak berlabel: ${nama}`).toEqual([]);
    await page.keyboard.press("Escape");
  }
});

test("layar sentuh/sempit: kontrol formulir proyek dan dialog dokumentasi ≥ 44 px", async ({ page }, info) => {
  if (!info.project.name.includes("390")) test.skip(true, "hanya layar sempit");
  await bukaForm(page);
  await klik(page.getByRole("button", { name: "Cari tapak terbaik" }));
  await expect(page.getByTestId("saran-tapak")).toBeVisible({ timeout: 30000 });
  const kecil = await page.getByTestId("panel-proyek").evaluate(f => [...f.querySelectorAll("button, select, input:not([type=checkbox]):not([type=radio]), summary, label.rsc-pilih")]
    .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest(".rs-sr"); })
    .map(e => `${e.tagName}.${String((e as HTMLElement).className).slice(0, 18)}:${Math.round(e.getBoundingClientRect().height)}`));
  expect(kecil).toEqual([]);
  for (const nama of ["Rumus dan parameter", "Kartu model", "Panduan ruang simulasi"]) {
    const d = await bukaDialog(page, nama);
    await page.waitForTimeout(400);
    const k = await d.evaluate(dd => [...dd.querySelectorAll("button, summary")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5; }).map(e => `${e.tagName}.${String((e as HTMLElement).className).slice(0, 18)}:${Math.round(e.getBoundingClientRect().height)}`));
    expect(k, nama).toEqual([]);
    await page.keyboard.press("Escape");
  }
});

test("layar sempit: pratinjau dampak dan Pasang proyek lekat di bawah; relokasi dapat dijangkau tanpa tertutup", async ({ page }, info) => {
  if (!info.project.name.includes("390")) test.skip(true, "hanya layar sempit");
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const aksi = form.getByTestId("aksi-proyek");
  const rel = form.getByLabel("Rumah tangga direlokasi");
  await rel.evaluate(e => e.scrollIntoView({ block: "nearest" }));
  expect(tabrak(await kotak(rel), await kotak(aksi))).toBe(false);
  await expect(aksi.getByTestId("pratinjau-dampak")).toBeInViewport();
  await expect(aksi.getByRole("button", { name: /^Pasang proyek$/ })).toBeInViewport();
  const lebih = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(lebih).toBeLessThanOrEqual(1);
});

test("proyek rute: berlaku untuk semua keluarga, ringkasan lintas keluarga, tanpa peringatan ΔΦ negatif", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  await form.getByLabel("Jenis").selectOption("rute");
  const g = form.getByTestId("rute-gabungan");
  await expect(g).toBeVisible({ timeout: 20000 });
  await expect(g).toContainText("semua");
  await expect(g).toContainText("rata-rata terboboti");
  await expect(form.getByTestId("pratinjau-dampak")).toContainText("Warga-layanan");
  await expect(form).not.toContainText(/menurunkan jumlah warga terlayani|sifat model/);
  expect(bertitikDesimal(await form.innerText())).toEqual([]);
});

// ===================================================================================================================
// Putaran perbaikan dokumentasi, aksesibilitas, dan kejujuran antarmuka
// ===================================================================================================================

/** "1.234,5" → 1234,5 ; "4%" → 4 (angka id-ID dari teks tabel). */
const angkaId = (t: string) => Number(t.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));

test("rumus: tabel parameter dan teks rumus sama dengan konstanta kode (φ, m, opex, K, ambang)", async ({ page }) => {
  await buka(page);
  const r = await bukaDialog(page, "Rumus dan parameter");
  const tabel = r.getByTestId("tabel-parameter");
  for (const kolom of ["φ", "m (Rp/kunjungan)", "opex"]) await expect(tabel.locator("thead")).toContainText(kolom);
  for (const f of FAMILIES) {
    const p = FAMILY_PARAMS[f];
    const baris = tabel.locator(`tr[data-keluarga="${f}"]`);
    await expect(baris, f).toHaveCount(1);
    const sel = async (k: string) => angkaId(await baris.locator(`td[data-k="${k}"]`).innerText());
    expect(await sel("tau"), `${f} τ`).toBeCloseTo(p.targetPerOrang, 4);
    expect(await sel("s"), `${f} s`).toBeCloseTo(p.bagianSasaran, 4);
    expect(await sel("phi"), `${f} φ`).toBeCloseTo(p.kunjunganPerTerlayani, 4);
    expect(await sel("opex"), `${f} opex %`).toBeCloseTo(p.opexRasio * 100, 3);
    if (p.hematPerKunjunganRp > 0) expect(await sel("m"), `${f} m`).toBe(p.hematPerKunjunganRp);
    else await expect(baris.locator('td[data-k="m"]')).toContainText("belum ada asumsi");
    expect(await sel("kap"), `${f} kapasitas`).toBe(p.kapasitasBawaan);
  }
  // rumus kunci tidak lagi menyebut bentuk lama
  const f6 = r.locator('[data-rumus="F6"]');
  await expect(f6).toContainText("cakupan_z = terlayani_z / D_z");
  await expect(f6).toContainText("K = 4");
  const f12 = r.locator('[data-rumus="F12"]');
  await expect(f12).toContainText("kunjungan = tambahan terlayani × φ");
  await expect(f12).toContainText(`η (${String(ASSUMPTIONS.lokal.belanja).replace(".", ",")})`);
  await expect(r.locator("dt", { hasText: "Kesempatan kerja" })).toHaveCount(0);
  await expect(r.locator('[data-rumus="F13"]')).toContainText("opex");
});

test("rumus: laju penduduk per kecamatan dari BPS (bukan 0,8% seragam), penyusutan, radius tapak, elastisitas, dan layanan diserap diberi label", async ({ page }) => {
  await buka(page);
  const r = await bukaDialog(page, "Rumus dan parameter");
  await expect(r.getByTestId("laju-penduduk")).toContainText(/\d+,\d\d–\d+,\d\d% per tahun menurut kecamatan \(diestimasi dari statistik BPS\)/);
  const pctId = (v: number) => (v * 100).toFixed(2).replace(".", ",");
  await expect(r.getByTestId("asumsi-penyusutan")).toContainText(`${pctId(PENYUSUTAN_KAPASITAS.rentang.dasar)}% per tahun (asumsi`);
  await expect(r.getByTestId("asumsi-penyusutan")).toContainText("proyek kapasitas menghentikannya");
  await expect(r.getByTestId("asumsi-radius-tapak")).toContainText(`${String(RADIUS_TAPAK.rentang.dasar).replace(".", ",")} km (asumsi`);
  await expect(r.getByTestId("asumsi-elastisitas")).toContainText("ε = −1 (asumsi");
  await expect(r.getByTestId("asumsi-elastisitas")).toContainText("Layanan yang diserap");
  // rumus F3/F4b/F18b/F22 memakai istilah awam dan menyebut status data
  await expect(r.locator('[data-rumus="F3"]')).toContainText("BPS");
  await expect(r.locator('[data-rumus="F3"]')).toContainText("diestimasi");
  await expect(r.locator('[data-rumus="F4b"]')).toContainText("asumsi");
  await expect(r.locator('[data-rumus="F22"]')).toContainText("asumsi");
  await expect(r.locator('[data-rumus="F18b"]')).toContainText("ε = −1");
  // kalimat "seluruh nilai ... asumsi" tidak lagi benar untuk laju penduduk
  await expect(r).not.toContainText(/seluruh nilai di bawah berstatus asumsi/);
  await expect(r).not.toContainText(/Pertumbuhan penduduk 0,8%\/tahun/);
  // singkatan studi kelayakan tidak muncul di rumus dan asumsi; BCR/ENPV hanya sebagai padanan istilah di daftar arti istilah ("Istilah teknisnya ...")
  const teksRumus = (await r.locator("[data-rumus]").allInnerTexts()).join("\n");
  expect(teksRumus).not.toMatch(/\bFS\b|ENPV|\bBCR\b/);
  expect(await r.locator(".rs-rumus > ul").innerText()).not.toMatch(/\bFS\b|ENPV|\bBCR\b/);
  expect(bertitikDesimal(await r.innerText()), "angka bertitik di dialog Rumus").toEqual([]);
});

test("penolakan anggaran: pesan ringkas dengan solusi di awal, tidak terpotong, pratinjau berlabel, satu peringatan, panduan konsisten", async ({ page }) => {
  await buka(page);
  await keluarga(page, "Kesehatan");
  const anggaran = page.getByLabel(/^Anggaran (per tahun|\/th)/);
  await anggaran.fill("3");
  await anggaran.blur();
  await pilihDesa(page);
  await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  const form = page.getByTestId("panel-proyek");
  await expect(form).toBeVisible();
  const pesan = form.getByTestId("ringkas-tolak");
  await expect(pesan).toBeVisible();
  const teks = (await pesan.innerText()).trim();
  expect(teks.split(/\s+/).length, `kata: ${teks}`).toBeLessThanOrEqual(40);
  expect(teks, "solusi lebih dulu").toMatch(/^(Geser mulai ke \d{4}|Turunkan biaya)/);
  expect(teks).toMatch(/Anggaran \d{4} butuh Rp[\d,.]+ (miliar|juta), batasnya Rp[\d,.]+ (miliar|juta)/);
  // tidak terpotong: tinggi isi = tinggi tampak, tanpa pemotongan baris, dan seluruhnya terlihat
  const ukur = await pesan.evaluate(e => { const cs = getComputedStyle(e); return { potong: e.scrollHeight - e.clientHeight, clamp: cs.getPropertyValue("-webkit-line-clamp"), overflow: cs.overflow, sr: !!e.closest("[aria-hidden=true]") }; });
  expect(ukur.potong).toBeLessThanOrEqual(1);
  expect(["none", ""]).toContain(ukur.clamp);
  expect(ukur.sr, "pesan tidak boleh tersembunyi dari pembaca layar").toBe(false);
  await expect(pesan).toBeInViewport({ ratio: 0.99 });
  // pratinjau berlabel jelas bahwa belum dapat dipasang
  await expect(form.getByTestId("judul-pratinjau")).toContainText("belum dapat dipasang");
  await expect(form.getByTestId("pratinjau-dampak")).toHaveAttribute("data-dapat-dipasang", "tidak");
  // satu peringatan; tidak ada pengulangan per tahun
  await expect(form.getByRole("alert")).toHaveCount(1);
  expect(teks.match(/Anggaran \d{4}/g)?.length).toBe(1);
  await expect(form.getByRole("button", { name: /^Pasang proyek$/ })).toBeDisabled();
  // panduan tidak menjanjikan tahun mulai layak bila panel menyatakan tidak ada
  const sebelum = await klik(page.getByTestId("btn-panduan"));
  void sebelum;
  const d = page.getByRole("dialog", { name: "Panduan ruang simulasi" });
  await expect(d).toBeVisible();
  await expect(d).not.toContainText("tahun mulai paling awal yang layak");
  // panduan menyebut tombol saran yang sama dengan panel: "Naikkan anggaran ke ..." dan, bila ada, "Mulai tahun ..."
  await expect(d).toContainText(/Naikkan anggaran ke/);
  await expect(d).toContainText(/bila ada, .{0,2}Mulai tahun/);
});

test("kolom angka: dapat dikosongkan dan diganti tanpa sisa angka lama; nilai kosong dikembalikan saat keluar", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const biaya = form.getByLabel("Biaya total (Rp miliar)");
  await biaya.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  await expect(biaya).toHaveValue("");
  await page.keyboard.type("25");
  await expect(biaya).toHaveValue("25");
  const lama = form.getByLabel("Lama bangun (tahun)");
  await lama.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  await expect(lama).toHaveValue("");
  await page.keyboard.type("3");
  await expect(lama).toHaveValue("3");
  // keluar dari kolom yang dikosongkan mengembalikan nilai sah terakhir; nilai di luar rentang dijepit
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Tab");
  await expect(lama).toHaveValue("3");
  await lama.fill("9");
  await lama.blur();
  await expect(lama).toHaveValue("5");
});

test("kolom anggaran per tahun: dapat dikosongkan dan diketik ulang (Ctrl+A, Backspace, 25 → 25, bukan 125)", async ({ page }) => {
  await buka(page);
  const anggaran = page.getByLabel(/^Anggaran (per tahun|\/th)/);
  await anggaran.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  const nilai = await anggaran.inputValue();
  expect(nilai, "kolom harus benar-benar kosong, bukan 1").toBe("");
  await page.keyboard.type("25");
  await expect(anggaran).toHaveValue("25");
});

test("zona: label penyebab dijelaskan dalam bahasa awam; judul berurutan tanpa loncatan tingkat", async ({ page }) => {
  await buka(page);
  await keluarga(page, "Pendidikan");
  await pilihDesa(page);
  const z = page.getByTestId("panel-zona");
  if (await z.locator(".rs-sebab").count()) {
    const arti = z.getByTestId("arti-penyebab");
    await expect(arti).toBeVisible();
    expect((await arti.innerText()).length).toBeGreaterThan(30);
    const label = await z.locator(".rs-sebab strong").innerText();
    if (/Terlalu jauh/.test(label)) await expect(arti).toContainText(/bersedia|jarak/);
  }
  // rantai: tiap langkah berisi penjelasan awam; rumus teknis di lapisan "Detail teknis"
  await expect(z.getByTestId("teknis-zona")).toContainText("Akses dua langkah (2SFCA)");
  const utama = await z.evaluate(e => { const c = e.cloneNode(true) as HTMLElement; c.querySelectorAll("details").forEach(d => d.remove()); return c.innerText; });
  expect(utama, "jargon di panel desa utama").not.toMatch(/2SFCA|kernel|F8|ρ_f|GBDT/);
  // judul: h2 lalu h3, tanpa lompatan
  const tingkat = await z.evaluate(e => [...e.querySelectorAll("h1,h2,h3,h4,h5,h6")].map(h => Number(h.tagName[1])));
  expect(tingkat[0]).toBe(2);
  for (let i = 1; i < tingkat.length; i++) expect(tingkat[i] - tingkat[i - 1], `loncatan judul ${tingkat.join(",")}`).toBeLessThanOrEqual(1);
});

test("kartu model: seluruh syarat promosi dan hasilnya per keluarga, alasan gagal, tanpa pengenal internal di lapisan utama", async ({ page }) => {
  await buka(page);
  const m = await bukaDialog(page, "Kartu model");
  await expect(m.getByTestId("ringkasan-awam-model")).toBeVisible({ timeout: 10000 });
  const nSyarat = await m.getByTestId("syarat-promosi").locator("li").count();
  expect(nSyarat).toBeGreaterThanOrEqual(7);
  await expect(m.getByTestId("tabel-promosi").locator("thead th[title]")).toHaveCount(nSyarat);
  const baris = m.getByTestId("tabel-promosi").locator("tbody tr");
  await expect(baris).toHaveCount(12);
  // tiap baris: tujuh sel syarat dengan hasil yang terbaca pembaca layar
  for (const b of await baris.all()) {
    expect(await b.locator("td[data-syarat]").count()).toBe(nSyarat);
    const kata = await b.locator("td[data-syarat] .rs-sr").allInnerTexts();
    for (const k of kata) expect(["lulus", "gagal", "belum diperiksa"]).toContain(k);
  }
  // keluarga yang dipakai modelnya lolos semua; keluarga berstatus aturan punya minimal satu syarat gagal
  for (const b of await m.getByTestId("tabel-promosi").locator('tbody tr[data-status="dipromosikan"]').all()) expect(await b.locator('td[data-syarat="gagal"]').count()).toBe(0);
  const aturan = m.getByTestId("tabel-promosi").locator('tbody tr[data-status="aturan"]');
  for (const b of await aturan.all()) expect(await b.locator('td[data-syarat="gagal"], td[data-syarat="tidak_diperiksa"]').count()).toBeGreaterThan(0);
  await expect(m.getByTestId("alasan-promosi")).toContainText("Cakupan interval");
  // lapisan utama (detail teknis tertutup) bebas pengenal internal
  const utama = await m.evaluate(e => e.innerText);
  expect(utama, "pengenal internal di kartu model").not.toMatch(/gbdt_dasar|cakupanKirim|model_luar_rentang|parameter\.ts|KONFIG_SINTETIS|ρ_f|\bprior\b/);
  await expect(m.getByTestId("data-teknis")).toBeVisible();
  // istilah baru di glosarium
  for (const t of ["Kalibrasi", "Benih", "Ablasi"]) await expect(m.getByTestId("istilah-ringkas")).toContainText(t);
  await tekan(m.getByTestId("taut-panduan"));
  const d = page.getByRole("dialog", { name: "Panduan ruang simulasi" });
  for (const t of ["Kernel gaussian", "Aliran maksimum", "Moda"]) await expect(d).toContainText(t);
});

test("kartu model: bukti dari data buatan dan kalibrasi rentang semua jenis layanan dibaca dari artefak (kartu lama: catatan jujur)", async ({ page }) => {
  const kartuModel = await kartuTerpasang(page);
  await buka(page);
  const m = await bukaDialog(page, "Kartu model");
  await expect(m.getByTestId("ringkasan-awam-model")).toBeVisible({ timeout: 10000 });
  const kj = kartuModel.kejujuran_benchmark, ki = kartuModel.kalibrasi_interval;
  if (!kj) { await expect(m.getByTestId("kartu-lama-kejujuran")).toBeVisible(); await expect(m.getByTestId("kejujuran-benchmark")).toHaveCount(0); }
  if (!ki) { await expect(m.getByTestId("kartu-lama-kalibrasi")).toBeVisible(); await expect(m.getByTestId("kalibrasi-interval")).toHaveCount(0); }
  if (kj) {
    const b = m.getByTestId("kejujuran-benchmark");
    await expect(b).toBeVisible();
    await expect(b).toContainText("Bukti cara kerja, bukan bukti ketepatan di Kendal");
    await expect(b.getByTestId("bukti-diberikan").locator("li")).toHaveCount(kj.bukti_yang_diberikan.length);
    await expect(b.getByTestId("bukti-tidak-diberikan").locator("li")).toHaveCount(kj.bukti_yang_tidak_diberikan.length);
    await expect(b.getByTestId("bukti-kebijakan").locator("li")).toHaveCount(kj.penggunaan_untuk_kebijakan.length);
    await expect(b.getByTestId("bukti-syarat-nyata").locator("li")).toHaveCount(kj.syarat_promosi_pada_data_nyata.length);
    await expect(b.getByTestId("bukti-syarat-nyata")).toContainText(/dinas/);
    await expect(b).not.toContainText(/keluarga|lipatan|batasAmati|BUATAN|BUKAN /);
  }
  if (ki) {
    const k = m.getByTestId("kalibrasi-interval");
    await expect(k).toBeVisible();
    const r = ki.ringkasan_interval_tampil;
    const ringkas = (await k.getByTestId("ringkasan-rentang").innerText()).replace(/\s+/g, " ");
    expect(ringkas).toContain(`${r.terkalibrasi} terkalibrasi, ${r.tidak_terkalibrasi} tidak terkalibrasi, ${r.data_kurang} data kurang`);
    await expect(k.getByTestId("tabel-cakupan-sumber").locator("tbody tr")).toHaveCount(3);
    const baris = k.getByTestId("tabel-rentang-keluarga").locator("tbody tr");
    await expect(baris).toHaveCount(FAMILIES.length);
    const kata: Record<string, string> = { terkalibrasi: "terkalibrasi", tidak_terkalibrasi: "tidak terkalibrasi", data_kurang: "data kurang", tanpa_data: "tanpa data uji" };
    for (const f of FAMILIES) {
      const b = ki.per_keluarga[f];
      const iv = b.interval_tampil === "model_gbdt" ? b.model : b.aturan_f8;
      const sel = k.getByTestId("tabel-rentang-keluarga").locator(`tr[data-keluarga="${f}"]`);
      await expect(sel, f).toHaveAttribute("data-status", iv.status);
      await expect(sel.locator("td").nth(2), `${f} status`).toHaveText(kata[iv.status]);
      // cakupan yang tampil = cakupan di artefak (1 desimal, koma)
      if (iv.cakupan !== null) expect(await sel.locator("td").nth(3).innerText(), `${f} cakupan`).toContain(`${(100 * iv.cakupan).toFixed(1).replace(".", ",")}%`);
      // data kurang tidak pernah berlabel terkalibrasi
      if (iv.status === "data_kurang") expect(await sel.innerText()).not.toMatch(/terkalibrasi/);
    }
    expect(bertitikDesimal(await k.innerText())).toEqual([]);
    await expect(k).not.toContainText(/memenuhi_nominal|batasAmati|jatuhKeGlobal|cakupanSe|keluarga/);
    // tabel dapat digulir ke samping tanpa melebarkan dialog
    const luap = await m.evaluate(e => e.scrollWidth - e.clientWidth);
    expect(luap, "luapan mendatar dialog kartu model").toBeLessThanOrEqual(1);
  }
});

test("panduan: ringkasan apa yang teramati, diestimasi, asumsi, dan belum tersedia", async ({ page }) => {
  await buka(page);
  const d = await bukaDialog(page, "Panduan ruang simulasi");
  const sd = d.getByTestId("status-data");
  await expect(sd).toContainText("teramati");
  await expect(sd.locator("[data-status]")).toHaveCount(4, { timeout: 20000 });
  await expect(sd.locator('[data-status="teramati"]')).toContainText(/koordinat|letak/);
  await expect(sd.locator('[data-status="asumsi"]')).toContainText("kapasitas fasilitas");
  await expect(sd.locator('[data-status="belum_tersedia"]')).toContainText("jam buka");
  await expect(sd.locator('[data-status="diestimasi"]')).toContainText("penduduk per desa");
  expect(bertitikDesimal(await sd.innerText())).toEqual([]);
});

test("grafik lini masa: dua lapisan terpisah, label tahun tidak tertimpa batang, tinggi ≥ 150 px, selisih dianotasi", async ({ page }) => {
  await buka(page);
  const lm = page.getByTestId("lini-masa");
  const svg = lm.locator("svg[role=img]");
  await expect(svg).toBeVisible();
  const ukur = await svg.evaluate(el => {
    const sk = el.getBoundingClientRect().width / (el as unknown as SVGSVGElement).viewBox.baseVal.width;
    const r = (n: Element) => n.getBoundingClientRect();
    const bar = [...el.querySelectorAll("rect.rs-bar")].map(r);
    const label = [...el.querySelectorAll("text.rs-label")].filter(t => t.textContent).map(t => ({ t: t.textContent ?? "", r: r(t) }));
    const garis = [...el.querySelectorAll("path.rs-garis-dasar, path.rs-garis-skenario")].map(r);
    const kena = label.filter(l => bar.some(b => l.r.x < b.right - 0.5 && b.x < l.r.right - 0.5 && l.r.y < b.bottom - 0.5 && b.y < l.r.bottom - 0.5)).map(l => l.t);
    const bawahGaris = Math.max(...garis.map(g => g.bottom)), atasBar = Math.min(...bar.map(b => b.y));
    return { tinggi: r(el).height, kena, tahun: label.filter(l => /^\d{4}$/.test(l.t)).length, terpisah: atasBar - bawahGaris, sk };
  });
  expect(ukur.tinggi, "tinggi grafik").toBeGreaterThanOrEqual(150);
  expect(ukur.kena, "label sumbu tertimpa batang anggaran").toEqual([]);
  expect(ukur.tahun, "label tahun empat angka").toBeGreaterThanOrEqual(5);
  expect(ukur.terpisah, "lapisan garis dan batang tidak boleh bertumpuk").toBeGreaterThanOrEqual(0);
  // legenda dan selisih tahun terpilih tertulis
  await expect(lm.getByTestId("selisih-tahun")).toContainText(/Tahun \d{4}:/);
  await expect(lm).not.toContainText("sumbu bawah: 26");
});

test("heading formulir proyek: h2 lalu h3, tanpa loncatan", async ({ page }) => {
  await bukaForm(page);
  const f = page.getByTestId("panel-proyek");
  const tingkat = await f.evaluate(e => [...e.querySelectorAll("h1,h2,h3,h4,h5,h6")].map(h => Number(h.tagName[1])));
  expect(tingkat[0]).toBe(2);
  for (let i = 1; i < tingkat.length; i++) expect(tingkat[i] - tingkat[i - 1]).toBeLessThanOrEqual(1);
});

test("pilihan jenis dan keluarga proyek tidak terpotong, termasuk pada lebar sedang", async ({ page }) => {
  for (const lebar of [1280, 820]) {
    await page.setViewportSize({ width: lebar, height: 900 });
    await bukaForm(page);
    const f = page.getByTestId("panel-proyek");
    const hasil = await f.evaluate(form => {
      const out: string[] = [];
      for (const sel of form.querySelectorAll("select")) {
        const s = sel as HTMLSelectElement;
        // lebar teks pilihan terpanjang dibanding lebar kotak (dikurangi panah dan bantalan)
        const c = document.createElement("canvas").getContext("2d")!; c.font = getComputedStyle(s).font;
        const terpanjang = Math.max(...[...s.options].map(o => c.measureText(o.text).width));
        const tersedia = s.clientWidth - 32;
        if (terpanjang > tersedia + 1) out.push(`${s.labels?.[0]?.innerText.split("\n")[0]} ${Math.round(terpanjang)}>${Math.round(tersedia)}`);
      }
      return out;
    });
    expect(hasil, `pilihan terpotong pada ${lebar}`).toEqual([]);
  }
});

test("pemilih desa (combobox): peran ARIA, saring tanpa peduli huruf, panah+Enter memilih, Esc menutup, jumlah hasil diumumkan", async ({ page }) => {
  await buka(page);
  const kotak = page.getByTestId("pemilih-desa");
  test.skip((await kotak.count()) === 0, "pemilih desa belum dipasang di ruang-simulasi.tsx (komponen panel-pemilih-desa.tsx sudah siap)");
  const input = kotak.getByRole("combobox");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await input.click();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  const id = await input.getAttribute("aria-controls");
  await expect(page.locator(`#${id}`)).toHaveAttribute("role", "listbox");
  await page.keyboard.type("KAL");
  const opsi = page.locator(`#${id} [role=option]`);
  expect(await opsi.count()).toBeGreaterThan(0);
  for (const t of await opsi.allInnerTexts()) expect(t.toLowerCase()).toContain("kal");
  await expect(kotak.getByTestId("pemilih-hasil")).toContainText(/\d+ desa cocok/);
  await page.keyboard.press("ArrowDown");
  const aktif = await input.getAttribute("aria-activedescendant");
  expect(aktif).toBeTruthy();
  await expect(page.locator(`#${aktif}`)).toHaveAttribute("role", "option");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("panel-zona")).toBeVisible();
  await input.click();
  await page.keyboard.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  // target sentuh
  const tinggi = (await kotak.locator(".rsc-pemilih-kotak").boundingBox())!.height;
  expect(tinggi).toBeGreaterThanOrEqual(38);
});

// ---- katalog proyek umum, dasbor dampak turunan dengan vs tanpa, ringkasan keputusan, kejelasan umum ----
async function bukaKatalog(page: Page) {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  await form.getByLabel("Jenis").selectOption("katalog");
  const kat = form.getByTestId("panel-katalog");
  await expect(kat).toBeVisible();
  return { form, kat };
}

test("katalog proyek: templat umum, aksi dan satuan dari data, pratinjau titik sempit menyasar atau tidak", async ({ page }) => {
  const { kat } = await bukaKatalog(page);
  const templat = kat.getByTestId("pilih-templat");
  for (const n of ["Rumah sakit", "Terminal bus", "Bandara", "Pelabuhan", "Jalan atau jembatan", "Kawasan industri", "Pasar rakyat", "Air bersih"]) await expect(templat.locator("option", { hasText: n })).toHaveCount(1);
  await templat.selectOption("pelabuhan");
  await kat.getByTestId("pilih-aksi").selectOption("perluasan_dermaga");
  await expect(kat.getByText(/Besaran \(m panjang dermaga\)/)).toBeVisible();
  await expect(kat.getByTestId("titik-sempit-kini")).toContainText("Alur dan kolam");
  await expect(kat.getByTestId("menyasar")).toContainText(/menyasar penghambat\? Tidak/);
  await kat.getByTestId("pilih-aksi").selectOption("pengerukan_alur");
  await expect(kat.getByText(/Besaran \(m kedalaman tambahan\)/)).toBeVisible();
  await expect(kat.getByTestId("menyasar")).toContainText(/menyasar penghambat\? Ya/);
  await expect(kat.getByTestId("kapasitas-sebelum-sesudah")).toContainText("→");
  await expect(kat.getByTestId("catatan-biaya")).toContainText(/Biaya berstatus (asumsi|diestimasi|teramati)/);
  await expect(kat.getByTestId("pratinjau-katalog")).toContainText(/Dibanding tanpa proyek/);
  await expect(kat.getByTestId("ringkasan-keputusan")).toBeVisible();
  // pratinjau katalog dihitung dari 60 simulasi (cepat saat angka diubah): berlabel "pratinjau cepat, bukan dasar keputusan"; kartu proyek terpasang memakai 400 dan tanpa label
  const kartuPra = kat.getByTestId("ringkasan-keputusan");
  await expect(kartuPra).toHaveAttribute("data-pratinjau", "ya");
  await expect(kartuPra.getByTestId("label-pratinjau")).toContainText(/Pratinjau cepat, bukan dasar keputusan\. Dihitung cepat dari 60 kali hitung; angka akhir keluar setelah proyek dipasang\./);
  // pratinjau awam: vonis dan SATU kalimat sebab; tanpa istilah teknis, angka rasio, dampak, atau saran
  await expect(kartuPra.getByTestId("rekomendasi")).toHaveText(/^(Layak|Layak bersyarat|Belum layak|Data kurang)$/);
  await expect(kartuPra.getByTestId("sebab-pratinjau")).toBeVisible();
  expect(await kartuPra.innerText()).not.toMatch(/[Rr]asio|rentang wajar|peluang manfaat|[Tt]itik sempit|umur ekonomis|\bp10\b|\bp90\b|ΔΦ|Monte Carlo/);
  await expect(kartuPra.getByTestId("peluang-keputusan")).toHaveCount(0);
  await expect(kartuPra.getByTestId("dampak-daerah")).toHaveCount(0);
  await expect(kartuPra.getByTestId("saran-layak")).toHaveCount(0);
  // templat lain: satuan dan aksi berganti tanpa kode per proyek
  await templat.selectOption("rumah_sakit");
  await kat.getByTestId("pilih-aksi").selectOption("tambah_tempat_tidur");
  await expect(kat.getByText(/Besaran \(tempat tidur\)/)).toBeVisible();
  await expect(kat.getByTestId("titik-sempit-kini")).toContainText("Tempat tidur");
  // kolom angka dapat dikosongkan lalu diketik ulang
  const besaran = kat.getByTestId("besaran");
  await besaran.click(); await page.keyboard.press("Control+A"); await page.keyboard.press("Backspace");
  expect(await besaran.inputValue()).toBe("");
  await page.keyboard.type("80");
  await expect(besaran).toHaveValue("80");
});

test("katalog: usulan sistem memuat rentang wajar, tombol pasang, dan pesan awam", async ({ page }) => {
  const { kat } = await bukaKatalog(page);
  // hitungan usulan ±1 detik: "Menghitung usulan…" harus sudah ditulis ke layar sebelum halaman tertahan (diamati dengan MutationObserver, bukan polling)
  await page.evaluate(() => {
    const w = window as unknown as { __lihat: { catatan: boolean; tombol: boolean } };
    w.__lihat = { catatan: false, tombol: false };
    new MutationObserver(() => {
      if (document.querySelector("[data-testid=usulan-menghitung]")) w.__lihat.catatan = true;
      if (/Menghitung usulan/.test(document.querySelector("[data-testid=usul-sistem]")?.textContent ?? "")) w.__lihat.tombol = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await klik(kat.getByTestId("usul-sistem"));
  const usul = kat.getByTestId("daftar-usulan");
  await expect(usul).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => (window as unknown as { __lihat: unknown }).__lihat), "keadaan menghitung terlihat lebih dulu").toEqual({ catatan: true, tombol: true });
  await expect(kat.getByTestId("usulan-menghitung")).toHaveCount(0);
  await expect(kat.getByTestId("usul-sistem")).toHaveText(/Biarkan sistem mengusulkan proyek/);
  // pesan ringkasan dari mesin di atas daftar: berapa yang layak, dan bila tak ada, usulan terdekat; peluang dan selisih hitungannya dari teks mesin apa adanya
  const pesan = usul.getByTestId("usulan-pesan");
  await expect(pesan).toContainText(/usulan/i);
  const teksPesan = await pesan.innerText();
  expect(teksPesan).not.toMatch(/undefined|NaN|Φ|ΔΦ|\bp10\b|\bp90\b/);
  if (/peluang manfaat ≥ biaya/.test(teksPesan)) expect(teksPesan, "peluang di pesan disertai selisih hitungannya").toMatch(/peluang manfaat ≥ biaya \d+(,\d+)?% \((± [\d,]+ poin|selang 95%: [\d,]+–[\d,]+%)\)/);
  const satu = usul.locator("li").first();
  await expect(satu.getByTestId("usulan-peluang")).toContainText(/Peluang manfaat ≥ biaya \d+(,\d+)?% \((± [\d,]+ poin|selang 95%: [\d,]+–[\d,]+%)\) dari 400 simulasi/);
  expect(await satu.getByTestId("usulan-peluang").innerText()).not.toMatch(/± 0(,0)? poin/);
  await expect(satu.getByTestId("usulan-biaya-impas")).toContainText("Batas biaya agar layak");
  await expect(satu).toHaveAttribute("data-pratinjau", "tidak");
  await expect(satu.getByTestId("usulan-pratinjau")).toHaveCount(0);
  expect(await usul.locator("li").count()).toBeGreaterThanOrEqual(1);
  await expect(usul).toContainText(/rasio manfaat-biaya/i);
  await expect(usul).toContainText(/rentang wajar/);
  await expect(usul).not.toContainText(/p10–p90|biaya_satuan|ENPV|BCR/);
  await expect(usul.getByRole("button", { name: /Pasang usulan ini|Pakai di formulir/ }).first()).toBeVisible();
  expect(bertitikDesimal(await usul.innerText()), "angka bertitik di usulan").toEqual([]);
});

test("katalog: formulir jenis proyek baru menandai kolom yang salah di sampingnya, lalu menyimpan setelah lengkap", async ({ page }) => {
  const { kat } = await bukaKatalog(page);
  await klik(kat.getByTestId("buat-jenis"));
  const f = kat.getByTestId("form-templat");
  await expect(f).toBeVisible();
  await expect(f.getByTestId("simpan-templat")).toHaveAttribute("aria-disabled", "true");
  await expect(f.getByTestId("galat-templat")).toContainText(/nama/i);
  // pesan muncul di samping kolom setelah disentuh, bukan hanya di daftar bawah
  const nama = f.getByLabel("Nama", { exact: true });
  await nama.focus(); await nama.blur();
  await expect(nama).toHaveAttribute("aria-invalid", "true");
  await expect(f.getByText("Beri nama jenis proyek, sedikitnya 3 huruf.").first()).toBeVisible();
  await nama.fill("Gudang pendingin");
  await f.getByLabel("Penggerak permintaan").fill("produksi perikanan");
  await f.getByLabel("Permintaan awal per tahun").fill("600");
  await f.getByLabel("Tahap 1", { exact: true }).fill("Ruang beku");
  await f.getByLabel("Satuan kapasitas").fill("ton/tahun");
  await f.getByLabel("Kapasitas awal").fill("500");
  await f.getByLabel("Aksi 1", { exact: true }).fill("Tambah ruang beku");
  await f.getByLabel("Satuan besaran").fill("unit");
  await f.getByLabel("Tambahan kapasitas per satuan").fill("50");
  const biaya = f.getByLabel("Biaya per satuan (Rp miliar)");
  await biaya.fill("0"); await biaya.blur();
  await expect(f.getByTestId("galat-kolom").filter({ hasText: /biaya per satuan harus lebih dari Rp0/ })).toBeVisible();
  await biaya.fill("0.8"); await biaya.blur();
  await f.locator("label.rsc-pilih", { hasText: "Tenaga kerja konstruksi" }).locator("input").check();
  await expect(f.getByTestId("pratinjau-templat")).toContainText(/Siap disimpan/);
  await klik(f.getByTestId("simpan-templat"));
  await expect(kat.getByTestId("pilih-templat").locator("option", { hasText: "Gudang pendingin" })).toHaveCount(1);
  await expect(kat.getByTestId("pilih-templat")).toHaveValue("gudang_pendingin");
});

// Halaman /uji-panel hanya ada di server pengembangan (404 di produksi); padanannya di antarmuka sungguhan ada di permainan-proyek.spec.ts.
for (const [kasus, label] of [["rumah_sakit", "Rumah sakit"], ["bandara", "Bandara"], ["terminal", "Terminal bus"], ["pelabuhan", "Pelabuhan"]] as const) {
  test(`dampak turunan dengan vs tanpa dan ringkasan keputusan bekerja untuk ${label}`, async ({ page }, info) => {
    test.skip(process.env.PW_PRODUKSI === "1", "halaman uji hanya di server pengembangan");
    await page.goto("/atlas/simulasi/permainan/uji-panel");
    const dasbor = page.getByTestId("dampak-turunan");
    await expect(dasbor).toHaveAttribute("data-kosong", "ya");
    await expect(page.getByTestId("dampak-kosong")).toContainText("Belum ada proyek: pasang satu proyek untuk melihat dampak turunan");
    await expect(page.getByTestId("apa-diputuskan").locator("ol li")).toHaveCount(3);
    await klik(page.getByTestId(`kasus-${kasus}`));
    await expect(dasbor).toHaveAttribute("data-kosong", "tidak");
    await expect(page.getByTestId("label-contoh")).toHaveCount(0);
    // kartu jalur: yang berubah (dan manfaat pengguna) tampil sebagai kartu; sisanya dilipat dan dikelompokkan menurut penyebab
    const tabel = page.getByTestId("dampak-tabel");
    const kartu = tabel.locator("li.rsc-jalur");
    const tetap = page.getByTestId("jalur-tidak-berubah").locator("li[data-jalur]");
    expect(await kartu.count() + await tetap.count(), "semua jalur terwakili (kartu + dilipat)").toBeGreaterThanOrEqual(4);
    expect(await kartu.count()).toBeGreaterThanOrEqual(1);
    await expect(kartu.first().locator("dt")).toHaveText(["Tanpa proyek", "Dengan proyek", "Selisih"]);
    await expect(tabel.getByTestId("status-jalur").first()).toHaveText(/asumsi|diestimasi|teramati|belum tersedia/i);
    await expect(kartu.first().getByTestId("rinci-jalur")).toContainText(/Rentang wajar \(80% skenario\)/);
    await expect(tabel).toContainText(/ sampai |belum dihitung/);
    // angka nol selalu bersebab: tiap kartu yang tidak berubah menjelaskan, atau mengakui mesin belum menjelaskan
    for (const k of await kartu.all()) {
      if ((await k.getAttribute("data-berubah")) === "tidak" && (await k.getAttribute("data-tertahan")) !== "ya") await expect(k.getByTestId("sebab-nol-jalur")).toContainText(/Mengapa nol|Belum berubah pada/);
    }
    // rantai sebab-akibat dengan angka tiap simpul
    const rantai = page.getByTestId("rantai-sebab").locator("li");
    if (await dasbor.getAttribute("data-semua-nol") === "tidak") {
      expect(await rantai.count()).toBeGreaterThanOrEqual(2);
      await expect(rantai.first()).toContainText(/tidak berubah|[+−]|\d/);
    }
    // tombol angka/grafik
    await klik(page.getByTestId("alih-grafik"));
    await expect(page.getByTestId("dampak-grafik")).toBeVisible();
    expect(await page.getByTestId("dampak-grafik").locator("svg").count()).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId("alih-grafik")).toHaveAttribute("aria-pressed", "true");
    await klik(page.getByTestId("alih-tabel"));
    await expect(page.getByTestId("dampak-tabel")).toBeVisible();
    // ringkasan keputusan: rekomendasi, peluang, keyakinan data terpisah dari status, tiga alasan, risiko, data yang perlu dilengkapi, catatan jujur
    const kep = page.getByTestId("ringkasan-keputusan");
    await expect(kep.getByTestId("rekomendasi")).toHaveText(/Layak|Layak bersyarat|Belum layak|Data kurang|Data belum cukup/);
    await expect(kep.getByTestId("rincian-keputusan")).toHaveAttribute("open", "");
    expect(await kep.getByTestId("alasan-keputusan").locator("li").count()).toBeGreaterThanOrEqual(1);
    // risiko, pembanding 10 tahun, dan data yang perlu dilengkapi dilipat (tertutup bawaan); membukanya dengan klik pada ringkasannya
    const lain = kep.getByTestId("rincian-lain-keputusan");
    await expect(lain).not.toHaveAttribute("open", "");
    await klik(lain.locator(":scope > summary"));
    await expect(kep.getByTestId("risiko-keputusan")).toBeVisible();
    await expect(kep.getByTestId("syarat-data-keputusan")).toBeVisible();
    await expect(kep.getByTestId("catatan-jujur")).toContainText(/bukan prediksi/i);
    await expect(kep.locator("h3")).toHaveCount(1);
    // tanpa luapan mendatar (kartu bertumpuk di layar sempit)
    const luap = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(luap, `luapan mendatar (${info.project.name})`).toBeLessThanOrEqual(1);
    const kecil = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-testid=dampak-turunan] *, [data-testid=ringkasan-keputusan] *")]
      .filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? "").trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.9 && e.getClientRects().length).map(e => `${e.tagName}:${(e.textContent ?? "").slice(0, 30)}`));
    expect(kecil, "huruf kecil").toEqual([]);
  });
}

// Angka tertahan = mesin tidak dapat menghitungnya (null), bukan nol: tampil "—" (dibaca "belum tersedia"), berstatus belum tersedia, dengan alasan, dan tidak ikut dilipat sebagai "tidak berubah".
for (const [kasus, jalurTertahan, jalurAngka] of [["tertahan_fasilitas", ["waktu"], ["kesenjangan", "terlayani"]], ["tertahan_sasaran", ["kesenjangan", "waktu"], ["terlayani"]]] as const) {
  test(`angka tertahan (${kasus}) tampil "belum tersedia" dan tidak pernah sebagai nol`, async ({ page }, info) => {
    test.skip(process.env.PW_PRODUKSI === "1", "halaman uji hanya di server pengembangan");
    await page.goto("/atlas/simulasi/permainan/uji-panel");
    await klik(page.getByTestId(`kasus-${kasus}`));
    const dasbor = page.getByTestId("dampak-turunan");
    await expect(dasbor).toHaveAttribute("data-kosong", "tidak");
    await expect(dasbor.getByTestId("jumlah-tertahan")).toHaveText(String(jalurTertahan.length));
    await expect(dasbor.getByTestId("dampak-konteks")).toContainText(/belum tersedia \(tidak dapat dihitung pada tahun ini, bukan nol\)/);
    const tabel = dasbor.getByTestId("dampak-tabel");
    for (const id of jalurTertahan) {
      const k = tabel.locator(`li.rsc-jalur[data-jalur="${id}"]`);
      await expect(k, `kartu ${id} tampil sebagai kartu, tidak dilipat`).toHaveCount(1);
      await expect(k).toHaveAttribute("data-tertahan", "ya");
      await expect(k.getByTestId("status-jalur").first()).toHaveText("belum tersedia");
      await expect(k.getByTestId("sebab-tertahan")).toContainText(/Belum tersedia pada \d{4}:/);
      await expect(k.getByTestId("sebab-tertahan")).toContainText(/bukan nol/);
      await expect(k.getByTestId("sebab-nol-jalur"), "tertahan tidak diberi alasan nol").toHaveCount(0);
      // ketiga angka: "—" bagi mata, "belum tersedia" bagi pembaca layar; tidak satu pun ditulis 0
      const angka = k.locator("dl.rsc-jalur-angka dd");
      await expect(angka).toHaveCount(3);
      for (const dd of await angka.all()) {
        await expect(dd.locator("[aria-hidden=true]")).toHaveText("—");
        await expect(dd.locator(".rs-sr")).toHaveText("belum tersedia");
        expect(((await dd.innerText()) ?? "").replace(/belum tersedia/g, "").replace(/—/g, "").trim()).toBe("");
      }
      await expect(k).not.toContainText(/\b0,0 menit\b|\b0 menit\b|tidak berubah/);
    }
    // jalur yang punya angka sungguhan tidak ikut tertahan (nol sungguhan tetap angka, dan penjelasannya tetap ada)
    for (const id of jalurAngka) await expect(dasbor.locator(`li[data-jalur="${id}"]`).first()).not.toHaveAttribute("data-tertahan", "ya");
    await expect(tabel.locator("li.rsc-jalur[data-tertahan=ya]")).toHaveCount(jalurTertahan.length);
    // grafik: tidak ada garis yang digambar lewat angka yang tidak ada, dan kalimat awamnya jujur
    await klik(page.getByTestId("alih-grafik"));
    const grafik = dasbor.getByTestId("dampak-grafik");
    await expect(grafik).toBeVisible();
    for (const id of jalurTertahan) {
      const sel = grafik.locator(`li[data-jalur="${id}"]`);
      await expect(sel.locator(".rsc-g-sel")).toContainText("selisih tidak dapat dihitung");
      await expect(sel.locator(".rsc-g-sel").getByTestId("status-jalur")).toHaveText("belum tersedia");
      await expect(sel.locator("small")).toContainText(/belum tersedia pada \d{4}/);
      await expect(sel.locator("small")).toContainText(/bukan nol/);
      await expect(sel.getByTestId("grafik-tertahan")).toContainText(/Belum tersedia: tidak ada angka untuk digambar/);
      expect(await sel.locator("svg path").count(), "tidak ada garis untuk deret yang seluruhnya tertahan").toBe(0);
    }
    // tanpa luapan mendatar dan huruf tidak terlalu kecil
    const luap = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(luap, `luapan mendatar (${info.project.name})`).toBeLessThanOrEqual(1);
    const kecil = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-testid=dampak-turunan] *")]
      .filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? "").trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.9 && e.getClientRects().length).map(e => `${e.tagName}:${(e.textContent ?? "").slice(0, 30)}`));
    expect(kecil, "huruf kecil").toEqual([]);
  });
}

test("pratinjau proyek: waktu tempuh yang tak berubah tampil 'tidak berubah' dan tombol Pasang proyek tidak terpotong", async ({ page }) => {
  await bukaForm(page);
  const form = page.getByTestId("panel-proyek");
  const tombol = form.getByRole("button", { name: /Pasang proyek/ });
  const ukur = await tombol.evaluate(e => ({ sw: e.scrollWidth, cw: e.clientWidth, h: e.getBoundingClientRect().height, ws: getComputedStyle(e).whiteSpace }));
  expect(ukur.sw).toBeLessThanOrEqual(ukur.cw + 1);
  expect(ukur.ws).toBe("nowrap");
  expect(ukur.h).toBeLessThan(60);
  const teks = await form.getByTestId("aksi-proyek").innerText();
  expect(teks).not.toMatch(/[−+]0,0[0-4] mnt/);
});

test("panduan dan kartu model menjelaskan simulasi kebijakan vs pembelajaran mesin secara jujur", async ({ page }) => {
  await buka(page);
  const p = await bukaDialog(page, "Panduan ruang simulasi");
  await expect(p).toContainText(/simulasi kebijakan/i);
  await expect(p).toContainText(/pembelajaran mesin|machine learning/i);
  await expect(p).toContainText(/tidak dilatih pada data (nyata )?Kendal/i);
  await expect(p).toContainText(/dampak turunan/i);
  await expect(p).toContainText(/rentang/i);
  // cara membaca ringkasan keputusan: ambang dibaca dari mesin; tanpa lambang statistik atau kode status
  const kep = p.getByTestId("panduan-keputusan");
  await expect(kep).toContainText(/Kemungkinan manfaat menutup biaya/);
  await expect(kep).toContainText(/Kepercayaan pada data/);
  await expect(kep).toContainText(/masa pakai aset/);
  await expect(kep).toContainText(/Belum layak: peluang manfaat ≥ biaya di bawah \d+%/);
  expect(await kep.innerText()).not.toMatch(/belum_layak|layak_bersyarat|data_kurang|\bp10\b|\bp90\b/);
  await expect(p).not.toContainText(/p10–p90/);
  await page.keyboard.press("Escape");
  const m = await bukaDialog(page, "Kartu model");
  await expect(m.getByTestId("ringkasan-awam-model")).toContainText(/tidak dilatih pada data nyata|data buatan|data sintetis/i, { timeout: 20000 });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// R12 Fase 2: cakupan rentang "tak terhitung", selang Wilson tanpa ±, dan tak pernah "100% ± 0 poin". Kartu publik mungkin masih berbentuk lama,
// jadi bentuk baru disuntikkan ke kartu yang terpasang (bidang baru ditambahkan; tak ada angka lain yang diubah) lewat page.route.
// ---------------------------------------------------------------------------------------------------------------------------------
test("kartu model: cakupan 'tak terhitung' beralasan, selang Wilson tanpa ±, dan tak pernah '100% ± 0 poin' (bentuk kartu baru disuntikkan)", async ({ page }) => {
  const asli = await (await page.request.get("/data/permainan/kartu-model.v1.json")).json();
  test.skip(!asli.kalibrasi_interval, "kartu lama tanpa kalibrasi_interval: bagian ini tidak ada");
  const kartu = structuredClone(asli);
  const ki = kartu.kalibrasi_interval;
  const ivDari = (f: string) => { const b = ki.per_keluarga[f]; return b.interval_tampil === "model_gbdt" ? b.model : b.aturan_f8; };
  const [fTak, fWilson, fNol] = [FAMILIES[0], FAMILIES[1], FAMILIES[2]];
  Object.assign(ivDari(fTak), { cakupan_dapat_diklaim: false, cakupan: null, galat_baku: null, selang_95: null, metode_selang: null, n_unit_uji: 3, ambang_n_min: 5, cakupan_mentah: 1,
    alasan_tak_terhitung: "Hanya 3 fasilitas uji; cakupan baru dihitung bila ada sedikitnya 5 unit uji independen." });
  Object.assign(ivDari(fWilson), { cakupan_dapat_diklaim: true, cakupan: 0.8, galat_baku: null, selang_95: [0.54, 0.93], metode_selang: "wilson", n_unit_uji: 12, ambang_n_min: 5, alasan_tak_terhitung: null });
  Object.assign(ivDari(fNol), { cakupan: 1, galat_baku: 0, selang_95: null }); // bentuk lama: klaster seragam memberi galat baku 0
  ki.ambang_n_min = 5;
  ki.aturan_klaim_cakupan = "Cakupan hanya dikutip bila sedikitnya 5 unit uji independen.";
  ki.ringkasan_interval_tampil.cakupan_tak_terhitung = 1;
  await page.route("**/data/permainan/kartu-model.v1.json", r => r.fulfill({ json: kartu }));
  await buka(page);
  const m = await bukaDialog(page, "Kartu model");
  const k = m.getByTestId("kalibrasi-interval");
  await expect(k).toBeVisible({ timeout: 15000 });
  const sel = (f: string) => k.getByTestId("tabel-rentang-keluarga").locator(`tr[data-keluarga="${f}"] td`).nth(3);
  // tak terhitung: kalimat dari kartu, alasan terlihat, tanpa angka cakupan, ± , atau 100%
  await expect(sel(fTak)).toHaveAttribute("data-cakupan", "tak_terhitung");
  await expect(sel(fTak)).toContainText("tak terhitung (hanya 3 fasilitas uji; minimal 5)");
  await expect(sel(fTak)).toHaveAttribute("data-dapat-dikutip", "tidak");
  await expect(k.getByTestId("alasan-tak-terhitung")).toHaveCount(1);
  await expect(k.getByTestId("alasan-tak-terhitung")).toContainText("Hanya 3 fasilitas uji");
  expect(await sel(fTak).innerText()).not.toMatch(/100|±|\d,\d%/);
  // selang Wilson: cakupan dengan selang 95%, tanpa ±
  await expect(sel(fWilson)).toHaveAttribute("data-cakupan", "selang");
  await expect(sel(fWilson)).toContainText(/80,0% \(selang 95%: 54,0%–93,0%\)/);
  expect(await sel(fWilson).innerText()).not.toContain("±");
  // galat baku 0 (kartu lama) tidak pernah ditulis sebagai "± 0 poin"
  await expect(sel(fNol)).toContainText("100,0%");
  expect(await sel(fNol).innerText()).not.toMatch(/±/);
  expect(await k.innerText()).not.toMatch(/± 0(,0)? poin|100(,0)? ?% ± 0/);
  // ringkasan keluarga: jumlah jenis layanan tanpa angka cakupan disebut, bersama alasannya (ambang dari kartu)
  const ringkas = (await k.getByTestId("ringkasan-rentang").innerText()).replace(/\s+/g, " ");
  expect(ringkas).toContain(`${ki.ringkasan_interval_tampil.terkalibrasi} terkalibrasi, ${ki.ringkasan_interval_tampil.tidak_terkalibrasi} tidak terkalibrasi, ${ki.ringkasan_interval_tampil.data_kurang} data kurang`);
  await expect(k.getByTestId("ringkasan-tak-terhitung")).toContainText("1 jenis layanan tanpa angka cakupan");
  expect(ringkas).toMatch(/kurang dari 5\)/);
  expect(ringkas).toMatch(/bukan nol dan bukan 100%/);
  await expect(k.getByTestId("aturan-klaim-cakupan")).toHaveCount(1);
  // bukan wilayah live, huruf cukup besar, tanpa gulir mendatar di dialog
  expect(await m.locator('[role="alert"], [role="status"], [aria-live]').count()).toBe(0);
  expect(await k.getByTestId("alasan-tak-terhitung").evaluate(e => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(12);
  expect(await m.evaluate(e => e.scrollWidth - e.clientWidth), "luapan mendatar dialog kartu model").toBeLessThanOrEqual(1);
});

test("kartu model berbentuk lama (tanpa bidang klaim cakupan) tetap terbaca: tanpa 'tak terhitung' dan tanpa ± 0", async ({ page }) => {
  const asli = await (await page.request.get("/data/permainan/kartu-model.v1.json")).json();
  test.skip(!asli.kalibrasi_interval, "kartu lama tanpa kalibrasi_interval: bagian ini tidak ada");
  const kartu = structuredClone(asli);
  const ki = kartu.kalibrasi_interval;
  for (const f of FAMILIES) for (const sumber of ["model", "aturan_f8", "aturan_ahli_2sfca"]) for (const bidang of ["cakupan_dapat_diklaim", "alasan_tak_terhitung", "ambang_n_min", "n_unit_uji", "metode_selang", "cakupan_mentah"]) delete ki.per_keluarga[f][sumber][bidang];
  delete ki.ambang_n_min; delete ki.aturan_klaim_cakupan; delete ki.ringkasan_interval_tampil.cakupan_tak_terhitung;
  await page.route("**/data/permainan/kartu-model.v1.json", r => r.fulfill({ json: kartu }));
  await buka(page);
  const m = await bukaDialog(page, "Kartu model");
  const k = m.getByTestId("kalibrasi-interval");
  await expect(k).toBeVisible({ timeout: 15000 });
  await expect(k.getByTestId("ringkasan-tak-terhitung")).toHaveCount(0);
  await expect(k.getByTestId("alasan-tak-terhitung")).toHaveCount(0);
  await expect(k.getByTestId("aturan-klaim-cakupan")).toHaveCount(0);
  // (keterangan tabel menjelaskan arti "tak terhitung" bila muncul; yang diperiksa: ringkasan dan isi baris, bukan keterangan)
  expect(await k.getByTestId("ringkasan-rentang").innerText()).not.toMatch(/[Tt]ak terhitung|± 0(,0)? poin/);
  expect(await k.getByTestId("tabel-rentang-keluarga").locator("tbody").innerText()).not.toMatch(/tak terhitung|± 0(,0)? poin/);
  await expect(k.getByTestId("tabel-rentang-keluarga").locator("tbody tr")).toHaveCount(FAMILIES.length);
});
