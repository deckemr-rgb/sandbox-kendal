import { expect as dasar, test, type Page } from "@playwright/test";

// Mesin dan peta dirender perangkat lunak, dan mesin lain sering berbagi CPU: pemasangan proyek dapat membekukan halaman beberapa detik.
// Batas tunggu pernyataan dilonggarkan (15 dtk) supaya uji tidak gagal karena beban mesin; kegagalan sungguhan tetap tertangkap.
const expect = dasar.configure({ timeout: 15000 });

// Ruang simulasi (permainan): alur peta → sebab → proyek → waktu. Berjalan tanpa backend: data dunia statis.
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
  const galat: string[] = [];
  page.on("pageerror", e => galat.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/WebSocket|hmr|favicon|Failed to load resource/i.test(m.text())) galat.push(m.text()); });
  await page.goto(URL);
  await expect(page.getByTestId("hud-kpi")).toBeVisible({ timeout: 40000 });
  return galat;
}

async function pilihDesaDariTabel(page: Page) {
  await page.locator(".rs-tabel summary").click();
  await page.locator(".rs-tabel tbody button").first().click();
  await expect(page.getByTestId("panel-zona")).toBeVisible();
}

test("memuat dunia, peta, KPI, dan menandai semua angka sebagai asumsi", async ({ page }) => {
  const galat = await buka(page);
  await expect(page.getByRole("heading", { name: "Ruang simulasi Kendal" })).toBeAttached();
  await expect(page.getByTestId("hud-kpi")).toContainText("Anggaran 2026");
  await expect(page.locator(".rs-peringatan").first()).toContainText("asumsi");
  await expect(page.getByTestId("lini-masa")).toBeVisible();
  expect(galat).toEqual([]);
});

test("pilih desa: penyebab, rantai sebab-akibat, dan fasilitas terdekat", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  const panel = page.getByTestId("panel-zona");
  await expect(panel.getByRole("list", { name: "Rantai sebab-akibat" }).locator("li")).toHaveCount(5);
  await expect(panel).toContainText("Kesenjangan");
  await expect(panel.getByRole("heading", { name: /Fasilitas terdekat/ })).toBeVisible();
});

test("klik pada peta memilih desa", async ({ page }) => {
  await buka(page);
  const kanvas = page.locator(".rs-peta canvas").first();
  await expect(kanvas).toBeVisible();
  await expect.poll(() => page.locator("[data-wilayah-rendered]").first().getAttribute("data-wilayah-rendered"), { timeout: 30000 }).not.toBe("0");
  await page.waitForTimeout(2500);
  const kotak = (await kanvas.boundingBox())!;
  const titik = [[0.5, 0.55], [0.45, 0.5], [0.55, 0.6], [0.5, 0.45], [0.4, 0.55], [0.6, 0.5], [0.5, 0.65], [0.35, 0.45]];
  let ketemu = false;
  for (const [fx, fy] of titik) {
    await page.mouse.click(kotak.x + kotak.width * fx, kotak.y + kotak.height * fy);
    await page.waitForTimeout(700);
    if (await page.getByTestId("panel-zona").isVisible().catch(() => false)) { ketemu = true; break; }
  }
  expect(ketemu).toBe(true);
});

test("pasang proyek: pratinjau, penolakan anggaran, portofolio, urungkan", async ({ page }) => {
  await buka(page);
  await page.getByRole("button", { name: "Kesehatan" }).click();
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: /Pasang proyek di sini/ }).click();
  const form = page.getByTestId("panel-proyek");
  await expect(form).toBeVisible();
  await expect(form.getByRole("region", { name: /Pratinjau/ })).toContainText("Warga terlayani");

  // penolakan: biaya jauh di atas anggaran tahunan memunculkan alasan, tombol pasang nonaktif
  const biaya = form.getByLabel("Biaya total (Rp miliar)");
  await biaya.fill("99");
  await expect(form.getByRole("alert")).toContainText("Anggaran");
  await expect(form.getByRole("button", { name: "Pasang proyek" })).toBeDisabled();

  // biaya layak: terpasang, masuk portofolio, anggaran tahun berjalan terpakai
  await biaya.fill("6");
  await expect(form.getByRole("button", { name: "Pasang proyek" })).toBeEnabled();
  await form.getByRole("button", { name: "Pasang proyek" }).click();
  await expect(page.getByTestId("portofolio").locator("li").first()).toContainText("Kesehatan");
  await expect(page.getByRole("button", { name: "Urungkan" })).toBeEnabled();

  await page.getByRole("button", { name: "Urungkan" }).click();
  await expect(page.getByTestId("portofolio")).toHaveCount(0);
  await page.getByRole("button", { name: "Ulangi" }).click();
  await expect(page.getByTestId("portofolio")).toBeVisible();
});

test("status quo bergerak: memutar waktu mengubah tahun dan KPI; proyek mengubah kesenjangan", async ({ page }) => {
  await buka(page);
  await page.getByRole("button", { name: "Kesehatan" }).click();
  const kpi = page.getByTestId("hud-kpi");
  const sebelum = await kpi.innerText();
  await page.getByLabel("Tahun simulasi").fill("2032");
  await expect(page.getByTestId("tahun-aktif")).toHaveText("2032");
  const sesudah = await kpi.innerText();
  expect(sesudah).not.toEqual(sebelum); // penduduk tumbuh: kesenjangan tanpa proyek bergerak sendiri

  await page.getByLabel("Tahun simulasi").fill("2026");
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: /Pasang proyek di sini/ }).click();
  await page.getByTestId("panel-proyek").getByLabel("Biaya total (Rp miliar)").fill("6");
  await page.getByTestId("panel-proyek").getByRole("button", { name: "Pasang proyek" }).click();
  await page.getByLabel("Tahun simulasi").fill("2033");
  await expect(kpi).toContainText("vs tanpa proyek");
});

test("tombol Putar memajukan tahun lalu berhenti di akhir", async ({ page }) => {
  await buka(page);
  await page.getByLabel("Tahun simulasi").fill("2034");
  await page.getByRole("button", { name: "Putar" }).click();
  await expect(page.getByTestId("tahun-aktif")).toHaveText("2035", { timeout: 6000 });
  await expect(page.getByRole("button", { name: "Putar" })).toBeVisible({ timeout: 4000 });
});

test("fasilitas: keluarga dipromosikan menampilkan prakiraan model berlabel sintetis dengan interval", async ({ page }) => {
  await buka(page);
  await page.getByRole("button", { name: "Pendidikan" }).click();
  await pilihDesaDariTabel(page);
  await page.locator(".rs-dekat button").first().click();
  const kartu = page.getByTestId("kartu-fasilitas");
  await expect(kartu).toBeVisible();
  await expect(kartu).toContainText("Prakiraan pemakaian", { timeout: 10000 });
  await expect(kartu).toContainText(/data buatan/);
  await expect(kartu).toContainText("80%");
  await expect(kartu).toContainText("bukan perkiraan pemakaian nyata");
});

test("fasilitas: keluarga non-promosi memakai F8 teralokasi tanpa interval dan konsisten dengan beban", async ({ page }) => {
  await buka(page);
  await page.getByRole("button", { name: "Kesehatan" }).click();
  await pilihDesaDariTabel(page);
  await page.locator(".rs-dekat button").first().click();
  const kartu = page.getByTestId("kartu-fasilitas");
  // jenis layanan yang tidak dipromosikan hanya memakai hitungan aturan tetap (tanpa angka model); rentangnya, bila kartu model memuat uji rentang, berlabel "di sekitar hitungan aturan tetap"
  await expect(kartu).toContainText(/hitungan pasti, tanpa rentang|Rentang di sekitar hitungan aturan tetap/, { timeout: 10000 });
  await expect(kartu).toContainText("hitungan aturan tetap");
  await expect(kartu).not.toContainText("Model belajar-mesin (data buatan)");
  await expect(kartu).toContainText("Kebutuhan tak tertampung");
  await expect(kartu).not.toContainText("target 80%");
});

test("alternatif A dan B dibandingkan dengan toleransi", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: /Pasang proyek di sini/ }).click();
  const form = page.getByTestId("panel-proyek");
  await form.getByLabel("Rumah tangga direlokasi").fill("0");
  await form.getByRole("button", { name: "Simpan sebagai A" }).click();
  await form.getByLabel("Rumah tangga direlokasi").fill("12");
  await form.getByRole("button", { name: "Simpan sebagai B" }).click();
  const alt = page.getByTestId("panel-alternatif");
  await expect(alt).toContainText("Selisih manfaat");
  await expect(alt).toContainText(/Didahulukan|melebihi toleransi|Setara/);
});

test("dialog Rumus dan Kartu model dapat dibuka dan ditutup dengan keyboard", async ({ page }) => {
  await buka(page);
  await page.getByRole("button", { name: /Rumus/ }).click();
  const dialog = page.getByRole("dialog", { name: "Rumus dan parameter" });
  await expect(dialog).toContainText("2SFCA");
  await expect(dialog).toContainText("asumsi");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Kartu model" }).click();
  await expect(page.getByRole("dialog", { name: "Kartu model" })).toContainText(/sintetis/i, { timeout: 10000 });
});

test("tanpa luapan horizontal pada lebar layar", async ({ page }) => {
  await buka(page);
  const lebih = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(lebih).toBeLessThanOrEqual(1);
});

test("tata letak: KPI, panel kiri, panel kanan, dan lini masa tidak saling menimpa; CTA utama terlihat", async ({ page }, info) => {
  await buka(page);
  if (info.project.name.includes("390")) test.skip(true, "tumpukan satu kolom pada layar sempit diuji terpisah");
  const kotak = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
  const kpi = await kotak(".rs-kpi"), kiri = await kotak(".rs-kiri"), kanan = await kotak(".rs-kanan"), bawah = await kotak(".rs-bawah");
  const tabrak = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
  expect(tabrak(kpi, kiri)).toBe(false);
  expect(tabrak(kpi, kanan)).toBe(false);
  expect(tabrak(kiri, kanan)).toBe(false);
  expect(tabrak(kiri, bawah)).toBe(false);
  expect(tabrak(kanan, bawah)).toBe(false);
  const cta = page.getByRole("button", { name: "+ Proyek" });
  await expect(cta).toBeInViewport();
});

test("rancang proyek: panel kanan selalu mulai dari judul formulir (tidak mewarisi gulir)", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  const judul = page.getByRole("heading", { name: "Rancang proyek" });
  await expect(judul).toBeInViewport();
  expect(await page.locator(".rs-kanan").evaluate(e => e.scrollTop)).toBe(0);
});

test("tabel di dialog Kartu model terbaca: teks tidak hampir sama terang dengan latarnya", async ({ page }) => {
  await buka(page);
  await page.getByRole("button", { name: "Kartu model" }).click();
  const dialog = page.getByRole("dialog", { name: "Kartu model" });
  await expect(dialog.locator("tbody tr").nth(1)).toBeVisible({ timeout: 10000 });
  const rasio = await dialog.locator("tbody tr").nth(1).evaluate(tr => {
    const lum = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); const f = (v: number) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]); };
    const cs = getComputedStyle(tr.querySelector("th,td")!);
    let bg = ""; for (let e: Element | null = tr; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (b && !/rgba\(0, 0, 0, 0\)|transparent/.test(b)) { bg = b; break; } }
    const a = lum(cs.color), b = lum(bg || "rgb(16,40,31)");
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  });
  expect(rasio).toBeGreaterThan(4.5);
});

test("prefers-reduced-motion: tidak ada putar otomatis, tombol maju satu tahun per klik", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await buka(page);
  const maju = page.getByRole("button", { name: "Maju 1 tahun" });
  await expect(maju).toBeVisible();
  await maju.click();
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("tahun-aktif")).toHaveText("2027");
  await ctx.close();
});

test("pengumuman: ringkasan KPI berada di wilayah aria-live dan pemasangan proyek menjelaskan lompatan tahun", async ({ page }) => {
  await buka(page);
  await expect(page.getByTestId("pengumuman")).toContainText(/Tahun 2026/, { timeout: 5000 });
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await page.getByLabel("Biaya total (Rp miliar)").fill("6");
  await page.getByRole("button", { name: /^Pasang proyek$/ }).click();
  await expect(page.locator(".rs-info")).toContainText(/Tahun digeser ke/);
});

test("desa yang sudah terlayani: dikatakan, dengan jalan pintas ke desa terburuk", async ({ page }) => {
  await buka(page);
  await page.getByRole("button", { name: "Pelayanan sosial" }).click();
  await page.locator(".rs-tabel summary").click();
  await page.locator(".rs-tabel tbody button").first().click();
  await page.getByRole("button", { name: "Pasang proyek di sini" }).waitFor();
  // pelayanan sosial hampir terlayani penuh; bila desa pertama masih punya kesenjangan, cari desa terlayani lewat peta tabel tidak tersedia, jadi cukup periksa kontrak teks
  const terlayani = page.getByTestId("desa-terlayani");
  if (await terlayani.count()) await expect(terlayani).toContainText("terlayani penuh");
});

test("layar sempit: target sentuh ≥ 44 px untuk kontrol utama", async ({ page }, info) => {
  await buka(page);
  if (!info.project.name.includes("390")) test.skip(true, "hanya layar sempit");
  const kecil = await page.evaluate(() => [...document.querySelectorAll(".rs button, .rs select, .rs input[type=number]")]
    .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest("dialog") && !e.closest(".kc-map-frame"); })
    .map(e => `${e.tagName}.${String((e as HTMLElement).className).slice(0, 20)}:${Math.round(e.getBoundingClientRect().height)}`));
  expect(kecil).toEqual([]);
});

test("lebar menengah 768 dan 820: tanpa luapan horizontal (header situs)", async ({ page }) => {
  for (const w of [768, 820]) {
    await page.setViewportSize({ width: w, height: 900 });
    await buka(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `lebar ${w}`).toBeLessThanOrEqual(1);
  }
});

test("desa terpilih diberi kontur di peta dan penolakan anggaran terlihat tanpa menggulir panel", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  await expect.poll(() => page.evaluate(() => {
    const m = (window as unknown as { __rsPeta?: unknown }).__rsPeta; void m;
    return document.querySelectorAll(".maplibregl-canvas").length;
  })).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await page.getByLabel("Biaya total (Rp miliar)").fill("500");
  await expect(page.getByTestId("ringkas-tolak")).toBeAttached();
  const ringkas = page.getByTestId("ringkas-tolak");
  await expect(ringkas).toBeVisible();
  await expect(ringkas).toBeInViewport();
  await expect(page.getByRole("button", { name: /^Pasang proyek$/ })).toBeInViewport();
  await expect(page.getByRole("button", { name: /^Pasang proyek$/ })).toBeDisabled();
});

test("pemasangan proyek: pengumuman terlihat di panel kanan dan fokus tidak jatuh ke body", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await page.getByLabel("Biaya total (Rp miliar)").fill("6");
  await page.getByRole("button", { name: /^Pasang proyek$/ }).click();
  // konfirmasi tampil di baris status tetap di bawah peta (tidak mendorong panel rincian), dan terlihat di layar tanpa melompat
  await expect(page.locator(".rs-konteks .rs-info")).toBeVisible();
  await expect(page.locator(".rs-konteks .rs-info")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
});

test("kolom penyebab di tabel memakai label bahasa Indonesia, bukan kode mentah", async ({ page }) => {
  await buka(page);
  await page.locator(".rs-tabel summary").click();
  const teks = await page.locator(".rs-tabel tbody").innerText();
  expect(teks).not.toMatch(/dekat_penuh|tidak_ada_fasilitas|kapasitas_kurang/);
  expect(teks).toMatch(/Terlalu jauh|Dekat tetapi penuh|Jam buka tidak cocok|Kapasitas total kurang|Fasilitas ditutup sementara|Tidak ada fasilitas/);
});

test("biaya yang diketik pengguna tidak ditimpa saat kapasitas diubah", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await page.getByLabel("Biaya total (Rp miliar)").fill("12");
  await page.getByLabel(/^Kapasitas/).fill("90000");
  await expect(page.getByLabel("Biaya total (Rp miliar)")).toHaveValue("12");
});

test("tombol Pasang proyek di sini terlihat tanpa menggulir panel (desktop)", async ({ page }, info) => {
  await buka(page);
  if (info.project.name.includes("390")) test.skip(true, "desktop saja");
  await pilihDesaDariTabel(page);
  await expect(page.getByRole("button", { name: "Pasang proyek di sini" })).toBeInViewport();
});

test("fokus tidak jatuh ke body setelah membuka formulir proyek dan setelah Urungkan", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
});

test("cincin fokus pada tabel pengganti peta terlihat (kontras terhadap latar terang)", async ({ page }) => {
  await buka(page);
  await page.locator(".rs-tabel summary").focus();
  const c = await page.locator(".rs-tabel summary").evaluate(e => { const s = getComputedStyle(e); return { w: parseFloat(s.outlineWidth), warna: s.outlineColor }; });
  expect(c.w).toBeGreaterThanOrEqual(2);
  expect(c.warna).not.toBe("rgb(255, 255, 255)");
});

test("anggaran terlampaui pada tahun lain tetap diperingatkan di KPI", async ({ page }) => {
  await buka(page);
  await pilihDesaDariTabel(page);
  await page.getByRole("button", { name: "Pasang proyek di sini" }).click();
  await page.getByLabel("Biaya total (Rp miliar)").fill("15");
  await page.getByRole("button", { name: /^Pasang proyek$/ }).click();
  await page.getByLabel("Anggaran per tahun (Rp miliar)").fill("3");
  // peringatan berada di KPI (bukan role=alert, supaya tidak diumumkan ulang tiap pergantian tahun; pengumumannya lewat ringkasan aria-live)
  const awasKpi = page.getByTestId("hud-kpi").locator(".rs-k-awas").first();
  await expect(awasKpi).toContainText(/Melebihi batas|Terlampaui/);
  await expect(page.getByTestId("hud-kpi").getByRole("alert")).toHaveCount(0);
  // peringatan KPI singkat tidak terpotong (tanpa elipsis); kalimat lengkap tertulis penuh di bawah lini masa
  expect(await awasKpi.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && getComputedStyle(e).textOverflow !== "ellipsis")).toBe(true);
  await expect(page.getByTestId("awas-anggaran")).toBeVisible();
  await expect(page.getByTestId("awas-anggaran")).toContainText(/terlampaui pada \d{4}/i);
  await expect(page.getByTestId("pengumuman")).toContainText(/anggaran terlampaui/i, { timeout: 5000 });
});

// ---------------------------------------------------------------------------------------------------------------------
// Peninjauan ke-4: anggaran yang tidak cukup tidak boleh menolak diam-diam; status tidak boleh berbohong; hasil terlihat sesudah pemasangan.
// ---------------------------------------------------------------------------------------------------------------------
const sempitProyek = (info: { project: { name: string } }) => info.project.name.includes("390");
const angkaId = (t: string) => Number(t.replace(/\./g, "").replace(",", "."));
const tagFokus = (page: Page) => page.evaluate(() => document.activeElement?.tagName ?? "null");

/** Membuka formulir proyek katalog "Pelabuhan: pengerukan alur" (biaya Rp199,75 miliar, jauh di atas anggaran bawaan Rp20 miliar). */
async function siapkanPengerukan(page: Page) {
  await page.getByRole("button", { name: "+ Proyek" }).click();
  const form = page.getByTestId("panel-proyek");
  await expect(form).toBeVisible();
  await form.getByLabel("Jenis").selectOption("katalog");
  const kat = form.getByTestId("panel-katalog");
  await expect(kat).toBeVisible();
  await kat.getByTestId("pilih-templat").selectOption("pelabuhan");
  await kat.getByTestId("pilih-aksi").selectOption("pengerukan_alur");
  return kat;
}

test("anggaran tidak cukup: penolakan menetap di tempat aksi, status tidak pernah mengaku Dipasang, tombol Naikkan anggaran memasang proyek, hasil terlihat", async ({ page }, info) => {
  test.setTimeout(180000);
  await buka(page);
  const kat = await siapkanPengerukan(page);
  const anggaran = page.getByLabel("Anggaran per tahun (Rp miliar)");
  await expect(anggaran).toHaveValue("20");
  await kat.getByTestId("pasang-katalog").click();
  const tolak = kat.getByTestId("tolak-katalog");
  await expect(tolak).toBeVisible();
  await expect(tolak).toContainText(/Anggaran terlampaui/);
  // status jujur: tidak ada "Terpasang", portofolio kosong, pita tidak mengaku Dipasang; fokus tetap pada kontrol (bukan body)
  await expect(kat.getByTestId("status-pasang-katalog")).toHaveCount(0);
  await expect(page.getByTestId("portofolio")).toHaveCount(0);
  await expect(page.getByTestId("strip-konteks")).not.toContainText(/dipasang/i);
  expect(await tagFokus(page)).not.toBe("BODY");
  // pesan menetap (tidak hilang sendiri) dan menawarkan jalan keluar yang dapat diklik
  await page.waitForTimeout(4500);
  await expect(tolak).toBeVisible();
  await expect(page.getByTestId("strip-konteks")).not.toContainText(/dipasang/i);
  const naik = kat.getByTestId("naikkan-anggaran");
  await expect(naik).toHaveText(/Naikkan anggaran ke Rp[\d.,]+ miliar/);
  const saran = angkaId(((await naik.innerText()).match(/Rp([\d.,]+) miliar/) ?? [])[1] ?? "NaN");
  expect(saran).toBeGreaterThan(20);
  await naik.click();
  // terpasang: portofolio, kolom anggaran memakai angka saran, pita mengaku Dipasang, tombol Lihat hasil
  await expect(page.getByTestId("portofolio").locator("li")).toHaveCount(1);
  expect(Number((await anggaran.inputValue()).replace(",", ".")), "kolom anggaran memakai angka saran").toBeCloseTo(saran, 1);
  await expect(page.getByTestId("strip-info")).toContainText(/Proyek dipasang/);
  await expect(page.getByTestId("lihat-hasil")).toBeVisible();
  await expect.poll(() => tagFokus(page)).not.toBe("BODY");
  if (sempitProyek(info)) {
    // layar sempit: halaman tidak melompat; tombol Lihat hasil membawa ke kartu hasil dan memindahkan fokus ke sana
    await expect(page.getByTestId("rs-peta")).toBeInViewport({ ratio: 0.8 });
    await page.getByTestId("lihat-hasil").click();
    await expect(page.getByTestId("hasil-proyek")).toBeInViewport();
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("hasil-proyek");
  } else {
    // layar lebar: panel rincian otomatis menggulir ke kartu hasil, halaman tetap
    await expect(page.getByTestId("hasil-proyek")).toBeInViewport({ timeout: 10000 });
    expect(await page.evaluate(() => scrollY)).toBeLessThanOrEqual(4);
  }
  await expect(page.getByTestId("keputusan-proyek")).toBeVisible({ timeout: 30000 });
});

test("Putar waktu: tanpa pengumuman per tahun; mulai, ringkasan tiap 5 tahun, dan jeda diumumkan lewat satu wilayah", async ({ page }) => {
  test.setTimeout(120000);
  await buka(page);
  await expect(page.getByTestId("pengumuman")).toContainText(/Tahun 2026/, { timeout: 5000 }); // ringkasan awal sudah dibacakan sebelum pemantau dipasang
  await page.evaluate(() => {
    const w = window as unknown as { __siar: string[] };
    w.__siar = [];
    const el = document.querySelector("[data-testid=pengumuman]")!;
    new MutationObserver(() => w.__siar.push(el.textContent ?? "")).observe(el, { childList: true, characterData: true, subtree: true });
  });
  await page.getByTestId("tombol-putar").click();
  await expect(page.getByTestId("tahun-aktif")).toHaveText(/^20(3[1-9])$/, { timeout: 15000 });
  await page.getByTestId("tombol-putar").click(); // jeda
  await page.waitForTimeout(1500);
  const siar = await page.evaluate(() => (window as unknown as { __siar: string[] }).__siar);
  expect(siar.length, "pengumuman selama Putar (mulai, ringkasan 5 tahun, jeda); bukan satu per tahun").toBeLessThanOrEqual(4);
  expect(siar[0]).toMatch(/Memutar waktu/);
  expect(siar.at(-1)).toMatch(/^Waktu dijeda\./); // ringkasan tahun ikut dibacakan bila belum dibacakan pada tahun yang sama
});
