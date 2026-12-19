import { expect, test, type Locator, type Page } from "@playwright/test";

// Ruang simulasi: pemasangan proyek dari katalog lewat antarmuka sungguhan (bukan halaman uji), keputusan dan dampak turunan sesudahnya,
// penolakan anggaran, templat kustom dari awal sampai terpasang, kontras, luapan, dan fokus papan ketik.
// Hanya memakai halaman utama sehingga juga berjalan pada server produksi (halaman /uji-panel hanya ada di server pengembangan).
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
  await expect(page.getByTestId("hud-kpi")).toBeVisible({ timeout: 60000 });
}
/** Klik lewat DOM: aman terhadap lapisan peta dan strip yang menutupi tombol pada tata letak sempit. */
const klik = (l: Locator) => l.evaluate(e => (e as HTMLElement).click());
async function aturAnggaran(page: Page, miliar: number) {
  const a = page.getByLabel(/^Anggaran (per tahun|\/th)/);
  await a.fill(String(miliar));
  await a.blur();
}
async function pilihDesa(page: Page) {
  if (!(await page.locator(".rs-tabel[open]").count())) await klik(page.locator(".rs-tabel summary"));
  await klik(page.locator(".rs-tabel tbody button").first());
  await expect(page.getByTestId("panel-zona")).toBeVisible();
}
async function bukaForm(page: Page) {
  // halaman yang sudah dimuat (dan mungkin sudah diatur anggarannya) tidak dimuat ulang: memuat ulang mengembalikan anggaran bawaan Rp20 miliar
  if (!(await page.getByTestId("hud-kpi").isVisible().catch(() => false))) await buka(page);
  await klik(page.getByRole("button", { name: "Kesehatan", exact: false }).first());
  await pilihDesa(page);
  await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  await expect(page.getByTestId("panel-proyek")).toBeVisible();
}
/** Membuka katalog di formulir proyek. Pada pemasangan kedua dan seterusnya (desa masih terpilih), formulir dibuka lagi dari panel desa. */
async function bukaKatalog(page: Page, pertama: boolean) {
  if (pertama) await bukaForm(page);
  else await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  const form = page.getByTestId("panel-proyek");
  await expect(form).toBeVisible();
  await form.getByLabel("Jenis").selectOption("katalog");
  const kat = form.getByTestId("panel-katalog");
  await expect(kat).toBeVisible();
  return { form, kat };
}
async function pilihAksi(kat: Locator, templat: string, aksi: string) {
  await kat.getByTestId("pilih-templat").selectOption(templat);
  await kat.getByTestId("pilih-aksi").selectOption(aksi);
  await expect(kat.getByTestId("pratinjau-katalog")).toBeVisible();
}
async function pasangKatalog(page: Page, templat: string, aksi: string, pertama: boolean) {
  const { kat } = await bukaKatalog(page, pertama);
  await pilihAksi(kat, templat, aksi);
  await klik(kat.getByTestId("pasang-katalog"));
  return kat;
}
/**
 * Pasang lalu tunggu hasilnya. Setelah pemasangan berhasil formulir dilepas (fokus pindah ke panel rincian), jadi keberhasilan dibaca dari portofolio yang bertambah;
 * penolakan tampil di formulir. Penolakan yang tak diharapkan menggagalkan uji dengan isi pesannya (bukan sekadar waktu habis).
 */
async function pasangDanTunggu(page: Page, templat: string, aksi: string, pertama: boolean) {
  const porto = page.getByTestId("portofolio").locator("li:not(.rs-interaksi)");
  const sebelum = await porto.count();
  const kat = await pasangKatalog(page, templat, aksi, pertama);
  const tolak = kat.getByTestId("tolak-katalog");
  await expect.poll(async () => (await porto.count()) > sebelum || (await tolak.count()) > 0, { message: "klik Pasang harus menambah portofolio atau menampilkan pesan penolakan", timeout: 60000, intervals: [500, 1000] }).toBe(true);
  if (await tolak.count()) throw new Error(`proyek ditolak: ${(await tolak.innerText()).replace(/\s+/g, " ")}`);
}
const REKOMENDASI = /^(Layak|Layak bersyarat|Belum layak|Data kurang|Data belum cukup)$/;

/** Ukuran huruf dan kontras per elemen teks (warna terhitung; lapisan tembus pandang ditumpuk di atas putih = kasus terburuk). */
async function auditTeks(page: Page, akar: string) {
  return page.evaluate(sel => {
    const parse = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
    const lum = (c: { r: number; g: number; b: number }) => { const f = (v: number) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); };
    const over = (t: ReturnType<typeof parse>, b: ReturnType<typeof parse>) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
    const bgDari = (el: Element) => { const l: ReturnType<typeof parse>[] = []; for (let e: Element | null = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) l.push(c); if (c.a >= 1) break; } let d = { r: 255, g: 255, b: 255, a: 1 }; for (let i = l.length - 1; i >= 0; i--) d = over(l[i], d); return d; };
    const kecil: string[] = [], kontras: string[] = []; let jumlah = 0;
    for (const root of document.querySelectorAll(sel)) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const lihat = new Set<Element>();
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement; if (!n.nodeValue?.trim() || !el || lihat.has(el)) continue; lihat.add(el);
        const r = el.getBoundingClientRect(); if (!r.width || !r.height || el.closest(".rs-sr, svg")) continue;
        const cs = getComputedStyle(el); if (cs.visibility === "hidden") continue;
        jumlah++;
        const ket = `${el.tagName}.${String(el.className).slice(0, 16)} "${n.nodeValue.trim().slice(0, 28)}"`;
        if (parseFloat(cs.fontSize) < 11.95) kecil.push(`${parseFloat(cs.fontSize).toFixed(1)}px ${ket}`);
        const bg = bgDari(el), fg = over(parse(cs.color), bg), a = lum(fg), b = lum(bg);
        const cr = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        if (cr < 4.5 && Number(cs.opacity) === 1) kontras.push(`${cr.toFixed(2)} ${ket}`);
      }
    }
    return { kecil, kontras, jumlah };
  }, akar);
}
const luapan = (page: Page) => page.evaluate(() => {
  const k = document.querySelector(".rs-kanan");
  return { halaman: document.documentElement.scrollWidth - document.documentElement.clientWidth, panel: k ? k.scrollWidth - k.clientWidth : 0 };
});

// ---------------------------------------------------------------------------------------------------------------------------------

test("katalog: tanpa proyek belum ada hasil; rumah sakit, terminal bus, dan bandara terpasang dengan kartu keputusan dan dampak turunan", async ({ page }) => {
  test.setTimeout(240000);
  await buka(page);
  await expect(page.getByTestId("hasil-proyek")).toHaveCount(0);
  await expect(page.getByText("Belum ada proyek. Pilih desa merah di peta lalu pasang proyek.")).toBeVisible();
  await aturAnggaran(page, 2000);
  const kasus = [["rumah_sakit", "tambah_tempat_tidur", "Rumah sakit: Tambah tempat tidur"], ["terminal_bus", "tambah_bay", "Terminal bus / penumpang: Tambah peron/bay"], ["bandara", "tambah_apron", "Bandara: Tambah apron/stand"]] as const;
  for (let i = 0; i < kasus.length; i++) {
    const [templat, aksi, nama] = kasus[i];
    await pasangDanTunggu(page, templat, aksi, i === 0);
    await expect(page.getByTestId("portofolio")).toContainText(nama, { timeout: 30000 });
    const hasil = page.getByTestId("hasil-proyek");
    await expect(hasil).toBeVisible();
    // keputusan: rekomendasi berlabel, rasio dengan rentang wajar, peluang, dan keyakinan data (terpisah dari status)
    const kep = hasil.getByTestId("ringkasan-keputusan");
    await expect(kep.getByTestId("rekomendasi")).toHaveText(REKOMENDASI);
    await expect(kep.getByTestId("rasio-mb")).toContainText(/kisaran wajar, mencakup 8 dari 10 kemungkinan/);
    await expect(kep.getByTestId("peluang-keputusan")).toContainText(/Kemungkinan manfaat menutup biaya: \d+(,\d+)?%/);
    await expect(kep.getByTestId("keyakinan-data")).toHaveText(/rendah|sedang|tinggi/);
    await expect(kep.getByTestId("catatan-jujur")).toContainText(/bukan prediksi/i);
    // dinilai selama umur ekonomis aset (dengan status umurnya), dan pembanding 10 tahun pertama diberi label "tidak dipakai untuk keputusan"
    await expect(kep.getByTestId("horizon-keputusan")).toContainText(/Dinilai selama \d+ tahun \((\d+ tahun sampai beroperasi ditambah )?masa pakai aset \d+ tahun, (asumsi|diestimasi|teramati|belum tersedia)\)/);
    // risiko, pembanding, dan data yang perlu dilengkapi tertutup bawaan; satu klik membukanya
    const lain = kep.getByTestId("rincian-lain-keputusan");
    await expect(lain).not.toHaveAttribute("open", "");
    await klik(lain.locator(":scope > summary"));
    await expect(kep.getByTestId("rasio-h10")).toBeVisible();
    await expect(kep.getByTestId("rasio-h10")).toContainText(/Pembanding cara lama .*Tidak dipakai untuk keputusan/);
    await expect(kep.getByTestId("risiko-keputusan")).toBeVisible();
    if (i === 0) {
      // istilah di kartu dapat dibuka dengan papan ketik; arti singkat tampil tepat sesudahnya
      const istilah = kep.getByTestId("peluang-keputusan").getByRole("button", { name: "Kemungkinan manfaat menutup biaya" });
      await istilah.focus();
      await page.keyboard.press("Enter");
      await expect(istilah).toHaveAttribute("aria-expanded", "true");
      await expect(kep.getByTestId("peluang-keputusan").getByRole("note")).toContainText(/Monte Carlo/);
      await page.keyboard.press("Enter");
      await expect(istilah).toHaveAttribute("aria-expanded", "false");
      // aturan keputusan: kalimat sehari-hari lebih dulu, teks mesin tanpa kode status dan lambang statistik
      const aturan = kep.getByTestId("aturan-keputusan");
      await klik(aturan.locator(":scope > summary"));
      await expect(aturan.getByTestId("aturan-awam")).toContainText(/Belum layak: peluang manfaat ≥ biaya di bawah \d+%/);
      await expect(aturan.getByTestId("aturan-awam")).toContainText(/Kepercayaan pada data dilaporkan terpisah/);
      expect(await aturan.getByTestId("aturan-teks").innerText()).not.toMatch(/belum_layak|layak_bersyarat|data_kurang|\bp90\b|\bp50\b/);
    }
    // jumlah desa terdampak dari mesin (bukan jumlah seluruh desa)
    await expect(hasil.getByText(/mengubah \d+ dari \d+ desa|\d+ dari \d+ desa berada dalam zona pengaruh/).first()).toBeVisible();
    // dampak turunan dengan proyek (bukan keadaan kosong)
    const dampak = hasil.getByTestId("dampak-turunan");
    await expect(dampak).toHaveAttribute("data-kosong", "tidak");
    await expect(dampak.getByTestId("dampak-konteks")).toContainText(/\d+ dari \d+ jalur berubah dibanding tanpa proyek/);
    expect(await dampak.getByTestId("status-jalur").count()).toBeGreaterThanOrEqual(1);
    // tidak ada tanda galat mesin yang bocor ke layar
    // daftar arti istilah (aturan keputusan) sengaja menyebut padanan teknis ("istilah teknisnya BCR"), jadi bagian itu tidak ikut diperiksa
    const teks = await hasil.evaluate(h => { const k = h.cloneNode(true) as HTMLElement; k.querySelectorAll("[data-testid=aturan-keputusan]").forEach(e => e.remove()); return k.textContent ?? ""; });
    expect(teks).not.toMatch(/undefined|NaN|\[object|biaya_satuan|ENPV|BCR/);
    if (i === 0) {
      // dasbor dengan vs tanpa: tahun dapat diganti, tampilan angka dan grafik dapat dialihkan
      await dampak.getByTestId("dampak-tahun").selectOption({ index: 0 });
      await expect(dampak.getByTestId("dampak-konteks")).toContainText(/pilihan Anda|sama dengan tahun di lini masa|akhir simulasi/);
      await klik(dampak.getByTestId("alih-grafik"));
      await expect(dampak.getByTestId("dampak-grafik")).toBeVisible();
      await expect(dampak.getByTestId("alih-grafik")).toHaveAttribute("aria-pressed", "true");
      await klik(dampak.getByTestId("alih-tabel"));
      await expect(dampak.getByTestId("dampak-tabel")).toBeVisible();
    }
  }
  // tiga proyek terpasang berurutan; tidak ada pesan "Terpasang" palsu tersisa dari penolakan
  await expect(page.getByTestId("portofolio").locator("li:not(.rs-interaksi)")).toHaveCount(3);
});

test("katalog: bagian proyek tidak menambah hasil dijelaskan per jalur (penyebab nol dari mesin, tanpa angka nol tanpa alasan)", async ({ page }) => {
  test.setTimeout(180000);
  await buka(page);
  await aturAnggaran(page, 2000);
  await pasangDanTunggu(page, "pelabuhan", "perluasan_dermaga", true);
  const hasil = page.getByTestId("hasil-proyek");
  await expect(hasil).toBeVisible({ timeout: 30000 });
  const dampak = hasil.getByTestId("dampak-turunan");
  // pelabuhan: titik sempit di alur, bukan dermaga; semua jalur turunan nol dan alasannya tertulis
  await expect(dampak).toHaveAttribute("data-semua-nol", "ya");
  await expect(dampak.getByTestId("dampak-semua-nol")).toContainText(/Tidak ada jalur yang berubah/);
  const kartuManfaat = dampak.locator('li[data-jalur="manfaat_pengguna"]');
  await expect(kartuManfaat).toHaveCount(1);
  await expect(kartuManfaat.getByTestId("sebab-nol-jalur")).toContainText(/Mengapa nol:.*titik sempit/s);
  // jalur tidak berubah dilipat, dikelompokkan menurut penyebab, dan tiap kelompok menyebut alasan atau mengakui tak ada penjelasan
  const tetap = dampak.getByTestId("jalur-tidak-berubah");
  await expect(tetap).toBeVisible();
  await klik(tetap.locator("summary"));
  const grup = tetap.getByTestId("grup-tetap");
  expect(await grup.count()).toBeGreaterThanOrEqual(1);
  await expect(grup.first()).toHaveAttribute("data-jenis", "sebab");
  for (const g of await grup.all()) {
    const teks = (await g.innerText()).trim();
    expect(teks, "kelompok memuat kalimat alasan").toMatch(/Mengapa nol:|Belum berubah pada|Nilainya sama dengan dan tanpa proyek/);
    expect(await g.locator("li").count()).toBeGreaterThanOrEqual(1);
  }
  // tidak ada kalimat bocoran internal pada alasan
  const semuaTeks = await dampak.innerText();
  expect(semuaTeks).not.toMatch(/kapasitas_tak_berubah|biaya_di_atas_alternatif|bergantung_kanal_nol|tanpa_penyebab|koefisien_nol/);
  // pesan di kartu keputusan dan alasan nol sama-sama menyebut tahap yang menjadi titik sempit
  await expect(hasil.getByTestId("titik-sempit")).toContainText(/Alur dan kolam/);
});

test("penolakan anggaran: pelabuhan bawaan ditolak dengan alasan tetap terlihat, tidak terpasang palsu, lalu Naikkan anggaran memasangnya", async ({ page }) => {
  test.setTimeout(180000);
  const kat = await pasangKatalog(page, "pelabuhan", "pengerukan_alur", true);
  const tolak = kat.getByTestId("tolak-katalog");
  await expect(tolak).toBeVisible();
  // kotak penolakan bukan wilayah live (U1: satu pengumuman tunggal); isinya tetap terlihat dan dibacakan lewat pengumuman
  await expect(tolak.getByTestId("teks-tolak")).toContainText("Proyek belum dapat dipasang");
  await expect(page.getByTestId("pengumuman")).toContainText("Proyek belum dapat dipasang");
  const alasan = tolak.getByTestId("alasan-tolak");
  await expect(alasan).toContainText(/Anggaran/);
  await expect(alasan).toContainText(/Rp[\d,.]+ (miliar|juta)/);
  expect(await alasan.locator("li").count()).toBeLessThanOrEqual(3);
  expect(await alasan.innerText(), "angka id-ID tanpa titik desimal").not.toMatch(/\d\.\d/);
  // tidak tampil sebagai terpasang, tidak masuk portofolio, tidak ada hasil proyek
  await expect(kat.getByTestId("status-pasang-katalog")).toHaveCount(0);
  await expect(page.getByTestId("hasil-proyek")).toHaveCount(0);
  await expect(page.getByText("Belum ada proyek. Pilih desa merah di peta lalu pasang proyek.")).toBeVisible();
  // pesan menetap (tidak hilang sendiri) dan seluruhnya terlihat
  await page.waitForTimeout(3500);
  await expect(tolak).toBeVisible();
  await expect(tolak).toBeInViewport();
  const potong = await tolak.evaluate(e => e.scrollHeight - e.clientHeight);
  expect(potong).toBeLessThanOrEqual(1);
  // tombol Pasang tetap dapat difokus dan dipakai (aria-disabled hanya untuk isian yang salah)
  await expect(kat.getByTestId("pasang-katalog")).not.toHaveAttribute("aria-disabled", "true");
  // solusi: Naikkan anggaran lalu pasang
  const naik = tolak.getByTestId("naikkan-anggaran");
  await expect(naik).toBeVisible();
  await expect(naik).toHaveText(/^Naikkan anggaran ke Rp[\d,.]+ miliar lalu pasang$/);
  const sebelum = Number((await page.getByLabel(/^Anggaran (per tahun|\/th)/).inputValue()).replace(",", "."));
  await klik(naik);
  await expect(page.getByTestId("portofolio")).toContainText("Pengerukan alur dan kolam", { timeout: 30000 });
  await expect(page.getByTestId("hasil-proyek")).toBeVisible();
  const sesudah = Number((await page.getByLabel(/^Anggaran (per tahun|\/th)/).inputValue()).replace(",", "."));
  expect(sesudah).toBeGreaterThan(sebelum);
  await expect(page.getByTestId("tolak-katalog")).toHaveCount(0);
  // keputusan tetap jujur: belum layak dan bukan "terpasang berhasil" tanpa hasil
  await expect(page.getByTestId("hasil-proyek").getByTestId("rekomendasi")).toHaveText(REKOMENDASI);
});

test("penolakan anggaran: mengubah isian menutup pesan lama; menutup pesan mengembalikan fokus ke tombol Pasang (bukan ke halaman)", async ({ page }) => {
  test.setTimeout(180000);
  const kat = await pasangKatalog(page, "pelabuhan", "pengerukan_alur", true);
  await expect(kat.getByTestId("tolak-katalog")).toBeVisible();
  await klik(kat.getByTestId("tutup-tolak"));
  await expect(kat.getByTestId("tolak-katalog")).toHaveCount(0);
  const fokus = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}:${a.getAttribute("data-testid") ?? ""}` : "kosong"; });
  expect(fokus, "fokus tidak jatuh ke body").not.toMatch(/^BODY/);
  // pasang lagi lalu ubah besaran: pesan lama hilang karena isian berbeda
  await klik(kat.getByTestId("pasang-katalog"));
  await expect(kat.getByTestId("tolak-katalog")).toBeVisible();
  const besaran = kat.getByTestId("besaran");
  await besaran.click(); await page.keyboard.press("Control+A"); await page.keyboard.type("2");
  await expect(kat.getByTestId("tolak-katalog")).toHaveCount(0);
});

test("katalog: isian yang salah ditandai di kolomnya, Pasang tidak dikirim, dan pesan bahasa awam", async ({ page }) => {
  test.setTimeout(120000);
  const { kat } = await bukaKatalog(page, true);
  await pilihAksi(kat, "rumah_sakit", "tambah_tempat_tidur");
  const biaya = kat.getByTestId("biaya-katalog");
  await biaya.click(); await page.keyboard.press("Control+A"); await page.keyboard.press("Backspace");
  await page.keyboard.type("0");
  await biaya.blur();
  await expect(kat.getByText(/Isi biaya lebih dari Rp0/)).toBeVisible();
  await expect(biaya).toHaveAttribute("aria-invalid", "true");
  await expect(kat.getByTestId("pasang-katalog")).toHaveAttribute("aria-disabled", "true");
  await expect(kat.getByTestId("bantu-pasang")).toContainText(/Perbaiki isian/);
  await klik(kat.getByTestId("pasang-katalog"));
  await expect(page.getByTestId("hasil-proyek")).toHaveCount(0);
  await expect(kat.getByTestId("tolak-katalog")).toHaveCount(0);
  // pratinjau tidak menampilkan angka dari isian salah
  await expect(kat.getByTestId("pratinjau-katalog")).toContainText(/Perbaiki isian/);
  // tahun mulai di luar horizon
  await biaya.click(); await page.keyboard.press("Control+A"); await page.keyboard.type("5");
  const mulai = kat.getByTestId("mulai-katalog");
  await mulai.click(); await page.keyboard.press("Control+A"); await page.keyboard.type("2099");
  await expect(mulai).toHaveAttribute("aria-invalid", "true");
  const pesanTahun = kat.getByText(/Isi tahun antara \d{4} dan \d{4}\./);
  await expect(pesanTahun, "tahun ditulis tanpa pemisah ribuan").toBeVisible();
  await expect(pesanTahun).not.toContainText("2.0");
  // setelah blur nilai dijepit ke rentang sah dan pesan hilang
  await mulai.blur();
  await expect(mulai).toHaveValue(/^20\d\d$/);
  await expect(kat.getByText(/Isi tahun antara/)).toHaveCount(0);
});

test("jalan atau jembatan: Pasang meminta ujung kedua di peta, lalu proyek terpasang setelah peta diketuk", async ({ page }) => {
  test.setTimeout(240000);
  await buka(page);
  await expect(page.locator("[data-wilayah-rendered]").first()).not.toHaveAttribute("data-wilayah-rendered", "0", { timeout: 90000 });
  await aturAnggaran(page, 2000);
  await pasangKatalog(page, "jalan_jembatan", "peningkatan_jalan", true);
  // formulir ditutup dan strip meminta ujung kedua; tidak ada klaim "terpasang"
  const strip = page.getByTestId("strip-titik");
  await expect(strip).toBeVisible({ timeout: 20000 });
  await expect(strip).toContainText(/ujung kedua ruas jalan/);
  await expect(page.getByTestId("portofolio")).toHaveCount(0);
  // ketuk titik peta yang tidak tertutup kontrol
  await page.evaluate(() => document.querySelector("[data-testid=rs-peta]")!.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(800);
  const titik = await page.evaluate(() => {
    const kanvas = document.querySelector("[data-testid=rs-peta] canvas") as HTMLCanvasElement;
    const r = kanvas.getBoundingClientRect();
    for (const [fx, fy] of [[0.5, 0.5], [0.45, 0.4], [0.55, 0.6], [0.4, 0.55], [0.6, 0.45]]) {
      const x = r.x + r.width * fx, y = r.y + r.height * fy;
      if (y > 0 && y < innerHeight && document.elementFromPoint(x, y) === kanvas) return { x, y };
    }
    return null;
  });
  expect(titik, "ada titik peta yang dapat diketuk").not.toBeNull();
  await page.mouse.click(titik!.x, titik!.y);
  await expect(page.getByTestId("portofolio")).toContainText("Jalan atau jembatan", { timeout: 30000 });
  await expect(page.getByTestId("hasil-proyek")).toBeVisible();
  await expect(page.getByTestId("hasil-proyek").getByTestId("rekomendasi")).toHaveText(REKOMENDASI);
});

test("templat kustom: dari formulir kosong, galat di kolomnya, simpan, pasang, lalu tetap ada setelah halaman dimuat ulang", async ({ page }) => {
  test.setTimeout(300000);
  await buka(page);
  await aturAnggaran(page, 500);
  const { kat } = await bukaKatalog(page, true);
  await klik(kat.getByTestId("buat-jenis"));
  const f = kat.getByTestId("form-templat");
  await expect(f).toBeVisible();
  // kosong: Simpan tidak aktif dan daftar yang masih perlu diisi tampil; menekan Simpan memindahkan fokus ke kolom pertama yang salah
  await expect(f.getByTestId("simpan-templat")).toHaveAttribute("aria-disabled", "true");
  await expect(f.getByTestId("galat-templat")).toContainText(/nama/i);
  await klik(f.getByTestId("simpan-templat"));
  await expect(f.getByRole("alert")).toContainText("Belum dapat disimpan");
  await expect(f.getByLabel("Nama", { exact: true })).toBeFocused();
  await expect(f.getByLabel("Nama", { exact: true })).toHaveAttribute("aria-invalid", "true");
  // isi kolom satu per satu dengan label tampak
  await f.getByLabel("Nama", { exact: true }).fill("Gudang pendingin");
  await f.getByLabel("Penggerak permintaan").fill("produksi perikanan");
  await f.getByLabel("Permintaan awal per tahun").fill("600");
  await f.getByLabel("Tahap 1", { exact: true }).fill("Ruang beku");
  await f.getByLabel("Satuan kapasitas").fill("ton/tahun");
  await f.getByLabel("Kapasitas awal").fill("500");
  await f.getByLabel("Aksi 1", { exact: true }).fill("Tambah ruang beku");
  await f.getByLabel("Satuan besaran").fill("unit");
  await f.getByLabel("Tambahan kapasitas per satuan").fill("50");
  // biaya per satuan nol ditolak di kolomnya, lalu diisi benar
  const biayaSatuan = f.getByLabel("Biaya per satuan (Rp miliar)");
  await biayaSatuan.fill("0"); await biayaSatuan.blur();
  await expect(f.getByTestId("galat-kolom").filter({ hasText: /biaya per satuan harus lebih dari Rp0/ })).toBeVisible();
  await biayaSatuan.fill("0.8"); await biayaSatuan.blur();
  await f.locator("label.rsc-pilih", { hasText: "Tenaga kerja konstruksi" }).locator("input").check();
  await expect(f.getByTestId("pratinjau-templat")).toContainText(/Siap disimpan/);
  await expect(f.getByTestId("simpan-templat")).not.toHaveAttribute("aria-disabled", "true");
  await klik(f.getByTestId("simpan-templat"));
  await expect(kat.getByTestId("pilih-templat").locator("option", { hasText: "Gudang pendingin" })).toHaveCount(1);
  await expect(kat.getByTestId("pilih-templat")).toHaveValue("gudang_pendingin");
  // pasang templat kustom: terpasang lewat jalur yang sama, ada keputusan dan dampak turunan
  await klik(kat.getByTestId("pasang-katalog"));
  await expect(page.getByTestId("portofolio")).toContainText("Gudang pendingin", { timeout: 30000 });
  const hasil = page.getByTestId("hasil-proyek");
  await expect(hasil.getByTestId("rekomendasi")).toHaveText(REKOMENDASI);
  await expect(hasil.getByTestId("dampak-turunan")).toHaveAttribute("data-kosong", "tidak");
  // templat kustom tersimpan di sesi peramban: ada lagi setelah memuat ulang
  await page.reload();
  await expect(page.getByTestId("hud-kpi")).toBeVisible({ timeout: 60000 });
  const { kat: kat2 } = await bukaKatalog(page, true);
  await expect(kat2.getByTestId("pilih-templat").locator("option", { hasText: "Gudang pendingin" })).toHaveCount(1);
});

test("kontras dan luapan: kartu keputusan, dampak turunan, dan katalog terbaca (≥ 4,5:1, huruf ≥ 12 px) tanpa gulir mendatar", async ({ page }) => {
  test.setTimeout(240000);
  const { kat } = await bukaKatalog(page, true);
  await pilihAksi(kat, "rumah_sakit", "tambah_tempat_tidur");
  // pratinjau: buka rincian dampak dan rincian keputusan agar ikut diaudit
  await klik(kat.getByTestId("dampak-pratinjau").locator(":scope > summary"));
  await kat.getByTestId("ringkasan-keputusan").evaluate(k => k.querySelectorAll("details").forEach(d => { d.open = true; }));
  await page.waitForTimeout(300);
  let h = await auditTeks(page, "[data-testid=panel-katalog]");
  expect(h.jumlah).toBeGreaterThan(30);
  expect(h.kecil, "huruf kecil: katalog").toEqual([]);
  expect(h.kontras, "kontras rendah: katalog").toEqual([]);
  let l = await luapan(page);
  expect(l.halaman, "luapan halaman (katalog)").toBeLessThanOrEqual(1);
  expect(l.panel, "luapan panel (katalog)").toBeLessThanOrEqual(1);
  // setelah dipasang
  await aturAnggaran(page, 2000);
  await klik(kat.getByTestId("pasang-katalog"));
  await expect(page.getByTestId("hasil-proyek").or(kat.getByTestId("tolak-katalog"))).toBeVisible({ timeout: 60000 });
  await expect(kat.getByTestId("tolak-katalog")).toHaveCount(0);
  // kartu hasil tampil dulu dengan teks "Menghitung hasil proyek…"; audit baru berarti setelah keputusan dan dampak selesai dihitung
  await expect(page.getByTestId("hasil-proyek").getByTestId("ringkasan-keputusan")).toBeVisible({ timeout: 90000 });
  await expect(page.getByTestId("hasil-proyek").getByTestId("dampak-turunan")).toBeVisible({ timeout: 90000 });
  for (const sel of ["[data-testid=hasil-proyek] details"]) await page.evaluate(s => document.querySelectorAll(s).forEach(e => ((e as HTMLDetailsElement).open = true)), sel);
  await page.waitForTimeout(300);
  h = await auditTeks(page, "[data-testid=hasil-proyek]");
  expect(h.jumlah).toBeGreaterThan(40);
  expect(h.kecil, "huruf kecil: hasil proyek").toEqual([]);
  expect(h.kontras, "kontras rendah: hasil proyek").toEqual([]);
  l = await luapan(page);
  expect(l.halaman, "luapan halaman (hasil)").toBeLessThanOrEqual(1);
  expect(l.panel, "luapan panel (hasil)").toBeLessThanOrEqual(1);
  // kartu jalur: nama, status data berlabel, tiga angka berlabel
  const kartu = page.getByTestId("dampak-tabel").locator("li.rsc-jalur").first();
  await expect(kartu.locator("dt")).toHaveText(["Tanpa proyek", "Dengan proyek", "Selisih"]);
  await expect(kartu.getByTestId("status-jalur")).toHaveText(/asumsi|diestimasi|teramati|belum tersedia/i);
});

test("formulir standar: anggaran tak cukup menampilkan tombol Naikkan anggaran; setelah dinaikkan Pasang proyek aktif, berfokus, dan memasang", async ({ page }) => {
  test.setTimeout(180000);
  await buka(page);
  await aturAnggaran(page, 3);
  await klik(page.getByRole("button", { name: "Kesehatan", exact: false }).first());
  await pilihDesa(page);
  await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  const form = page.getByTestId("panel-proyek");
  await expect(form.getByTestId("ringkas-tolak")).toBeVisible();
  const pasang = form.getByRole("button", { name: /^Pasang proyek$/ });
  await expect(pasang).toBeDisabled();
  const naik = form.getByTestId("naikkan-anggaran-form");
  await expect(naik).toHaveText(/^Naikkan anggaran ke Rp[\d,.]+ (miliar|juta)$/);
  await klik(naik);
  // tombol saran hilang, pesan penolakan hilang, dan fokus pindah ke Pasang proyek (bukan ke halaman)
  await expect(form.getByTestId("ringkas-tolak")).toHaveCount(0);
  await expect(pasang).toBeEnabled();
  await expect(pasang).toBeFocused();
  const nilai = Number((await page.getByLabel(/^Anggaran (per tahun|\/th)/).inputValue()).replace(",", "."));
  expect(nilai).toBeGreaterThan(3);
  await klik(pasang);
  await expect(page.getByTestId("hasil-proyek")).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId("hasil-proyek").getByTestId("rekomendasi")).toHaveText(REKOMENDASI);
});

test("fokus papan ketik: Tab dari Cari desa tidak jatuh ke halaman, tombol tahun di ujung tetap berfokus, Putar waktu bernama tetap, pengumuman tunggal", async ({ page }) => {
  test.setTimeout(180000);
  await buka(page);
  const input = page.getByTestId("cari-desa").getByRole("combobox");
  await input.click();
  await page.keyboard.type("ka");
  await expect(page.getByTestId("cari-desa").getByRole("listbox")).toBeVisible();
  // papan daftar tidak masuk urutan Tab; Tab berikutnya selalu mendarat di kontrol nyata
  const mendarat: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const a = await page.evaluate(() => { const e = document.activeElement; return e ? `${e.tagName}|${e.getAttribute("role") ?? ""}|${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 30)}` : "kosong"; });
    mendarat.push(a);
    expect(a, `Tab ke-${i + 1}`).not.toMatch(/^(BODY|HTML|kosong)/);
    expect(a, `Tab ke-${i + 1}: daftar desa tidak boleh masuk urutan Tab`).not.toMatch(/\|listbox\|/);
  }
  // tombol tahun: di ujung rentang memakai aria-disabled sehingga fokus tidak hilang
  const mundur = page.getByRole("button", { name: "Tahun sebelumnya" });
  const maju = page.getByRole("button", { name: "Tahun berikutnya" });
  const tahun = page.getByTestId("tahun-aktif");
  await page.getByLabel("Tahun simulasi").evaluate((e) => { const i = e as HTMLInputElement; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(i, i.min); i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); });
  await expect(mundur).toHaveAttribute("aria-disabled", "true");
  await mundur.focus();
  await page.keyboard.press("Enter");
  await expect(mundur).toBeFocused();
  await expect(tahun).toHaveText(/^\d{4}$/);
  const awal = await tahun.innerText();
  await maju.focus();
  const rentang = await page.getByLabel("Tahun simulasi").evaluate(e => ({ min: Number((e as HTMLInputElement).min), max: Number((e as HTMLInputElement).max) }));
  for (let i = 0; i < rentang.max - rentang.min + 2; i++) await page.keyboard.press("Enter");
  await expect(tahun).toHaveText(String(rentang.max));
  await expect(maju).toHaveAttribute("aria-disabled", "true");
  await expect(maju).toBeFocused();
  expect(awal).toBe(String(rentang.min));
  // Putar waktu: nama tetap dan keadaan lewat aria-pressed
  const putar = page.getByTestId("tombol-putar");
  await expect(putar).toHaveText(/Putar waktu/);
  await expect(putar).toHaveAttribute("aria-pressed", "false");
  await klik(putar);
  await expect(putar).toHaveAttribute("aria-pressed", "true");
  await expect(putar).toHaveText(/Putar waktu/);
  await klik(putar);
  await expect(putar).toHaveAttribute("aria-pressed", "false");
  // satu pengumuman pusat; lini masa dan panel zona tidak membuat wilayah live sendiri
  await expect(page.getByTestId("pengumuman")).toHaveCount(1);
  await klik(page.getByRole("button", { name: "Kesehatan", exact: false }).first());
  await pilihDesa(page);
  for (const id of ["lini-masa", "panel-zona"]) {
    expect(await page.getByTestId(id).locator("[aria-live], [role=status], [role=alert]").count(), `wilayah live di ${id}`).toBe(0);
  }
  // formulir proyek: tanpa peringatan sampai ada pelanggaran anggaran
  await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  const form = page.getByTestId("panel-proyek");
  await expect(form).toBeVisible();
  await expect(form.getByRole("alert")).toHaveCount(0);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// R12 Fase 2: dua cara menilai manfaat, selisih hitungan peluang, biaya impas, pesan pengusul; semua dari mesin dan terbaca awam.
// ---------------------------------------------------------------------------------------------------------------------------------
test("kartu keputusan: dua cara menilai manfaat dengan kalimat penjelas, selisih hitungan peluang, dan biaya impas (rumah sakit, pasar rakyat)", async ({ page }) => {
  test.setTimeout(300000);
  await buka(page);
  await aturAnggaran(page, 2000);
  const kasus = [["rumah_sakit", "tambah_tempat_tidur"], ["pasar_rakyat", "tambah_lapak"]] as const;
  let adaDuaCara = false;
  for (let i = 0; i < kasus.length; i++) {
    const [templat, aksi] = kasus[i];
    await pasangDanTunggu(page, templat, aksi, i === 0);
    // kartu terisi sesudah pengganti "Menghitung hasil proyek": tunggu pengganti hilang, bukan kartu proyek sebelumnya
    await expect(page.getByTestId("hasil-menghitung")).toHaveCount(0, { timeout: 60000 });
    const hasil = page.getByTestId("hasil-proyek");
    const kep = hasil.getByTestId("ringkasan-keputusan");
    await expect(kep).toBeVisible({ timeout: 30000 });
    await expect(kep.getByTestId("rekomendasi")).toHaveText(REKOMENDASI);
    // peluang tampil dari teks mesin apa adanya: "66% (± 2,4 poin)" di tengah, "0% (selang 95%: 0–1%)" di tepi (bukan "± X poin" karangan sendiri), dari 400 simulasi (bawaan mesin, bukan pratinjau)
    const pelang = kep.getByTestId("peluang-keputusan");
    await expect(pelang, `${templat}: peluang dan selisih hitungannya`).toContainText(/Kemungkinan manfaat menutup biaya: \d+(,\d+)?% \((± [\d,]+ poin|selang 95%: [\d,]+–[\d,]+%)\) dari 400 simulasi/);
    const galat = kep.getByTestId("galat-peluang");
    await expect(galat, `${templat}: selisih hitungan`).toHaveText(/^\((± [\d,]+ poin|selang 95%: [\d,]+–[\d,]+%)\)$/);
    expect(await pelang.innerText()).not.toMatch(/± 0(,0)? poin/);
    // di tepi (0% atau 100%) yang tampil selang 95%, tidak pernah "±"
    if (/^(0|100)%$/.test((await kep.getByTestId("peluang-angka").innerText()).trim())) expect(await galat.innerText(), `${templat}: di tepi memakai selang 95%`).toMatch(/^\(selang 95%: /);
    await expect(kep.getByTestId("label-pratinjau")).toHaveCount(0);
    await expect(kep).toHaveAttribute("data-pratinjau", "tidak");
    // biaya impas: satu label, kalimat dari mesin, keadaan dibedakan (sudah layak / perlu turun / bukan penentu / tak dapat dihitung)
    const impas = kep.getByTestId("biaya-impas");
    await expect(impas).toBeVisible();
    await expect(impas).toHaveAttribute("data-keadaan", /^(sudah_layak|perlu_turun|bukan_penentu|tak_dapat_dihitung)$/);
    expect(((await impas.innerText()).match(/Batas biaya agar layak/g) ?? []).length, "label 'Batas biaya agar layak' tampil sekali").toBe(1);
    expect(await impas.innerText()).not.toMatch(/undefined|NaN|null|∞|Infinity/);
    // batas kedua (layak bersyarat) berdiri sendiri di bawah kalimat batas "layak" dan tidak mengulang pernyataan yang sama
    const teksImpas = (await impas.innerText()).replace(/\s+/g, " ");
    expect((teksImpas.match(/hanya positif pada/g) ?? []).length, "kalimat 'manfaat hanya positif pada X% simulasi' tidak tampil dobel").toBeLessThanOrEqual(1);
    const bersyarat = impas.getByTestId("biaya-impas-bersyarat");
    if (await bersyarat.count()) {
      expect((await bersyarat.innerText()).trim().length).toBeGreaterThan(20);
      expect(await bersyarat.innerText()).not.toContain("Batas biaya agar layak");
      expect((await impas.getAttribute("data-keadaan")) !== "sudah_layak", "batas kedua hanya bila belum layak").toBe(true);
    }
    // dua cara menilai: dua baris berperan, kalimat penjelas ada, dan kalimat itu tidak dobel di daftar alasan
    const lain = kep.getByTestId("cara-menilai-lain");
    if (await lain.count()) {
      adaDuaCara = true;
      await expect(lain.getByTestId("lensa-daftar").locator("li")).toHaveCount(2);
      await expect(lain.getByTestId("lensa-daftar").locator("li").nth(0)).toContainText("Cara utama (menentukan kartu ini)");
      await expect(lain.getByTestId("lensa-daftar").locator("li").nth(1)).toContainText("Cara kedua (pembanding, tidak dijumlahkan)");
      const kalimat = (await lain.getByTestId("lensa-kalimat").innerText()).trim();
      expect(kalimat.length, "dua vonis tak pernah tanpa kalimat penjelas").toBeGreaterThan(30);
      const alasan = (await kep.getByTestId("alasan-keputusan").locator("li").allInnerTexts()).join(" ");
      expect(alasan).not.toContain(kalimat);
      const beda = (await lain.getAttribute("data-sepakat")) === "tidak", tentang = (await lain.getAttribute("data-bertentangan")) === "ya";
      if (tentang) {
        // satu layak dan yang lain belum layak: penanda "belum pasti" di judul bagian dan di kartu, kalimat penjelas menyebutnya
        await expect(lain.getByTestId("belum-pasti")).toBeVisible();
        await expect(kep.getByTestId("penanda-belum-pasti")).toBeVisible();
        expect(kalimat).toMatch(/belum pasti/);
      } else await expect(kep.getByTestId("penanda-belum-pasti")).toHaveCount(0);
      if (beda) expect(kalimat).toMatch(/menyimpulkan/);
      expect(kalimat.length, "kalimat penjelas pendek (rincian ada di lipatan)").toBeLessThanOrEqual(460);
      // rincian cara menilai: dilipat bawaan; terbuka menampilkan angka tiap cara dan sebab beda; tak ada lambang statistik
      const rincian = lain.getByTestId("lensa-rincian");
      await expect(rincian).toHaveCount(1);
      await expect(rincian).not.toHaveAttribute("open", "");
      await expect(rincian.locator(":scope > summary")).toContainText(/Rincian cara menilai \(\d+\)/);
      await klik(rincian.locator(":scope > summary"));
      const butir = rincian.getByTestId("lensa-rincian-daftar").locator("li");
      expect(await butir.count()).toBeGreaterThanOrEqual(3);
      await expect(butir.nth(0)).toContainText(/^Cara utama \(/);
      await expect(butir.nth(1)).toContainText(/^Cara kedua \(/);
      await expect(butir.nth(0)).toContainText(/peluang manfaat ≥ biaya \d+(,\d+)?%, manfaat tengah \d+,\d+ kali biaya/);
      expect((await butir.allInnerTexts()).join(" ")).not.toMatch(/ΔΦ|Φ|warga-layanan|\bp10\b|\bp90\b/);
      test.info().annotations.push({ type: "lensa", description: `${templat}/${aksi}: sepakat=${!beda}, bertentangan=${tentang}` });
    }
    // catatan rasio akses tidak diulang bila lensa sudah memuatnya; tak ada lambang statistik atau istilah internal di kartu (kecuali glosarium aturan)
    await expect(hasil.getByText(/^Rasio manfaat-biaya dinilai selama/)).toHaveCount(0);
    // (daftar arti istilah memang menyebut istilah teknis beserta padanan awamnya, jadi tidak ikut diperiksa)
    const teks = await hasil.evaluate(h => { const k = h.cloneNode(true) as HTMLElement; k.querySelectorAll("[data-testid=aturan-keputusan], [data-testid=arti-istilah], [data-testid=rincian-teknis-daftar]").forEach(e => e.remove()); return k.textContent ?? ""; });
    expect(teks).not.toMatch(/ΔΦ|Φ|warga-layanan|horizon \d|galat baku sekitar|peluang ≥ 1 sebesar|rasioTertimbang|\bp10\b|\bp90\b|undefined|NaN|\[object/);
    // tata letak: tanpa gulir mendatar halaman, huruf ≥ 12 px, kontras ≥ 4,5:1 pada bagian baru
    const a = await auditTeks(page, '[data-testid="hasil-proyek"] [data-testid="cara-menilai-lain"], [data-testid="hasil-proyek"] [data-testid="biaya-impas"], [data-testid="hasil-proyek"] [data-testid="peluang-keputusan"]');
    expect(a.jumlah).toBeGreaterThan(0);
    expect(a.kecil, "huruf < 12 px").toEqual([]);
    expect(a.kontras, "kontras < 4,5:1").toEqual([]);
    expect((await luapan(page)).halaman, "gulir mendatar halaman").toBeLessThanOrEqual(1);
  }
  expect(adaDuaCara, "sedikitnya satu dari dua kasus katalog menampilkan dua cara menilai").toBe(true);
});

test("penolakan katalog dibacakan lewat pengumuman tunggal, bukan wilayah live sendiri; kotaknya tetap terlihat dengan tombol saran", async ({ page }) => {
  test.setTimeout(180000);
  const kat = await pasangKatalog(page, "pelabuhan", "pengerukan_alur", true);
  const tolak = kat.getByTestId("tolak-katalog");
  await expect(tolak).toBeVisible();
  await expect(tolak.getByTestId("teks-tolak")).toContainText("Proyek belum dapat dipasang");
  expect(await tolak.locator('[role="alert"], [role="status"], [aria-live]').count(), "kotak penolakan bukan wilayah live").toBe(0);
  await expect(page.getByTestId("pengumuman")).toContainText(/Proyek belum dapat dipasang\./);
  await expect(page.getByTestId("pengumuman")).toContainText(/Anggaran/);
  await expect(tolak.getByTestId("naikkan-anggaran")).toBeVisible();
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Kartu keputusan untuk awam (13 Des 2026): kesimpulan berbentuk POIN yang bila diketuk menampilkan perhitungannya; kata vonis hanya ada pada satu poin (bukan judul besar di puncak);
// saran agar layak dan dampak bagi daerah juga berbentuk poin; kolom hasil cukup lebar; angka teknis dilipat.
// ---------------------------------------------------------------------------------------------------------------------------------
test("kartu awam [awam-tertutup]: kesimpulan berupa poin yang dibuka untuk melihat hitungannya, vonis bukan judul di puncak, lalu saran dan dampak; rincian teknis tertutup bawaan (pelabuhan dan mal)", async ({ page }, info) => {
  test.setTimeout(300000);
  await buka(page);
  await aturAnggaran(page, 2000);
  const KASUS: [string, string][] = [["pelabuhan", "pengerukan_alur"], ["pusat_perbelanjaan", "bangun_mal_baru"]];
  const desktop = info.project.name === "chromium-desktop";
  for (let i = 0; i < KASUS.length; i++) {
    const [templat, aksi] = KASUS[i];
    await pasangDanTunggu(page, templat, aksi, i === 0);
    const hasil = page.getByTestId("hasil-proyek");
    const kep = hasil.getByTestId("ringkasan-keputusan");
    await expect(kep, `${templat}: kartu tampilan awam`).toHaveAttribute("data-tampilan", "awam", { timeout: 60000 });
    // (0) kolom hasil cukup lebar: kartu tidak lagi sesempit ±290 px (desktop ≥ 380 px; satu kolom di layar 390 px ≥ 330 px)
    expect((await kep.boundingBox())!.width, `${templat}: lebar kartu`).toBeGreaterThanOrEqual(desktop ? 380 : 330);
    // (1) vonis BUKAN judul besar di puncak: tidak ada vonis besar dan tidak ada paragraf kesimpulan terpisah; kata vonis hanya pada SATU poin kelompok "penilaian", bertanda ikon
    await expect(kep.locator(".rsc-awam-vonis")).toHaveCount(0);
    await expect(kep.getByTestId("kesimpulan-awam")).toHaveCount(0);
    const vonis = kep.getByTestId("poin-penilaian-vonis");
    await expect(vonis).toBeVisible();
    await expect(kep.getByTestId("rekomendasi")).toHaveCount(1);
    await expect(vonis.getByTestId("rekomendasi")).toHaveText(REKOMENDASI);
    await expect(vonis.locator(".rsc-poin-ikon")).toHaveCount(1);
    await expect(kep.getByTestId("petunjuk-poin")).toContainText(/Ketuk satu poin/);
    // (2) poin "didapat" tampil lebih dulu dari poin vonis; kalimatnya terbaca tanpa dibuka, hitungannya tersembunyi bawaan
    const didapat = kep.getByTestId("poin-didapat").locator("li.rsc-poin");
    expect(await didapat.count(), `${templat}: poin didapat`).toBeGreaterThanOrEqual(1);
    const atasDidapat = (await kep.getByTestId("poin-didapat").boundingBox())!.y, atasVonis = (await vonis.boundingBox())!.y;
    expect(atasDidapat, `${templat}: poin didapat di atas poin vonis`).toBeLessThan(atasVonis);
    const p1 = didapat.first();
    await expect(p1.getByTestId("poin-ringkas")).toBeVisible();
    expect((await p1.getByTestId("poin-ringkas").innerText()).trim().length, `${templat}: kalimat poin`).toBeGreaterThan(15);
    await expect(p1.getByTestId("poin-hitung")).toBeHidden();
    // sasaran ketuk ≥ 44 px; ketuk membuka perhitungan beserta status data, ketuk lagi menutup; papan ketik (Enter) juga membuka
    expect((await p1.locator("summary").boundingBox())!.height, `${templat}: sasaran ketuk poin`).toBeGreaterThanOrEqual(43.5);
    await klik(p1.locator("summary"));
    await expect(p1.getByTestId("poin-hitung")).toBeVisible();
    await expect(p1.getByTestId("poin-hitung")).toContainText(/Cara menghitung/);
    // poin yang memuat angka mencantumkan status datanya; poin tanpa angka (mis. "belum ada tambahan") boleh tanpa status
    if (await p1.getByTestId("poin-status").count()) await expect(p1.getByTestId("poin-status")).toHaveText(/Status data: (teramati|diestimasi|asumsi|belum tersedia)/);
    expect(await kep.getByTestId("poin-didapat").getByTestId("poin-status").count(), `${templat}: sedikitnya satu poin didapat bersatus data`).toBeGreaterThan(0);
    await klik(p1.locator("summary"));
    await expect(p1.getByTestId("poin-hitung")).toBeHidden();
    await p1.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(p1.getByTestId("poin-hitung")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(p1.getByTestId("poin-hitung")).toBeHidden();
    // (3) poin vonis: perhitungannya muncul saat diketuk, tanpa istilah teknis atau nilai program yang bocor
    await klik(vonis.locator("summary"));
    const hitungVonis = vonis.getByTestId("poin-hitung");
    await expect(hitungVonis).toBeVisible();
    expect(await hitungVonis.locator("dd").count(), `${templat}: baris hitung vonis`).toBeGreaterThanOrEqual(1);
    const teksVonis = (await vonis.innerText()).replace(/\s+/g, " ");
    expect(teksVonis).not.toMatch(/\bp10\b|\bp50\b|\bp90\b|ΔΦ|Φ|Monte Carlo|undefined|\bNaN\b|\[object/);
    // (4) saran agar layak: "Menyusun saran…" lebih dulu atau langsung hasil; akhirnya hasil (atau hilang bila mesin tak menyediakan), tanpa wilayah live; tiap langkah adalah poin
    await expect.poll(async () => (await kep.getByTestId("saran-layak-memuat").count()) === 0, { message: `${templat}: saran selesai dihitung`, timeout: 60000 }).toBe(true);
    if (await kep.getByTestId("saran-layak").count()) {
      await expect(kep.getByTestId("saran-ringkas")).toBeVisible();
      const langkah = kep.getByTestId("saran-langkah").locator("li.rsc-poin");
      const nLangkah = await langkah.count();
      expect(nLangkah).toBeLessThanOrEqual(4);
      if (nLangkah > 0) {
        const l1 = langkah.first();
        await expect(l1.getByTestId("poin-hitung")).toBeHidden();
        await klik(l1.locator("summary"));
        await expect(l1.getByTestId("poin-hitung")).toBeVisible();
        await expect(l1.getByTestId("poin-hitung")).toContainText(/Sekarang|Syarat|Bila hanya langkah ini/);
      }
    }
    // (5) dampak bagi daerah: rujukan lengkap yang dilipat (tertutup bawaan); dibuka → angka berkelompok, tiap angka poin dengan cara menghitungnya; atau kotak jujur "belum tersedia"
    const dampak = kep.getByTestId("dampak-daerah");
    const kosong = kep.getByTestId("dampak-daerah-kosong");
    await expect(dampak.or(kosong)).toBeVisible();
    if (await dampak.count()) {
      expect(await dampak.evaluate(e => (e as HTMLDetailsElement).open), `${templat}: rujukan dampak tertutup bawaan`).toBe(false);
      await expect(dampak.locator(":scope > summary")).toContainText(/Semua angka dampak bagi Kendal \(\d+ angka\)/);
      await klik(dampak.locator(":scope > summary"));
      await expect(dampak.getByTestId("dampak-kesimpulan")).toBeVisible();
      expect(await dampak.locator('[data-testid^="dampak-baris-"]').count(), `${templat}: baris dampak`).toBeGreaterThan(0);
      const baris = dampak.locator('[data-testid^="dampak-baris-"] > details > summary').first();
      if (await baris.count()) {
        await klik(baris);
        await expect(dampak.locator('[data-testid^="dampak-baris-"] [data-testid="poin-status"]').first()).toBeVisible();
      }
    } else await expect(kosong).toContainText(/belum tersedia untuk jenis proyek ini/);
    // (6) urutan atas ke bawah: petunjuk, poin didapat, poin penilaian, SARAN, dampak bagi daerah, rincian teknis
    const atasan = await kep.evaluate(k => ["petunjuk-poin", "poin-didapat", "poin-penilaian", "saran-layak", "dampak-daerah", "rincian-teknis"].map(id => { const e = k.querySelector(`[data-testid="${id}"]`); return e ? e.getBoundingClientRect().top + window.scrollY : null; }));
    const ada = atasan.filter((x): x is number => x !== null);
    expect(ada.length).toBeGreaterThanOrEqual(5);
    expect(ada, `${templat}: urutan bagian kartu`).toEqual([...ada].sort((x, y) => x - y));
    // (7) rincian teknis tertutup bawaan; angka teknis (perbandingan manfaat-biaya, kemungkinan) baru terlihat sesudah dibuka
    const rt = kep.getByTestId("rincian-teknis");
    expect(await rt.evaluate(e => (e as HTMLDetailsElement).open), `${templat}: rincian teknis tertutup bawaan`).toBe(false);
    await expect(kep.getByTestId("rasio-mb")).toBeHidden();
    await klik(rt.locator("summary").first());
    await expect(kep.getByTestId("rasio-mb")).toBeVisible();
    await expect(kep.getByTestId("rasio-mb")).toContainText(/Perbandingan manfaat dan biaya/);
    await expect(kep.getByTestId("peluang-keputusan")).toContainText(/Kemungkinan manfaat menutup biaya/);
    // (8) tata letak: bukan wilayah live (pengumuman tunggal), tanpa gulir mendatar, huruf >= 12 px, kontras >= 4,5:1 (dengan SEMUA poin dibuka agar perhitungannya ikut diperiksa)
    expect(await kep.locator('[role="status"],[role="alert"],[aria-live]').count()).toBe(0);
    expect(await page.locator('[aria-live]:not([data-testid="pengumuman"]):not([data-testid="pemilih-hasil"]):not(#__next-route-announcer__)').count(), "wilayah live lain di halaman").toBe(0);
    await kep.evaluate(k => k.querySelectorAll("details.rsc-poin-detail, details[data-testid=dampak-daerah]").forEach(d => d.setAttribute("open", "")));
    expect((await luapan(page)).halaman, `${templat}: gulir mendatar halaman`).toBeLessThanOrEqual(1);
    expect((await luapan(page)).panel, `${templat}: gulir mendatar panel`).toBeLessThanOrEqual(1);
    const a = await auditTeks(page, '[data-testid="hasil-proyek"] [data-testid="ringkasan-keputusan"]');
    expect(a.jumlah).toBeGreaterThan(0);
    expect(a.kecil, `${templat}: huruf < 12 px`).toEqual([]);
    expect(a.kontras, `${templat}: kontras < 4,5:1`).toEqual([]);
    // kartu di puncak panel hasil: kartu keputusan adalah bagian pertama di dalam wilayah hasil
    expect(await hasil.evaluate(h => { const k = h.querySelector('[data-testid="ringkasan-keputusan"]'); return Boolean(k && h.firstElementChild?.contains(k)); }), "kartu keputusan di puncak panel hasil").toBe(true);
  }
});
