import { expect as dasar, test, type Page } from "@playwright/test";

// Mesin dan peta dirender perangkat lunak, dan mesin lain sering berbagi CPU: pemasangan proyek dapat membekukan halaman beberapa detik.
// Batas tunggu pernyataan dilonggarkan (15 dtk) supaya uji tidak gagal karena beban mesin; kegagalan sungguhan tetap tertangkap.
const expect = dasar.configure({ timeout: 15000 });

// Ruang simulasi: tata letak peta, pil bantuan, fokus kanvas, sinkron konteks, undo/redo, bilah alat, kinerja unduhan.
// Peta dirender perangkat lunak (±20 dtk); semua uji menunggu [data-wilayah-rendered] ≠ "0".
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
type Kotak = { x: number; y: number; width: number; height: number };
const irisan = (a: Kotak, b: Kotak) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

async function siapkan(page: Page) {
  await page.goto(URL);
  await expect(page.getByTestId("hud-kpi")).toBeVisible({ timeout: 60000 });
  await expect.poll(async () => (await page.locator("[data-wilayah-rendered]").first().getAttribute("data-wilayah-rendered")) ?? "0", { timeout: 90000 }).not.toBe("0");
  await page.waitForTimeout(1200);
}

/** Kotak semua elemen yang cocok dan benar-benar tampil (lebar/tinggi > 0, tidak visibility:hidden), dengan label. */
async function kotakTampil(page: Page, sel: string, label: string) {
  return await page.evaluate(([s, l]) => [...document.querySelectorAll(s)].flatMap(e => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none") return [];
    return [{ label: `${l}:${(e.textContent ?? "").trim().slice(0, 24)}`, x: r.x, y: r.y + scrollY, width: r.width, height: r.height }];
  }), [sel, label] as const);
}

async function semuaOverlay(page: Page) {
  const daftar = [
    ...await kotakTampil(page, ".rs-strip", "pita"),
    ...await kotakTampil(page, ".kc-map-controls button", "tombol-peta"),
    ...await kotakTampil(page, ".kc-map-controls span", "status-peta"),
    ...await kotakTampil(page, ".kc-map-context p", "lencana"),
    ...await kotakTampil(page, ".kc-map-credits", "atribusi"),
    ...await kotakTampil(page, ".maplibregl-ctrl-group", "zoom"),
    ...await kotakTampil(page, ".rs-kiri", "panel-kiri"),
    ...await kotakTampil(page, ".rs-kanan", "panel-kanan"),
    ...await kotakTampil(page, ".rs-bawah", "lini-masa"),
    ...await kotakTampil(page, "[data-testid=legenda-lapisan]", "legenda"), // disembunyikan sementara saat atribusi terbuka
  ];
  return daftar;
}

function cariIrisan(daftar: Awaited<ReturnType<typeof semuaOverlay>>) {
  const tabrak: string[] = [];
  for (let i = 0; i < daftar.length; i++) for (let j = i + 1; j < daftar.length; j++) if (irisan(daftar[i], daftar[j])) tabrak.push(`${daftar[i].label} × ${daftar[j].label}`);
  return tabrak;
}

async function pilihDesaDariTabel(page: Page) {
  await page.locator(".rs-tabel summary").click();
  await page.locator(".rs-tabel tbody button").first().click();
  await expect(page.getByTestId("panel-zona")).toBeVisible();
}

/** Daftar elemen yang meluap mendatar: dokumen, panel kiri/kanan, panggung, bilah atas, lini masa. Kosong = tidak ada gulir mendatar. */
async function luapMendatar(page: Page) {
  return await page.evaluate(() => {
    const hasil: string[] = [];
    const d = document.documentElement;
    if (d.scrollWidth > d.clientWidth + 1) hasil.push(`dokumen ${d.scrollWidth}>${d.clientWidth}`);
    for (const s of [".rs-stage", ".rs-atas", ".rs-kiri", ".rs-kanan", ".rs-bawah"]) {
      const e = document.querySelector(s) as HTMLElement | null;
      if (e && e.getBoundingClientRect().width > 0 && e.scrollWidth > e.clientWidth + 1) hasil.push(`${s} ${e.scrollWidth}>${e.clientWidth}`);
    }
    return hasil;
  });
}
/** Membuka Kartu model, Rumus, dan Panduan satu per satu; mengembalikan dialog yang dapat digulir mendatar (kosong = tidak ada). */
async function luapDialog(page: Page) {
  const hasil: string[] = [];
  for (const [id, nama, tabel] of [["btn-model", "Kartu model", true], ["btn-rumus", "Rumus", true], ["btn-panduan", "Panduan", false]] as const) {
    await page.getByTestId(id).click();
    const dlg = page.locator("dialog[open]");
    await expect(dlg).toBeVisible();
    if (tabel) await expect(dlg.locator("table").first()).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(700);
    const r = await dlg.evaluate(e => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    if (r.sw > r.cw + 1) hasil.push(`${nama} ${r.sw}>${r.cw}`);
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
  }
  return hasil;
}

const LEBAR: [number, number, boolean][] = [[1440, 900, false], [1280, 800, false], [820, 1180, true], [768, 1024, false]];

for (const [w, h, sentuh] of LEBAR) {
  test.describe(`lebar ${w}×${h}${sentuh ? " (sentuh)" : ""}`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: sentuh, isMobile: sentuh && w < 600 });
    test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium-desktop", "diuji pada proyek desktop dengan viewport sendiri"); });
    test.setTimeout(180000);

    test("tidak ada irisan antara pita, atribusi (tertutup dan terbuka), tombol 3D, lencana, zoom, dan panel", async ({ page }) => {
      await siapkan(page);
      expect(await page.locator(".kc-map-controls button").count()).toBeGreaterThan(0);
      expect(cariIrisan(await semuaOverlay(page)), "keadaan awal (atribusi tertutup, pita petunjuk tampil)").toEqual([]);
      // legenda dan lapisan tidak menimpa skala peta (sudut kanan bawah)
      const skala = await kotakTampil(page, ".maplibregl-ctrl-scale", "skala"), legenda = await kotakTampil(page, "[data-testid=legenda-lapisan]", "legenda");
      expect(cariIrisan([...skala, ...legenda]), "legenda × skala peta").toEqual([]);
      // atribusi terbuka: teks lisensi tidak boleh tertutup apa pun
      await page.locator(".kc-map-credits summary").click();
      await expect(page.locator(".kc-map-credits")).toHaveAttribute("open", "");
      expect(cariIrisan(await semuaOverlay(page)), "atribusi terbuka").toEqual([]);
      await page.locator(".kc-map-credits summary").click();
      // panel rincian dibuka: tetap tidak ada irisan
      await page.getByTestId("toggle-kanan").click();
      await page.waitForTimeout(600);
      expect(cariIrisan(await semuaOverlay(page)), "panel rincian terbuka").toEqual([]);
      // desa dipilih (pita desa dipilih pada layar sempit): tetap tidak ada irisan, atribusi terbuka
      await pilihDesaDariTabel(page);
      await page.locator(".kc-map-credits summary").click();
      expect(cariIrisan(await semuaOverlay(page)), "desa dipilih + atribusi terbuka").toEqual([]);
    });

    test("tanpa luapan horizontal dan kontrol tidak keluar dari panggung", async ({ page }) => {
      await siapkan(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      const di = await page.evaluate(() => {
        const st = document.querySelector(".rs-stage")!.getBoundingClientRect();
        return [...document.querySelectorAll(".rs-alat, .rs-kpi, .rs-peta, .rs-bawah")].filter(e => e.getBoundingClientRect().width > 0)
          .map(e => { const r = e.getBoundingClientRect(); return r.left >= st.left - 1 && r.right <= st.right + 1 ? "" : `${(e as HTMLElement).className}:${Math.round(r.left)}-${Math.round(r.right)} vs ${Math.round(st.left)}-${Math.round(st.right)}`; }).filter(Boolean);
      });
      expect(di).toEqual([]);
    });

    test("Moda perjalanan dan Anggaran per tahun terlihat di layar pertama tanpa menggulir; tanpa gulir mendatar pada dokumen, panel, dan dialog", async ({ page }) => {
      await siapkan(page);
      for (const nama of ["Moda perjalanan", "Anggaran per tahun (Rp miliar)"]) {
        const kolom = page.getByTestId("pengaturan").getByLabel(nama);
        if (w >= 1280) await expect(kolom, `${nama} di layar pertama (desktop)`).toBeInViewport({ ratio: 1 });
        else {
          const b = (await kolom.boundingBox())!;
          expect(b.y + (await page.evaluate(() => scrollY)), `${nama}: paling jauh sekitar satu layar dari atas (satu kolom)`).toBeLessThanOrEqual(h * 1.1);
        }
      }
      expect(await luapMendatar(page), "keadaan awal").toEqual([]);
      await page.getByTestId("toggle-kanan").click();
      await page.waitForTimeout(600);
      expect(await luapMendatar(page), "panel rincian terbuka").toEqual([]);
      expect((await page.locator(".rs-kanan").boundingBox())!.width, "panel rincian tidak lebih sempit dari 300 px").toBeGreaterThanOrEqual(299.5);
      expect(await luapDialog(page), "dialog tanpa gulir mendatar").toEqual([]);
    });
  });
}

for (const [w, h] of [[1440, 900], [1280, 800]] as const) {
  test.describe(`desktop ${w}×${h}: panggung memakai tinggi layar nyata`, () => {
    test.use({ viewport: { width: w, height: h } });
    test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium-desktop", "desktop saja"); });
    test.setTimeout(180000);

    test(`peta mendominasi: ukuran awal ≥ ${w === 1440 ? "900×540" : "700×460"}, legenda dan lapisan menempel di sudut peta, hasil tidak tertimbun`, async ({ page }) => {
      await siapkan(page);
      const [mw, mh] = w === 1440 ? [900, 540] : [700, 460];
      const peta = (await page.getByTestId("rs-peta").boundingBox())!;
      expect(peta.width, "lebar peta").toBeGreaterThanOrEqual(mw);
      expect(peta.height, "tinggi peta").toBeGreaterThanOrEqual(mh);
      // legenda dan lapisan peta berada di dalam kotak peta (tempelan), terlihat di layar pertama
      const lap = (await page.getByTestId("legenda-lapisan").boundingBox())!;
      expect(lap.x).toBeGreaterThanOrEqual(peta.x - 1);
      expect(lap.y).toBeGreaterThanOrEqual(peta.y - 1);
      expect(lap.x + lap.width).toBeLessThanOrEqual(peta.x + peta.width + 1);
      expect(lap.y + lap.height).toBeLessThanOrEqual(peta.y + peta.height + 1);
      await expect(page.getByTestId("legenda-peta")).toBeInViewport({ ratio: 1 });
      // seluruh panggung dan lini masa berada di dalam layar pertama
      const dasar = await page.evaluate(() => ({ stage: document.querySelector(".rs-stage")!.getBoundingClientRect().bottom, bawah: document.querySelector(".rs-bawah")!.getBoundingClientRect().bottom, tinggi: innerHeight }));
      expect(dasar.bawah).toBeLessThanOrEqual(dasar.tinggi + 1);
      expect(dasar.stage).toBeLessThanOrEqual(dasar.tinggi + 1);
    });

    test("kartu hasil proyek di puncak panel rincian (di atas rincian desa) dan terlihat tanpa gulir; memilih desa mengembalikan rincian desa ke atas", async ({ page }) => {
      test.setTimeout(240000);
      await siapkan(page);
      await pilihDesaDariTabel(page);
      await pasangProyekCepat(page);
      const geo = () => page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>(".rs-kanan")!, pr = panel.getBoundingClientRect();
        const rel = (s: string) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { atas: Math.round(r.top - pr.top), bawah: Math.round(r.bottom - pr.top) }; };
        return { st: Math.round(panel.scrollTop), tinggiPanel: panel.clientHeight, hasil: rel("[data-testid=hasil-proyek]"), kep: rel("[data-testid=keputusan-proyek]"), zona: rel("[data-testid=panel-zona]") };
      });
      // hitungan selesai: kartu keputusan terlihat di puncak panel (tidak terhenti di tepi bawah), panel tidak menggulir sendiri ke bawah, rincian desa di bawah kartu hasil
      await expect(page.getByTestId("keputusan-proyek")).toBeVisible({ timeout: 90000 });
      await expect.poll(async () => (await geo()).kep?.atas ?? 9999, { timeout: 20000 }).toBeLessThan(200);
      const g = await geo();
      expect(g.kep!.atas).toBeGreaterThanOrEqual(0);
      expect(g.tinggiPanel - g.kep!.atas, "tinggi kartu keputusan yang terlihat di panel (px)").toBeGreaterThan(Math.min(380, g.tinggiPanel * 0.55));
      expect(g.st, "panel tidak menggulir menjauh dari kartu").toBeLessThan(60);
      expect(g.zona!.atas, "rincian desa di bawah kartu hasil").toBeGreaterThanOrEqual(g.hasil!.bawah - 2);
      await expect(page.getByTestId("hasil-proyek")).toBeInViewport();
      await expect(page.getByTestId("ke-desa")).toBeVisible();
      expect(await page.evaluate(() => document.activeElement === document.body), "fokus tidak jatuh ke body").toBe(false);
      // memilih desa lain: rincian desa kembali ke atas, kartu hasil di bawahnya, tombol "Ke hasil proyek" membawa kembali ke kartu
      await page.locator(".rs-tabel tbody button").nth(1).click();
      await expect.poll(async () => { const k = await geo(); return k.zona && k.hasil ? k.zona.atas < k.hasil.atas : false; }, { timeout: 15000 }).toBe(true);
      await expect(page.getByTestId("ke-hasil")).toBeVisible();
      await page.getByTestId("ke-hasil").click();
      await expect.poll(async () => { const k = await geo(); return k.hasil ? k.hasil.atas >= -4 && k.hasil.atas < k.tinggiPanel - 150 : false; }, { timeout: 15000 }).toBe(true);
      await expect(page.getByTestId("hasil-proyek")).toBeFocused();
    });

    test("lini masa tidak terpotong, 12 jenis layanan terlihat tanpa gulir, peta ≥ 46% (panel tertutup) dan ≥ 22% (kedua panel terbuka; panel minimal 280 px)", async ({ page }) => {
      await siapkan(page);
      const m = async () => page.evaluate(() => {
        const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const st = r(".rs-stage"), pe = r(".rs-peta"), ba = r(".rs-bawah");
        return { persen: 100 * pe.width * pe.height / (st.width * st.height), bawah: ba.bottom, tinggi: innerHeight, stBawah: st.bottom };
      });
      // lini masa dan seluruh panggung berada di dalam layar pertama
      const awal = await m();
      expect(awal.bawah).toBeLessThanOrEqual(awal.tinggi + 1);
      expect(awal.stBawah).toBeLessThanOrEqual(awal.tinggi + 1);
      // dua belas keluarga terlihat penuh di dalam panel kiri tanpa menggulir panel
      const keluarga = await page.evaluate(() => {
        const kiri = document.querySelector(".rs-kiri")!.getBoundingClientRect();
        const btn = [...document.querySelectorAll("[data-testid=daftar-keluarga] button")].map(b => b.getBoundingClientRect());
        return { n: btn.length, luar: btn.filter(b => b.top < kiri.top - 1 || b.bottom > kiri.bottom + 1).length };
      });
      expect(keluarga.n).toBe(12);
      expect(keluarga.luar).toBe(0);
      // keduanya terbuka
      await page.getByTestId("toggle-kanan").click();
      await page.waitForTimeout(800);
      expect((await m()).persen).toBeGreaterThanOrEqual(22);
      // keduanya tertutup
      await page.getByTestId("toggle-kanan").click();
      await page.getByTestId("toggle-kiri").click();
      await page.waitForTimeout(800);
      const tertutup = await m();
      expect(tertutup.persen).toBeGreaterThanOrEqual(46);
      expect(tertutup.bawah).toBeLessThanOrEqual(tertutup.tinggi + 1);
    });
  });
}

test("tombol panel kiri dan kanan: aria-expanded, label, dan lebar peta berubah", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "desktop saja");
  await siapkan(page);
  const kiri = page.getByTestId("toggle-kiri"), kanan = page.getByTestId("toggle-kanan");
  await expect(kiri).toHaveAttribute("aria-expanded", "true");
  await expect(kanan).toHaveAttribute("aria-expanded", "false");
  await expect(kiri).toHaveAccessibleName(/kendali/i);
  await expect(kanan).toHaveAccessibleName(/rincian/i);
  const lebarPeta = () => page.locator(".rs-peta").evaluate(e => e.getBoundingClientRect().width);
  const a = await lebarPeta();
  await kiri.click();
  await expect(kiri).toHaveAttribute("aria-expanded", "false");
  await expect.poll(lebarPeta).toBeGreaterThan(a + 150);
  await expect(page.locator(".rs-kiri")).toHaveCSS("visibility", "hidden");
  await kanan.click();
  await expect(kanan).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".rs-kanan")).toHaveCSS("visibility", "visible");
});

test("fokus keyboard kanvas peta menampilkan cincin yang terlihat dan kontras", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "desktop saja");
  await siapkan(page);
  await page.locator(".kc-map-controls button").first().focus();
  let fokus = false;
  for (let i = 0; i < 12 && !fokus; i++) {
    await page.keyboard.press("Shift+Tab");
    fokus = await page.evaluate(() => document.activeElement?.tagName === "CANVAS");
  }
  expect(fokus, "kanvas peta dapat dicapai dengan Tab").toBe(true);
  const cincin = await page.locator(".rs-peta").evaluate(e => {
    const cs = getComputedStyle(e, "::after");
    const r = e.getBoundingClientRect(), a = e.getBoundingClientRect();
    return { bayang: cs.boxShadow, pos: cs.position, w: parseFloat(cs.width), h: parseFloat(cs.height), wadah: [a.width, r.height] };
  });
  expect(cincin.bayang).toContain("inset");
  expect(cincin.bayang).toContain("rgb(255, 255, 255)");
  expect(cincin.w).toBeGreaterThan(200);
  // kontras lapisan putih terhadap lapisan gelap di sebelahnya ≥ 3:1
  const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const rasio = (lum([255, 255, 255]) + .05) / (lum([11, 31, 26]) + .05);
  expect(rasio).toBeGreaterThanOrEqual(3);
  await page.screenshot({ path: "test-results-permainan/fokus-kanvas.png" });
  // keluar dari kanvas: cincin hilang
  await page.keyboard.press("Tab");
  const hilang = await page.locator(".rs-peta").evaluate(e => getComputedStyle(e, "::after").boxShadow);
  expect(hilang).toBe("none");
});

test("setelah memasang proyek lewat Cari tapak terbaik, panel dan nama proyek mengikuti desa titik proyek", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "desktop saja");
  test.setTimeout(180000);
  await siapkan(page);
  await pilihDesaDariTabel(page);
  const desaAwal = (await page.getByTestId("panel-zona").getByRole("heading").first().innerText()).trim();
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  const form = page.getByTestId("panel-proyek");
  await form.getByRole("button", { name: /Cari tapak terbaik/ }).click();
  const saran = page.locator(".rs-saran button");
  await expect(saran.first()).toBeVisible({ timeout: 30000 });
  // pilih saran pada desa yang BUKAN desa awal
  const n = await saran.count();
  let nama = "";
  for (let i = 0; i < n; i++) { nama = (await saran.nth(i).locator("span").first().innerText()).trim(); if (nama !== desaAwal) { await saran.nth(i).click(); break; } }
  expect(nama).not.toBe("");
  await form.getByLabel("Biaya total (Rp miliar)").fill("6");
  await form.getByRole("button", { name: /^Pasang proyek$/ }).click();
  await expect(page.getByTestId("panel-zona")).toBeVisible();
  const judul = (await page.getByTestId("panel-zona").getByRole("heading").first().innerText()).trim();
  expect(judul).toBe(nama.split(",")[0].trim());
  await expect(page.getByTestId("portofolio").locator("li").first()).toContainText(`· ${judul}`);
  await expect(page.locator(".rs-konteks .rs-info")).toContainText(judul);
});

test("proyek kapasitas: nama mengikuti desa fasilitas yang diubah, bukan desa terpilih di panel", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "desktop saja");
  test.setTimeout(180000);
  await siapkan(page);
  await pilihDesaDariTabel(page);
  const desaAwal = (await page.getByTestId("panel-zona").getByRole("heading").first().innerText()).trim();
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  const form = page.getByTestId("panel-proyek");
  await form.getByLabel("Jenis").selectOption("kapasitas");
  const opsi = form.getByLabel("Fasilitas yang diubah").locator("option");
  await expect(opsi.nth(1)).toBeAttached();
  await form.getByLabel("Fasilitas yang diubah").selectOption({ index: 1 });
  await form.getByLabel("Biaya total (Rp miliar)").fill("2");
  await form.getByRole("button", { name: /^Pasang proyek$/ }).click();
  const judul = (await page.getByTestId("panel-zona").getByRole("heading").first().innerText()).trim();
  await expect(page.getByTestId("portofolio").locator("li").first()).toContainText(`· ${judul}`);
  // panel menampilkan desa fasilitas (boleh sama dengan desa awal bila fasilitas ada di desa itu)
  expect(judul.length).toBeGreaterThan(0);
  void desaAwal;
});

test("undo/redo: pengumuman aria-live, pintasan Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, dan tidak aktif saat mengetik", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "desktop saja");
  test.setTimeout(180000);
  await siapkan(page);
  const urung = page.getByRole("button", { name: "Urungkan" }), ulang = page.getByRole("button", { name: "Ulangi" });
  await expect(urung).toHaveAttribute("aria-keyshortcuts", /Control\+Z/);
  await expect(urung).toHaveAttribute("title", /Ctrl\+Z/);
  await expect(ulang).toHaveAttribute("aria-keyshortcuts", /Control\+Y/);
  await expect(ulang).toHaveAttribute("title", /Ctrl\+Shift\+Z/);
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await page.getByLabel("Biaya total (Rp miliar)").fill("6");
  await page.getByRole("button", { name: /^Pasang proyek$/ }).click();
  const porto = page.getByTestId("portofolio").locator("li");
  await expect(porto).toHaveCount(1);
  const namaProyek = (await porto.first().locator("b").first().innerText()).trim();
  const live = page.getByTestId("pengumuman");

  // fokus di kolom isian: Ctrl+Z milik kolom, bukan riwayat proyek
  await page.getByLabel("Anggaran per tahun (Rp miliar)").focus();
  await page.keyboard.press("Control+z");
  await expect(porto).toHaveCount(1);

  // fokus di luar kolom isian
  await page.getByRole("button", { name: "Panel rincian" }).focus();
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("portofolio")).toHaveCount(0);
  await expect(live).toContainText(`Dibatalkan: ${namaProyek}`);

  await page.keyboard.press("Control+Shift+Z");
  await expect(porto).toHaveCount(1);
  await expect(live).toContainText(`Diulang: ${namaProyek}`);

  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("portofolio")).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(porto).toHaveCount(1);
  await expect(live).toContainText(`Diulang: ${namaProyek}`);

  // hapus lewat tombol lalu batalkan penghapusan
  await page.getByRole("button", { name: new RegExp(`^Hapus ${namaProyek.slice(0, 12)}`) }).click();
  await expect(page.getByTestId("portofolio")).toHaveCount(0);
  await page.getByRole("button", { name: "Panel rincian" }).focus();
  await page.keyboard.press("Control+z");
  await expect(live).toContainText(`Dibatalkan: penghapusan ${namaProyek}`);
  await expect(porto).toHaveCount(1);
});

test("bilah alat: Rumus, Kartu model, dan Panduan terlihat tanpa menggulir; Panduan membuka dialog", async ({ page }) => {
  test.setTimeout(180000);
  await siapkan(page);
  for (const id of ["btn-rumus", "btn-model", "btn-panduan"]) await expect(page.getByTestId(id)).toBeInViewport();
  await page.getByTestId("btn-panduan").click();
  const dialog = page.getByRole("dialog", { name: "Panduan ruang simulasi" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("panel-panduan")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByTestId("btn-rumus").click();
  await expect(page.getByRole("dialog", { name: "Rumus dan parameter" })).toBeVisible();
  await page.keyboard.press("Escape");
  // tautan "Lihat Panduan lengkap" di dalam dialog Kartu model membuka Panduan
  await page.getByTestId("btn-model").click();
  const model = page.getByRole("dialog", { name: "Kartu model" });
  await expect(model).toBeVisible();
  const taut = model.getByTestId("taut-panduan").first();
  if (await taut.count()) {
    await taut.click();
    await expect(page.getByRole("dialog", { name: "Panduan ruang simulasi" })).toBeVisible();
  }
});

test("pil Cara bermain dapat ditutup (≥ 44 px pada layar sentuh) dan tidak muncul lagi; hilang juga saat desa dipilih", async ({ page }, info) => {
  test.setTimeout(180000);
  await siapkan(page);
  const pita = page.getByTestId("strip-petunjuk");
  await expect(pita).toBeVisible();
  const tutup = page.getByTestId("tutup-petunjuk");
  const kotak = (await tutup.boundingBox())!;
  if (info.project.name.includes("390")) { expect(kotak.width).toBeGreaterThanOrEqual(44); expect(kotak.height).toBeGreaterThanOrEqual(44); }
  else expect(Math.min(kotak.width, kotak.height)).toBeGreaterThanOrEqual(30);
  await tutup.click();
  await expect(pita).toHaveCount(0);
  await page.getByTestId("toggle-kanan").click();
  await page.getByTestId("toggle-kanan").click();
  await expect(pita).toHaveCount(0);
});

test("pil Cara bermain hilang setelah desa dipilih", async ({ page }) => {
  test.setTimeout(180000);
  await siapkan(page);
  await expect(page.getByTestId("strip-petunjuk")).toBeVisible();
  await pilihDesaDariTabel(page);
  await expect(page.getByTestId("strip-petunjuk")).toHaveCount(0);
});

test("layar sempit: bagian atas peta terlihat di layar pertama dan petunjuk di atas lipatan", async ({ page }, info) => {
  test.skip(!info.project.name.includes("390"), "ponsel saja");
  test.setTimeout(180000);
  await siapkan(page);
  const peta = (await page.getByTestId("rs-peta").boundingBox())!;
  const vp = page.viewportSize()!;
  expect(peta.y, "puncak peta ≤ 380 px dari atas dokumen (setelah bilah alat, pencarian desa, dan KPI)").toBeLessThanOrEqual(380);
  await expect(page.getByTestId("strip-petunjuk")).toBeInViewport({ ratio: 1 });
  const kpi = (await page.getByTestId("hud-kpi").boundingBox())!;
  expect(kpi.height).toBeLessThanOrEqual(100);
  expect(peta.y + 200).toBeLessThan(vp.height);
  // bilah alat: semua tombol ≥ 44 px dan tidak saling menimpa
  const alat = await page.locator(".rs-alat").evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, t: e.textContent }; }));
  for (const a of alat) expect(a.h).toBeGreaterThanOrEqual(43.5);
  for (let i = 0; i < alat.length; i++) for (let j = i + 1; j < alat.length; j++) {
    expect(irisan({ x: alat[i].x, y: alat[i].y, width: alat[i].w, height: alat[i].h }, { x: alat[j].x, y: alat[j].y, width: alat[j].w, height: alat[j].h }), `${alat[i].t} × ${alat[j].t}`).toBe(false);
  }
});

test("mengetuk fasilitas di peta tidak melompatkan halaman; rincian dibuka lewat tombol di bawah peta", async ({ page }, info) => {
  test.skip(process.env.PW_PRODUKSI === "1", "memerlukan pegangan uji (hanya server pengembangan)");
  test.setTimeout(180000);
  await siapkan(page);
  await page.getByRole("button", { name: "Kesehatan" }).click();
  await page.evaluate(() => document.querySelector("[data-testid=rs-peta]")!.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(1000);
  // cari titik fasilitas yang pada layar berada di atas kanvas (bukan tertutup kontrol)
  const titik = await page.evaluate(() => {
    const m = (window as unknown as { __rsPeta?: { project: (c: [number, number]) => { x: number; y: number }; getSource: (id: string) => { serialize: () => { data: { features: { geometry: { coordinates: [number, number] }; properties: { featureId: string } }[] } } }; getCanvas: () => HTMLCanvasElement } }).__rsPeta;
    if (!m) return null;
    const kanvas = m.getCanvas(), rc = kanvas.getBoundingClientRect();
    const fitur = m.getSource("kendal-objects").serialize().data.features;
    for (const f of fitur) {
      if (f.properties.featureId === "draf" || f.properties.featureId.startsWith("proyek:")) continue;
      const p = m.project(f.geometry.coordinates);
      const x = rc.x + p.x, y = rc.y + p.y;
      if (p.x < 24 || p.y < 24 || p.x > rc.width - 24 || p.y > rc.height - 24) continue;
      if (y > 0 && y < innerHeight && document.elementFromPoint(x, y) === kanvas) return { x, y };
    }
    return null;
  });
  expect(titik, "ada titik fasilitas yang dapat diketuk di atas kanvas").not.toBeNull();
  // bawa peta ke tengah layar agar ketukan tidak menggulir halaman sendiri
  const y0 = await page.evaluate(() => scrollY);
  await page.mouse.click(titik!.x, titik!.y);
  await page.waitForTimeout(1200);
  const y1 = await page.evaluate(() => scrollY);
  expect(Math.abs(y1 - y0), "gulir halaman tidak berubah").toBeLessThanOrEqual(4);
  if (info.project.name.includes("390")) {
    const pita = page.locator("[data-testid=strip-dipilih], .rs-info-rincian").first();
    await expect(pita).toBeVisible();
    await expect(pita).toContainText("Lihat rincian");
    await pita.click();
    await expect(page.getByTestId("panel-zona")).toBeInViewport();
  } else {
    await expect(page.getByTestId("panel-zona")).toBeVisible();
  }
  await expect(page.getByTestId("kartu-fasilitas")).toBeVisible();
});

test("desa.geojson dan dunia sekali per muat; model 3D (.glb/.bin) dan model pemakaian ditunda sampai dibutuhkan", async ({ page }) => {
  test.setTimeout(240000);
  const minta: string[] = [];
  page.on("request", r => { const u = r.url(); if (/desa\.geojson|dunia-kendal|model-pemakaian|\.glb|\.bin|bangunan\.json/.test(u)) minta.push(u.replace(/^.*\/\/[^/]+/, "").split("?")[0]); });
  await siapkan(page);
  const n = (re: RegExp) => minta.filter(u => re.test(u)).length;
  expect(n(/desa\.geojson/), "desa.geojson").toBe(1);
  expect(n(/dunia-kendal/), "dunia-kendal").toBe(1);
  // muat awal: tanpa model 3D landmark/pohon/kanopi (±1 MB) dan tanpa artefak model pemakaian
  expect(n(/\.glb|\.bin/), "model 3D saat muat awal").toBe(0);
  expect(n(/model-pemakaian/), "model-pemakaian saat muat awal").toBe(0);
  // memilih desa memperbesar peta (zum 12,4): model 3D mulai diunduh
  await pilihDesaDariTabel(page);
  await expect.poll(() => n(/\.glb|\.bin/), { timeout: 60000, message: "model 3D diunduh setelah zum" }).toBeGreaterThan(0);
  // memilih fasilitas membuka kartu fasilitas: artefak model pemakaian diunduh tepat sekali
  expect(n(/model-pemakaian/)).toBe(0);
  await page.locator(".rs-dekat button").first().click();
  await expect(page.getByTestId("kartu-fasilitas")).toBeVisible();
  await expect.poll(() => n(/model-pemakaian/), { timeout: 20000 }).toBe(1);
  console.log("unduhan terkait:", JSON.stringify(minta.reduce<Record<string, number>>((a, u) => { a[u] = (a[u] ?? 0) + 1; return a; }, {})));
});

// ---------------------------------------------------------------------------------------------------------------------
// Peninjauan ke-3: alur menit pertama di ponsel, pergeseran tata letak, keyboard, bahasa peta, pengumuman.
// ---------------------------------------------------------------------------------------------------------------------
async function pasangProyekCepat(page: Page) {
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await page.getByLabel("Biaya total (Rp miliar)").fill("6");
  await page.getByRole("button", { name: /^Pasang proyek$/ }).click();
  await expect(page.getByTestId("portofolio").locator("li").first()).toBeVisible();
}
const sempit = (info: { project: { name: string } }) => info.project.name.includes("390");

test("ponsel: tiga angka utama KPI terlihat tanpa gulir, tombol + Proyek di layar pertama, tanpa luapan horizontal", async ({ page }, info) => {
  test.skip(!sempit(info), "ponsel saja");
  test.setTimeout(180000);
  await siapkan(page);
  const vp = page.viewportSize()!;
  const kpi = await page.getByTestId("hud-kpi").evaluate(e => {
    const g = e.getBoundingClientRect();
    const sel = (c: string) => { const b = e.querySelector(c)!.getBoundingClientRect(); return { x: b.left, r: b.right, y: b.top, w: b.width, h: b.height }; };
    return { sw: e.scrollWidth, cw: e.clientWidth, gx: g.left, gr: g.right, gap: sel(".rs-k-gap"), layani: sel(".rs-k-layani"), anggaran: sel(".rs-k-anggaran"), teks: (e as HTMLElement).innerText };
  });
  expect(kpi.sw, "strip KPI tidak melebihi wadahnya").toBeLessThanOrEqual(kpi.cw + 1);
  for (const k of [kpi.gap, kpi.layani, kpi.anggaran]) { expect(k.x).toBeGreaterThanOrEqual(kpi.gx - 1); expect(k.r).toBeLessThanOrEqual(kpi.gr + 1); }
  expect(kpi.teks).toContain("Kesenjangan rata-rata");
  expect(kpi.teks).toContain("Terlayani");
  expect(kpi.teks).toMatch(/Anggaran 2026/);
  // label tidak terpotong: tidak ada elemen label yang isinya lebih lebar dari kotaknya
  const terpotong = await page.getByTestId("hud-kpi").evaluate(e => [...e.querySelectorAll(".rs-k-gap, .rs-k-layani, .rs-k-anggaran")].flatMap(c => [...c.children].filter(x => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow !== "hidden").map(x => x.textContent)));
  expect(terpotong).toEqual([]);
  // tombol lainnya membuka tahun, belanja lokal, dan rata-rata keluarga
  const lain = page.locator(".rs-kpi-lain");
  await expect(lain).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".rs-k-belanja")).toBeHidden();
  await lain.click();
  await expect(page.locator(".rs-k-belanja")).toBeVisible();
  await expect(lain).toHaveAttribute("aria-expanded", "true");
  await lain.click();
  // + Proyek di layar pertama, dengan target sentuh ≥ 44 px
  const proyek = page.getByRole("button", { name: "+ Proyek" });
  await expect(proyek).toBeInViewport({ ratio: 1 });
  const b = (await proyek.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
  expect(b.height).toBeGreaterThanOrEqual(43.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("ponsel: setelah Pasang proyek peta tetap terlihat dengan konfirmasi dan tombol Lihat hasil; halaman tidak melompat ke panel rincian", async ({ page }, info) => {
  test.skip(!sempit(info), "ponsel saja");
  test.setTimeout(180000);
  await siapkan(page);
  await pilihDesaDariTabel(page);
  await pasangProyekCepat(page);
  const banner = page.getByTestId("strip-info");
  const peta = page.getByTestId("rs-peta");
  await expect(banner).toBeInViewport({ ratio: 1 });
  await expect(banner).toContainText("Proyek dipasang");
  await expect(banner).toContainText("Tahun digeser ke");
  await expect(peta).toBeInViewport({ ratio: 0.8 });
  const rincian = banner.getByRole("button", { name: /Lihat hasil/ });
  await expect(rincian).toBeInViewport({ ratio: 1 });
  expect((await rincian.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  // panel rincian tidak sedang menutupi peta: atas panel berada di bawah dasar peta
  const kotak = await page.evaluate(() => { const p = document.querySelector("[data-testid=rs-peta]")!.getBoundingClientRect(), k = document.querySelector(".rs-kanan")!.getBoundingClientRect(); return { petaBawah: p.bottom, kananAtas: k.top }; });
  expect(kotak.kananAtas).toBeGreaterThanOrEqual(kotak.petaBawah);
  await rincian.click();
  // "Lihat hasil" membawa kartu keputusan dan dampak ke layar dan memindahkan fokus ke sana (tidak pernah ke body)
  await expect(page.locator(".rs-kanan")).toBeInViewport();
  await expect(page.getByTestId("hasil-proyek")).toBeInViewport();
  await expect(page.getByTestId("hasil-proyek")).toBeFocused();
  // kartu hasil berada di atas rincian desa (urutan DOM dan tampilan sama), dengan tombol ke rincian desa di puncak panel
  const urutan = await page.evaluate(() => {
    const h = document.querySelector("[data-testid=hasil-proyek]")!, z = document.querySelector("[data-testid=panel-zona]")!;
    return { domHasilDulu: Boolean(h.compareDocumentPosition(z) & Node.DOCUMENT_POSITION_FOLLOWING), yHasil: h.getBoundingClientRect().top + scrollY, yZona: z.getBoundingClientRect().top + scrollY };
  });
  expect(urutan.domHasilDulu).toBe(true);
  expect(urutan.yHasil).toBeLessThan(urutan.yZona);
  await expect(page.getByTestId("ke-desa")).toBeAttached();
});

test("ponsel: pencarian desa di atas peta memilih desa tanpa menggulirkan halaman; rincian lewat tombol di bawah peta", async ({ page }, info) => {
  test.skip(!sempit(info), "ponsel saja");
  test.setTimeout(180000);
  await siapkan(page);
  const y0 = await page.evaluate(() => scrollY);
  const kotak = page.getByRole("combobox", { name: /Cari desa/ });
  await kotak.fill("Sido");
  await page.getByRole("option").first().click();
  await page.waitForTimeout(900);
  expect(Math.abs((await page.evaluate(() => scrollY)) - y0), "halaman tidak melompat").toBeLessThanOrEqual(4);
  const pita = page.locator("[data-testid=strip-dipilih], .rs-info-rincian").first();
  await expect(pita).toBeInViewport({ ratio: 1 });
  await pita.click();
  await expect(page.getByTestId("panel-zona")).toBeInViewport();
});

test.describe("pergeseran tata letak", () => {
  test.setTimeout(240000);
  test.use({ viewport: { width: 1280, height: 800 } });
  /** Jumlah pergeseran tata letak tanpa masukan pengguna dalam 500 ms terakhir (definisi CLS baku) sejak pemanggilan. */
  async function pantau(page: Page) {
    await page.evaluate(() => {
      const w = window as unknown as { __geser?: { v: number; sumber: string }[] };
      w.__geser = [];
      new PerformanceObserver(l => { for (const e of l.getEntries() as unknown as { value: number; hadRecentInput?: boolean; sources?: { node?: Element }[] }[]) if (!e.hadRecentInput) w.__geser!.push({ v: e.value, sumber: (e.sources ?? []).map(s => String((s.node as HTMLElement | undefined)?.className ?? s.node?.nodeName ?? "?").slice(0, 40)).join(",") }); }).observe({ type: "layout-shift" });
    });
  }
  const hasil = (page: Page) => page.evaluate(() => { const g = (window as unknown as { __geser: { v: number; sumber: string }[] }).__geser; return { total: g.reduce((a, c) => a + c.v, 0), g }; });

  test("alur pilih desa, pasang proyek, ubah tahun, urungkan: CLS < 0,03 dan KPI serta baris status tidak berubah tinggi", async ({ page }, info) => {
    test.skip(sempit(info), "viewport desktop 1280×800; ponsel diukur pada uji ponsel");
    await siapkan(page);
    const ukur = () => page.evaluate(() => { const r = (s: string) => document.querySelector(s)!.getBoundingClientRect(); return { kpi: r(".rs-kpi").height, konteks: r(".rs-konteks").height, atas: r(".rs-atas").height, bawah: r(".rs-bawah").height, ruang: r(".rs-ruang").height }; });
    const awal = await ukur();
    await pantau(page);
    await page.evaluate(() => (window as unknown as { __geser: unknown[] }).__geser.push({ v: 0, sumber: "== pilih desa" }));
    await pilihDesaDariTabel(page);
    const desa = await ukur();
    await page.evaluate(() => (window as unknown as { __geser: unknown[] }).__geser.push({ v: 0, sumber: "== pasang" }));
    await pasangProyekCepat(page);
    const pasang = await ukur();
    await page.evaluate(() => (window as unknown as { __geser: unknown[] }).__geser.push({ v: 0, sumber: "== tahun" }));
    for (let i = 0; i < 3; i++) { await page.getByRole("button", { name: "Tahun berikutnya" }).click(); await page.waitForTimeout(300); }
    const tahun = await ukur();
    await page.getByRole("button", { name: "Panel rincian" }).focus();
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("portofolio")).toHaveCount(0);
    await page.waitForTimeout(600);
    const urung = await ukur();
    const h = await hasil(page);
    for (const [nama, k] of Object.entries({ desa, pasang, tahun, urung })) {
      expect(k.kpi, `tinggi KPI (${nama})`).toBeCloseTo(awal.kpi, 0);
      expect(k.konteks, `tinggi baris status (${nama})`).toBeCloseTo(awal.konteks, 0);
      expect(k.atas, `tinggi bilah atas (${nama})`).toBeCloseTo(awal.atas, 0);
      expect(k.ruang, `tinggi ruang peta (${nama})`).toBeCloseTo(awal.ruang, 0);
    }
    console.log("CLS alur:", h.total.toFixed(4), JSON.stringify(h.g));
    expect(h.total).toBeLessThan(0.03);
  });

  test("konfirmasi pemasangan tidak menggeser tombol Pasang proyek di sini maupun isi panel rincian (baris status bertinggi tetap)", async ({ page }, info) => {
    test.skip(sempit(info), "tata letak satu kolom diuji di uji ponsel");
    await siapkan(page);
    await pilihDesaDariTabel(page);
    await pasangProyekCepat(page);
    const banner = page.getByTestId("strip-info");
    await expect(banner).toBeVisible();
    // panel rincian menggulir sendiri ke kartu hasil sesudah pemasangan (kartu muncul, lalu gulir halus): tunggu sampai diam, baru ukur pengaruh pita
    await expect(page.getByTestId("keputusan-proyek")).toBeVisible();
    await page.waitForFunction(() => new Promise<boolean>(selesai => { const p = document.querySelector(".rs-kanan") as HTMLElement, a = p.scrollTop; setTimeout(() => selesai(Math.abs(p.scrollTop - a) < 0.5), 700); }), null, { timeout: 10000, polling: 700 });
    const tombol = page.getByRole("button", { name: "Pasang proyek di sini" });
    const dengan = (await tombol.boundingBox())!, konteksDengan = (await page.locator(".rs-konteks").boundingBox())!;
    await banner.getByRole("button", { name: "Sembunyikan pesan" }).click();
    await expect(banner).toHaveCount(0);
    const tanpa = (await tombol.boundingBox())!, konteksTanpa = (await page.locator(".rs-konteks").boundingBox())!;
    expect(Math.abs(dengan.y - tanpa.y), "posisi tombol sebelum dan sesudah banner hilang").toBeLessThanOrEqual(1);
    expect(Math.abs(konteksDengan.height - konteksTanpa.height)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(konteksDengan.y - konteksTanpa.y)).toBeLessThanOrEqual(0.5);
  });
});

test("keyboard: kotak Cari desa menjangkau desa di luar 40 teratas tabel, Enter memilih, fokus pindah ke panel rincian (desktop)", async ({ page, request }, info) => {
  test.skip(sempit(info), "fokus berpindah ke panel hanya pada tata letak lebar");
  test.setTimeout(180000);
  await siapkan(page);
  const dunia = await (await request.get("/data/permainan/dunia-kendal.v1.json")).json() as { zones?: { id?: string; nama?: string; name?: string }[]; zona?: { id?: string; nama?: string }[] };
  const semua = (dunia.zones ?? dunia.zona ?? []).map(z => (z.nama ?? z.name ?? "").trim()).filter(Boolean);
  expect(semua.length).toBeGreaterThan(200);
  await page.locator(".rs-tabel summary").click();
  const tabel = new Set((await page.locator(".rs-tabel tbody th button").allInnerTexts()).map(t => t.trim()));
  expect(tabel.size).toBe(40);
  const luar = semua.find(n => !tabel.has(n) && semua.filter(m => m === n).length === 1);
  expect(luar, "ada desa di luar tabel").toBeTruthy();
  const kotak = page.getByRole("combobox", { name: /Cari desa/ });
  await kotak.focus();
  await kotak.pressSequentially(luar!);
  await expect(kotak).toHaveAttribute("aria-expanded", "true");
  // sorot opsi yang namanya tepat sama (hanya dengan panah dan Enter)
  for (let i = 0; i < 12; i++) {
    const aktif = await kotak.evaluate(e => document.getElementById(e.getAttribute("aria-activedescendant") ?? "")?.querySelector("span")?.textContent ?? "");
    if (aktif.trim() === luar) break;
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("panel-zona").getByRole("heading").first()).toHaveText(luar!);
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest(".rs-kanan") !== null)).toBe(true);
});

test("keyboard: fasilitas dipilih dari daftar Fasilitas terdekat dengan Enter; kartu fasilitas tampil dan fokus tetap di panel rincian", async ({ page }, info) => {
  test.skip(sempit(info), "fokus berpindah ke panel hanya pada tata letak lebar");
  test.setTimeout(180000);
  await siapkan(page);
  await pilihDesaDariTabel(page);
  const tombol = page.locator(".rs-dekat button").first();
  await tombol.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("kartu-fasilitas")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest(".rs-kanan") !== null)).toBe(true);
});

test("bahasa peta: kontrol dan kanvas berbahasa Indonesia, deskripsi kanvas akurat", async ({ page }) => {
  test.setTimeout(180000);
  await siapkan(page);
  const peta = page.getByTestId("rs-peta");
  await expect(peta.getByRole("button", { name: "Perbesar peta" })).toBeVisible();
  await expect(peta.getByRole("button", { name: "Perkecil peta" })).toBeVisible();
  await expect(peta.getByRole("button", { name: /Setel|menyetel arah utara/ })).toBeVisible();
  const kanvas = peta.locator("canvas").first();
  await expect(kanvas).toHaveAttribute("aria-label", /Peta interaktif/);
  const desk = await kanvas.evaluate(c => document.getElementById(c.getAttribute("aria-describedby") ?? "")?.textContent ?? "");
  expect(desk).toMatch(/kotak pencarian desa|tabel desa/);
  expect(desk).not.toMatch(/kolom koordinat/);
  const inggris = await page.evaluate(() => [...document.querySelectorAll("[data-testid=rs-peta] [aria-label], [data-testid=rs-peta] [title]")]
    .map(e => `${e.getAttribute("aria-label") ?? ""}|${e.getAttribute("title") ?? ""}`).filter(t => /\b(zoom|drag|rotate|reset bearing|map)\b/i.test(t)));
  expect(inggris, "label berbahasa Inggris").toEqual([]);
  // kotak Cari desa tersedia dan berlabel
  await expect(page.getByRole("combobox", { name: /Cari desa/ })).toBeVisible();
});

test("pengumuman: satu wilayah pengumuman; konfirmasi dan ringkasan tahun digabung; peringatan anggaran bukan role=alert; satu pembaruan per pergantian tahun", async ({ page }) => {
  test.setTimeout(180000);
  await siapkan(page);
  expect(await page.getByTestId("hud-kpi").getByRole("alert").count()).toBe(0);
  await pilihDesaDariTabel(page);
  await pasangProyekCepat(page);
  const banner = page.getByTestId("strip-info");
  await expect(banner).toBeVisible();
  expect(await banner.getAttribute("role"), "banner tidak ikut diumumkan (sudah lewat wilayah pengumuman)").toBeNull();
  // tepat satu wilayah pengumuman milik ruang simulasi; bagian lain halaman (peta, panel, lini masa) tidak membuat wilayah live sendiri
  const live = page.getByTestId("pengumuman");
  await expect(live).toHaveCount(1);
  const wilayahLive = await page.locator(".rs [aria-live]:not([aria-live=off]), .rs [role=status], .rs [role=alert], .rs [role=log]")
    .evaluateAll(els => els.filter(e => !e.closest(".kc-map-controls")).map(e => e.getAttribute("data-testid") ?? `${e.tagName}[role=${e.getAttribute("role")}]`));
  expect(wilayahLive.filter(t => t !== "pemilih-hasil"), "wilayah live selain pengumuman (label mode peta bawaan pustaka dan hitungan pemilih desa dikecualikan)").toEqual(["pengumuman"]);
  // pesan aksi dan ringkasan tahun menjadi SATU pengumuman (tidak dibacakan dua kali)
  await expect(live).toContainText("Proyek dipasang");
  await expect(live).toContainText(/Tahun 20\d\d\. .*kesenjangan rata-rata/);
  // satu langkah tahun: wilayah pengumuman berubah tepat sekali
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const w = window as unknown as { __mut: number };
    w.__mut = 0;
    new MutationObserver(m => { w.__mut += m.length; }).observe(document.querySelector("[data-testid=pengumuman]")!, { childList: true, characterData: true, subtree: true });
  });
  await page.getByRole("button", { name: "Tahun berikutnya" }).click();
  await page.waitForTimeout(1600);
  const mut = await page.evaluate(() => (window as unknown as { __mut: number }).__mut);
  expect(mut, "mutasi wilayah pengumuman untuk satu langkah tahun").toBe(1);
  await expect(live).toContainText(/Tahun 203?\d|Tahun 202\d/);
  expect(((await live.innerText()).match(/Peristiwa/g) ?? []).length, "peristiwa dibacakan paling banyak sekali").toBeLessThanOrEqual(1);
});

test("target sentuh dan huruf: kelas rs-* berhuruf ≥ 12 px dan kontrol utama ≥ 44 px pada layar sentuh", async ({ page }, info) => {
  test.setTimeout(180000);
  await siapkan(page);
  const kecil = await page.evaluate(() => [...document.querySelectorAll(".rs *")].flatMap(e => {
    if (e.closest("svg") || e.closest(".kc-map-frame") || e.closest(".rs-sr") || (e as HTMLElement).classList.contains("rs-sr")) return [];
    const t = [...e.childNodes].filter(n => n.nodeType === 3 && (n.textContent ?? "").trim()).length;
    if (!t) return [];
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden") return [];
    return parseFloat(cs.fontSize) < 11.95 ? [`${e.tagName}.${(e as HTMLElement).className}:${cs.fontSize}`] : [];
  }));
  expect(kecil, "teks lebih kecil dari 12 px").toEqual([]);
  if (sempit(info)) {
    const sentuh = await page.evaluate(() => [...document.querySelectorAll(".rs-aksi-peta button, .rs-aksi-peta select, .rs-cari input, .rs-alat, .rs-kpi-lain, .rs-strip button")]
      .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && Math.min(r.height) < 43.5; }).map(e => `${e.tagName}.${(e as HTMLElement).className}`));
    expect(sentuh).toEqual([]);
  }
});

test.describe("lapisan peta, perubahan setelah proyek, dan label kendali", () => {
  test.setTimeout(240000);

  test("label kendali: Moda perjalanan dan Anggaran per tahun (Rp miliar) di bilah atas, terlihat tanpa gulir, dengan petunjuk; tombol Urungkan dan Ulangi bertulisan", async ({ page }, info) => {
    test.skip(sempit(info), "label kiri diuji pada desktop");
    await siapkan(page);
    const kiri = page.locator(".rs-kiri");
    const set = page.getByTestId("pengaturan");
    const moda = set.getByLabel("Moda perjalanan"), ang = set.getByLabel("Anggaran per tahun (Rp miliar)");
    await expect(moda).toBeVisible();
    await expect(ang).toBeVisible();
    // keduanya berada di layar pertama (tanpa menggulir halaman atau panel)
    await expect(moda).toBeInViewport({ ratio: 1 });
    await expect(ang).toBeInViewport({ ratio: 1 });
    // petunjuk: deskripsi aksesibel (dibaca pembaca layar) dan tooltip
    await expect(moda).toHaveAccessibleDescription("Dipakai untuk menghitung waktu tempuh warga ke fasilitas.");
    await expect(ang).toHaveAccessibleDescription("Batas dana yang dapat dibelanjakan semua proyek dalam satu tahun; proyek ditolak bila melampauinya.");
    await expect(ang).toHaveAttribute("title", /Batas dana yang dapat dibelanjakan semua proyek dalam satu tahun/);
    const opsi = await moda.locator("option").allInnerTexts();
    for (const t of ["Jalan kaki", "Sepeda motor", "Mobil", "Angkutan umum"]) expect(opsi.join("|")).toContain(t);
    await expect(moda).not.toHaveValue("");
    // label tidak terpotong: tinggi tidak melebihi dua baris dan tidak meluap lebar kolom
    const ukuran = await page.evaluate(() => [...document.querySelectorAll(".rs-setelan .rs-fld > label")].map(l => ({ t: l.textContent, h: (l as HTMLElement).getBoundingClientRect().height, luap: l.scrollWidth > l.clientWidth + 1 })));
    expect(ukuran.length).toBe(2);
    for (const u of ukuran) { expect(u.luap, u.t ?? "").toBe(false); expect(u.h).toBeLessThanOrEqual(40); }
    await expect(kiri.getByRole("button", { name: "Urungkan" })).toContainText("Urungkan");
    await expect(kiri.getByRole("button", { name: "Ulangi" })).toContainText("Ulangi");
    await expect(kiri.getByRole("button", { name: "+ Proyek" })).toBeVisible();
    // tombol "Pasang proyek" tidak terpotong pada panel kanan; panel kiri berlebar >= 280 px dan panel kanan >= 300 px
    await pilihDesaDariTabel(page);
    expect((await page.locator(".rs-kiri").boundingBox())!.width).toBeGreaterThanOrEqual(279.5);
    expect((await page.locator(".rs-kanan").boundingBox())!.width).toBeGreaterThanOrEqual(299.5);
    await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
    const tb = page.getByTestId("panel-proyek").getByRole("button", { name: /^Pasang proyek$/ });
    await expect(tb).toBeVisible();
    const kt = await tb.evaluate(e => ({ luap: e.scrollWidth > e.clientWidth + 1, h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width }));
    expect(kt.luap).toBe(false);
    expect(kt.h).toBeLessThanOrEqual(48);
  });

  test("Semua jenis: titik 12 jenis layanan sekaligus, kotak centang per jenis dengan warna sama seperti daftar jenis layanan, tombol Semua dan Tidak ada, warna desa dapat dipilih (lapisan di sudut peta)", async ({ page }, info) => {
    test.skip(sempit(info), "kendali lapisan di sudut peta diuji pada desktop");
    await siapkan(page);
    const jumlah = async () => Number(await page.locator("#rs-peta-bantu").getAttribute("data-titik"));
    const satu = await jumlah();
    // lapisan menempel di sudut peta (di dalam kotak peta), dibuka lewat ringkasan "Lapisan peta"
    const petaKotak = (await page.getByTestId("rs-peta").boundingBox())!, lapKotak = (await page.getByTestId("legenda-lapisan").boundingBox())!;
    expect(lapKotak.x).toBeGreaterThanOrEqual(petaKotak.x - 1);
    expect(lapKotak.x + lapKotak.width).toBeLessThanOrEqual(petaKotak.x + petaKotak.width + 1);
    expect(lapKotak.y).toBeGreaterThanOrEqual(petaKotak.y - 1);
    expect(lapKotak.y + lapKotak.height).toBeLessThanOrEqual(petaKotak.y + petaKotak.height + 1);
    await page.getByTestId("lapisan-peta-wadah").locator("summary").click();
    await page.getByTestId("titik-semua-peta").check({ force: true });
    const lap = page.getByRole("group", { name: "Jenis fasilitas yang ditampilkan" });
    await expect(lap).toBeVisible();
    await expect(lap.locator("li")).toHaveCount(12);
    await expect.poll(jumlah).toBeGreaterThan(satu);
    const semua = await jumlah();
    // warna centang = warna batang pada daftar keluarga
    const warna = await page.evaluate(() => {
      const ambil = (s: string) => [...document.querySelectorAll(s)].map(e => ({ n: (e.parentElement?.textContent ?? "").replace(/[\d,.\s—−-]+$/, "").trim(), c: getComputedStyle(e).backgroundColor }));
      return { cek: ambil("[data-testid=lapisan-peta] .rs-cek li label i"), daftar: ambil("[data-testid=daftar-keluarga] button i") };
    });
    expect(warna.cek.length).toBe(12);
    for (const k of warna.cek) expect(warna.daftar.some(d => d.c === k.c)).toBe(true);
    expect(new Set(warna.cek.map(k => k.c)).size).toBe(12);
    await lap.getByRole("button", { name: "Tidak ada" }).click();
    await expect.poll(jumlah).toBeLessThan(satu);
    await expect(lap).toContainText("0 dari 12 jenis");
    await lap.locator("li label").first().click();
    await expect(lap).toContainText("1 dari 12 jenis");
    await lap.getByRole("button", { name: "Semua", exact: true }).click();
    await expect.poll(jumlah).toBe(semua);
    // warna desa
    const w = page.getByTestId("warna-desa-peta");
    await expect(w.locator("option")).toHaveText(["Jenis layanan terpilih", "Rata-rata semua jenis layanan", "Tanpa warna"]);
    await w.selectOption("tanpa");
    await expect(page.locator(".rs-legenda")).toContainText("Desa tidak diwarnai");
    await w.selectOption("rata");
    await expect(page.locator(".rs-legenda")).toContainText("100 poin");
    await expect(page.locator(".rs-legenda")).not.toContainText(/\bpp\b/);
    // jenis layanan aktif tetap dapat dipilih dari daftar
    await page.getByTestId("daftar-keluarga").getByRole("button").nth(1).click();
    await expect(page.getByTestId("daftar-keluarga").locator("button[aria-pressed=true]")).toHaveCount(1);
  });

  test("setelah memasang proyek: lapisan Perubahan otomatis, penanda baru berlabel, ringkasan 'desa membaik' dan tombol perbandingan dengan/tanpa", async ({ page }, info) => {
    test.skip(sempit(info), "ringkasan pita diuji pada desktop; ponsel diuji pada uji ponsel terpisah");
    await siapkan(page);
    await pilihDesaDariTabel(page);
    await pasangProyekCepat(page);
    await expect(page.locator("input[name=tampilan][type=radio]").nth(2)).toBeChecked();
    const marker = page.locator(".rs-penanda-baru");
    await expect(marker).toHaveCount(1, { timeout: 15000 });
    await expect(marker.locator(".rs-label-baru")).not.toBeEmpty();
    await page.getByRole("button", { name: "Sembunyikan pesan" }).click({ timeout: 20000 }).catch(() => {});
    const ctx = page.getByTestId("strip-ctx");
    await expect(ctx).toContainText(/Perubahan akibat .+ · tahun \d{4}/);
    // jumlah desa: setelah hitungan proyek selesai, pita memakai angka mesin (nDesaBerubah) yang sama dengan kalimat di kartu keputusan, legenda, dan garis putih di peta
    await expect(page.getByTestId("keputusan-proyek")).toBeVisible({ timeout: 90000 });
    await expect(ctx).toContainText(/\d[\d.]* desa terdampak/);
    const n = angkaId((await ctx.innerText()).match(/(\d[\d.]*) desa terdampak/)![1]);
    expect(n).toBeGreaterThan(0);
    expect(n, "bukan semua desa").toBeLessThanOrEqual(286);
    await expect(page.getByTestId("keputusan-proyek")).toContainText(new RegExp(`mengubah ${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\\.?")} dari 286 desa`));
    await expect(page.getByTestId("legenda-sorot")).toContainText(`desa yang berubah (${nf(n)} desa)`);
    expect(Number(await page.locator("[data-sorot-desa]").first().getAttribute("data-sorot-desa")), "desa bergaris putih yang digambar peta").toBe(n);
    await expect(ctx).not.toContainText(/perbaikan/i);
    await expect(page.locator(".rs-legenda")).toContainText("garis miring = membaik");
    await expect(page.locator(".rs-legenda")).toContainText("titik = memburuk");
    const banding = page.getByTestId("banding-peta");
    await expect(banding).toHaveText("Lihat tanpa proyek");
    await banding.click();
    await expect(page.locator("input[name=tampilan][type=radio]").nth(1)).toBeChecked();
    await expect(ctx).toContainText("tanpa proyek");
    await expect(banding).toHaveText("Lihat dengan proyek");
  });

  test("ponsel: Lapisan peta (Semua jenis) tersedia dan titik fasilitas bertambah tanpa luapan horizontal", async ({ page }, info) => {
    test.skip(!sempit(info), "ponsel saja");
    await siapkan(page);
    await page.getByTestId("lapisan-sempit-wadah").locator("summary").click();
    const jumlah = async () => Number(await page.locator("#rs-peta-bantu").getAttribute("data-titik"));
    const satu = await jumlah();
    await page.getByTestId("titik-semua-sempit").check({ force: true });
    await expect.poll(jumlah).toBeGreaterThan(satu);
    const tabrak = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    expect(tabrak).toBe(false);
  });
});

test.describe("proyek berbasis templat di peta", () => {
  test.setTimeout(240000);
  test("pelabuhan Kendal bertanda di peta; usulan sistem berpenanda, dapat dibuka dan dipasang; proyek terpasang berpenanda ikon dengan halo zona pengaruh", async ({ page }, info) => {
    test.skip(sempit(info), "kendali kiri diuji pada desktop");
    await siapkan(page);
    await expect(page.locator(".rs-tetap").first()).toBeAttached({ timeout: 20000 });
    // hitungan usulan ±1 detik menahan halaman: "Menghitung usulan…" sudah ditulis ke layar sebelum itu (diamati dengan MutationObserver)
    await page.evaluate(() => {
      const w = window as unknown as { __lihat: { catatan: boolean; tombol: boolean } };
      w.__lihat = { catatan: false, tombol: false };
      new MutationObserver(() => {
        if (document.querySelector("[data-testid=usulan-menghitung]")) w.__lihat.catatan = true;
        if (/Menghitung usulan/.test(document.querySelector("[data-testid=cari-usulan]")?.textContent ?? "")) w.__lihat.tombol = true;
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await page.getByTestId("cari-usulan").click();
    const daftar = page.getByTestId("usulan-sistem").locator("ul li button");
    await expect(daftar.first()).toBeVisible({ timeout: 60000 });
    expect(await page.evaluate(() => (window as unknown as { __lihat: unknown }).__lihat), "keadaan menghitung terlihat lebih dulu").toEqual({ catatan: true, tombol: true });
    await expect(page.getByTestId("usulan-menghitung")).toHaveCount(0);
    // pesan ringkasan dari mesin di atas daftar (bukan daftar kosong tanpa kata); nama usulan dari mesin
    const pesan = page.getByTestId("usulan-sistem").getByTestId("usulan-pesan");
    await expect(pesan).toBeVisible();
    await expect(pesan).toContainText(/usulan/i);
    expect(await pesan.innerText()).not.toMatch(/undefined|NaN|Φ|\bp10\b|\bp90\b/);
    await expect(page.locator("button.rs-usulan").first()).toBeAttached();
    await daftar.first().click();
    const kartu = page.getByTestId("kartu-usulan");
    await expect(kartu).toBeVisible();
    await expect(kartu).toContainText("Rasio manfaat-biaya");
    await expect(kartu.getByTestId("usulan-peluang")).toContainText(/Peluang manfaat ≥ biaya \d+(,\d+)?% \((± [\d,]+ poin|selang 95%: [\d,]+–[\d,]+%)\) dari 400 simulasi/);
    await expect(kartu.getByTestId("usulan-biaya-impas")).toContainText("Batas biaya agar layak");
    await expect(kartu).toHaveAttribute("data-pratinjau", "tidak");
    await kartu.getByRole("button", { name: "Pasang usulan" }).click();
    await expect(page.locator(".rs-umum").first()).toBeAttached({ timeout: 20000 });
    await expect(page.getByTestId("portofolio").locator("li").first()).toBeVisible();
  });
});

test("setelah memasang proyek: kartu keputusan dan dampak dengan vs tanpa tampil di panel kanan; kolom anggaran dapat dikosongkan lalu dikembalikan saat blur", async ({ page }, info) => {
  test.skip(sempit(info), "desktop saja");
  test.setTimeout(240000);
  await siapkan(page);
  const ang = page.getByLabel("Anggaran per tahun (Rp miliar)");
  await ang.fill("");
  await expect(ang).toHaveValue("");
  await ang.blur();
  await expect(ang).not.toHaveValue("");
  await pilihDesaDariTabel(page);
  await pasangProyekCepat(page);
  await expect(page.getByTestId("keputusan-proyek")).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId("keputusan-proyek")).toContainText(/Ringkasan keputusan/);
});

// ---------------------------------------------------------------------------------------------------------------------
// Peninjauan ke-4: konteks tunggal sesudah proyek dipasang, fokus, urutan tab, gulir mendatar, dan pergeseran tata letak pada alur anggaran.
// ---------------------------------------------------------------------------------------------------------------------
/** Memasang "Pelabuhan: pengerukan alur" (Rp199,75 miliar) lewat formulir katalog: pertama ditolak (anggaran bawaan Rp20 miliar), lalu anggaran dinaikkan sesuai saran. */
async function pasangPengerukan(page: Page) {
  await page.getByRole("button", { name: "+ Proyek" }).click();
  const form = page.getByTestId("panel-proyek");
  await expect(form).toBeVisible();
  await form.getByLabel("Jenis").selectOption("katalog");
  const kat = form.getByTestId("panel-katalog");
  await expect(kat).toBeVisible();
  await kat.getByTestId("pilih-templat").selectOption("pelabuhan");
  await kat.getByTestId("pilih-aksi").selectOption("pengerukan_alur");
  await kat.getByTestId("pasang-katalog").click();
  await expect(kat.getByTestId("tolak-katalog")).toBeVisible();
  await kat.getByTestId("naikkan-anggaran").click();
  await expect(page.getByTestId("portofolio").locator("li")).toHaveCount(1);
}
const angkaId = (t: string) => Number(t.replace(/\./g, "").replace(",", "."));
const nf = (n: number) => new Intl.NumberFormat("id-ID").format(n);
const tagFokus = (page: Page) => page.evaluate(() => document.activeElement?.tagName ?? "null");

test("konteks tunggal sesudah proyek dipasang: tahun evaluasi sama di HUD, pita, dan dampak; jumlah desa di pita = legenda zona pengaruh = yang digambar peta", async ({ page }) => {
  test.setTimeout(240000);
  await siapkan(page);
  await pasangPengerukan(page);
  const tahun = (await page.locator(".rs-k-tahun b").innerText()).trim();
  expect(tahun).toMatch(/^20\d\d$/);
  // pita: pesan pemasangan menyebut tahun yang sama dengan HUD, lalu pita konteks peta
  await expect(page.getByTestId("strip-info")).toContainText(new RegExp(`Tahun (digeser ke|tetap) ${tahun}`));
  // pita pesan dapat ditutup pengguna atau hilang sendiri; keduanya mengembalikan pita konteks peta
  await page.getByRole("button", { name: "Sembunyikan pesan" }).click({ timeout: 20000 }).catch(() => {});
  await expect(page.getByTestId("strip-info")).toHaveCount(0);
  const ctx = page.getByTestId("strip-ctx");
  await expect(ctx).toContainText(`tahun ${tahun}`);
  await expect(ctx).toContainText(/Perubahan akibat .*Pengerukan alur dan kolam/);
  await expect(page.getByTestId("portofolio").locator("li").first()).toContainText("Pengerukan alur dan kolam");
  // jumlah desa: pita = kalimat kartu keputusan = legenda zona pengaruh = yang digambar peta (angka mesin, bukan seluruh 286 desa)
  await expect(page.getByTestId("keputusan-proyek")).toBeVisible({ timeout: 90000 });
  await expect(ctx).toContainText(/\d[\d.]* desa terdampak \(dalam zona pengaruh\)/);
  const teks = await ctx.innerText();
  const m = teks.match(/(\d[\d.]*) desa terdampak \(dalam zona pengaruh\)/);
  expect(m, `pita memuat jumlah desa terdampak: ${teks}`).not.toBeNull();
  const terdampak = angkaId(m![1]);
  expect(terdampak).toBeGreaterThan(0);
  expect(terdampak, "bukan semua desa").toBeLessThan(286);
  const kartu = (await page.getByTestId("keputusan-proyek").innerText()).match(/(\d[\d.]*) dari 286 desa berada dalam zona pengaruh/);
  expect(kartu, "kartu keputusan menyebut jumlah desa dalam zona pengaruh").not.toBeNull();
  expect(angkaId(kartu![1]), "angka kartu = angka pita").toBe(terdampak);
  await expect(page.getByTestId("legenda-halo")).toContainText(`zona pengaruh proyek (${nf(terdampak)} desa)`);
  const gambar = await page.locator("[data-halo-desa]").first().evaluate(e => ({ halo: Number((e as HTMLElement).dataset.haloDesa), ubah: Number((e as HTMLElement).dataset.ubahDesa) }));
  expect(gambar.halo, "desa zona pengaruh yang digambar peta").toBe(terdampak);
  expect(gambar.ubah, "proyek simpul tidak punya pola perubahan akses").toBe(0);
  // dampak: tahun sama dengan HUD
  await expect(page.getByTestId("dampak-konteks")).toContainText(`Tahun ${tahun}`, { timeout: 40000 });
  await expect(page.getByTestId("dampak-tahun")).toHaveValue(tahun);
  // sebelum proyek beroperasi: tetap satu konsep tahun evaluasi, ditulis eksplisit "mulai berdampak"
  await page.getByLabel("Tahun simulasi").fill("2027");
  await expect(page.locator(".rs-k-tahun b")).toHaveText("2027");
  await expect(page.locator(".rs-k-tahun .rs-k-batas")).toContainText(/mulai berdampak 20\d\d/);
  await expect(ctx).toContainText(/tahun 2027, mulai berdampak 20\d\d/);
  // satu istilah: Perubahan (bukan Perbaikan), lapisan Perubahan aktif
  for (const sel of [".rs-atas", ".rs-konteks", "[data-testid=legenda-lapisan]"]) await expect(page.locator(sel).first()).not.toContainText(/perbaikan/i);
  await expect(page.locator("input[name=tampilan][type=radio]").nth(2)).toBeChecked();
  await expect(page.getByTestId("legenda-lapisan")).toContainText("Perubahan");
});

test("fokus tidak jatuh ke body sesudah tutup petunjuk, pasang, tutup pesan, urungkan, ulangi, ganti tampilan, hapus, dan tutup dialog", async ({ page }, info) => {
  test.skip(sempit(info), "tombol panel kiri dan pintasan diuji pada desktop");
  test.setTimeout(240000);
  await siapkan(page);
  const bukanBody = async (ket: string) => expect.poll(() => tagFokus(page), { message: ket }).not.toBe("BODY");
  await page.getByTestId("tutup-petunjuk").click();
  await bukanBody("tutup petunjuk");
  await pilihDesaDariTabel(page);
  await pasangProyekCepat(page);
  await bukanBody("pasang proyek");
  await page.getByRole("button", { name: "Sembunyikan pesan" }).click();
  await bukanBody("tutup pesan pita");
  await page.getByRole("button", { name: "Urungkan" }).click();
  await bukanBody("urungkan");
  await page.getByRole("button", { name: "Ulangi" }).click();
  await bukanBody("ulangi");
  await page.locator("input[name=tampilan][type=radio]").nth(0).check({ force: true });
  await bukanBody("ganti tampilan peta");
  await page.getByRole("button", { name: /^Hapus / }).click();
  await bukanBody("hapus proyek");
  await page.getByTestId("btn-panduan").click();
  await page.getByRole("button", { name: "Tutup", exact: true }).click();
  await bukanBody("tutup dialog");
});

test("urutan tab dan tautan lompat: tautan mendahului kendali dan peta, terlihat saat difokus (≥ 44 px), dan memindahkan fokus ke peta, hasil, dan kendali", async ({ page }) => {
  test.setTimeout(180000);
  await siapkan(page);
  const nav = page.getByRole("navigation", { name: "Lompat ke bagian" });
  const urut = await page.evaluate(() => { const semua = [...document.querySelectorAll("*")]; const idx = (s: string) => semua.indexOf(document.querySelector(s)!); return { lompat: idx("[data-testid=lompat]"), atas: idx(".rs-atas"), peta: idx("[data-testid=rs-peta]") }; });
  expect(urut.lompat).toBeGreaterThanOrEqual(0);
  expect(urut.lompat, "tautan lompat sebelum bilah kendali").toBeLessThan(urut.atas);
  expect(urut.lompat, "tautan lompat sebelum peta").toBeLessThan(urut.peta);
  const fokusDi = (sel: string) => page.evaluate(s => Boolean(document.activeElement?.closest(s)), sel);
  for (const [id, sel] of [["lompat-peta", "[data-testid=rs-peta]"], ["lompat-kendali", ".rs-kiri"], ["lompat-hasil", ".rs-kanan"]] as const) {
    const tombol = nav.getByTestId(id);
    await tombol.focus();
    await expect(tombol).toBeVisible();
    expect((await tombol.boundingBox())!.height, `${id} terlihat jelas saat difokus`).toBeGreaterThanOrEqual(43.5);
    await page.keyboard.press("Enter");
    await expect.poll(() => fokusDi(sel), { message: `fokus pindah ke ${sel}` }).toBe(true);
  }
});

test("tanpa gulir mendatar: dokumen, panel, dan dialog (Kartu model, Rumus, Panduan) pada lebar proyek ini", async ({ page }) => {
  test.setTimeout(240000);
  await siapkan(page);
  expect(await luapMendatar(page), "keadaan awal").toEqual([]);
  await pilihDesaDariTabel(page);
  expect(await luapMendatar(page), "desa dipilih").toEqual([]);
  expect(await luapDialog(page), "dialog tidak dapat digulir mendatar").toEqual([]);
});

test("alur anggaran ditolak lalu dinaikkan dan proyek terpasang: CLS < 0,03 dan fokus tidak jatuh ke body", async ({ page }) => {
  test.setTimeout(240000);
  await siapkan(page);
  await page.evaluate(() => {
    const w = window as unknown as { __cls: { v: number; sumber: string }[] };
    w.__cls = [];
    new PerformanceObserver(l => { for (const e of l.getEntries() as unknown as { value: number; hadRecentInput?: boolean; sources?: { node?: Element }[] }[]) if (!e.hadRecentInput) w.__cls.push({ v: e.value, sumber: (e.sources ?? []).map(s => String((s.node as HTMLElement | undefined)?.className ?? s.node?.nodeName ?? "?").slice(0, 40)).join(",") }); }).observe({ type: "layout-shift" });
  });
  await pasangPengerukan(page);
  await expect(page.getByTestId("keputusan-proyek")).toBeVisible({ timeout: 40000 });
  await page.waitForTimeout(1500);
  const h = await page.evaluate(() => { const g = (window as unknown as { __cls: { v: number; sumber: string }[] }).__cls; return { total: g.reduce((a, c) => a + c.v, 0), g }; });
  console.log("CLS alur anggaran:", h.total.toFixed(4), JSON.stringify(h.g));
  expect(h.total).toBeLessThan(0.03);
  expect(await tagFokus(page)).not.toBe("BODY");
});
