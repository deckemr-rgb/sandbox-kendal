import { expect, test, type Page } from "@playwright/test";

// Ikhtisar memuat "Angka kunci Kendal" dari paket nilai arsip lokal (scripts/bangun-ikhtisar-arsip.py):
// tiap angka bertanda sumber, periode, dan label asal; nilai berbeda antar penyedia tidak digabung; tanpa luapan horizontal.
const HALAMAN = "/atlas/ikhtisar";
const bagian = (page: Page) => page.getByRole("region", { name: "Angka kunci Kendal" });
const kartu = (page: Page, judul: RegExp) => bagian(page).locator("article").filter({ has: page.getByRole("heading", { name: judul }) });

test("Angka kunci tampil di Ikhtisar, di atas peta, dengan banyak kartu", async ({ page }) => {
  await page.goto(HALAMAN);
  const b = bagian(page);
  await expect(b.locator("article").first()).toBeVisible();
  expect(await b.locator("article").count()).toBeGreaterThanOrEqual(15);
  const yAngka = (await b.boundingBox())!.y;
  const yPeta = (await page.getByRole("heading", { name: "Peta Kabupaten Kendal" }).boundingBox())!.y;
  expect(yAngka).toBeLessThan(yPeta);
});

test("Setiap kartu memuat nilai, periode, dan label asal", async ({ page }) => {
  await page.goto(HALAMAN);
  await expect(bagian(page).locator("article").first()).toBeVisible();
  const k = kartu(page, /PDRB harga konstan/);
  await expect(k).toContainText("Rp40,19 triliun");
  await expect(k).toContainText("2025");
  await expect(k).toContainText("Data resmi");
  const semua = bagian(page).locator("article");
  for (let i = 0; i < await semua.count(); i++) {
    const t = (await semua.nth(i).innerText()).replace(/\s+/g, " ");
    expect(t, `kartu ${i}`).toMatch(/(Data resmi|Data OPD|Olahan Atlas|Sumber lain)/);
    expect(t, `kartu ${i}`).toMatch(/(19|20)\d{2}/);
    expect(t, `kartu ${i}`).not.toMatch(/NaN|undefined|Infinity/);
  }
});

test("Tenaga kerja KEK/KIK ditampilkan per definisi, tidak digabung", async ({ page }) => {
  await page.goto(HALAMAN);
  const a = kartu(page, /pengelola kik/);
  const b = kartu(page, /bupp kek/);
  await expect(a).toContainText("74.835");
  await expect(b).toContainText("128.809");
  await expect(b).toContainText("definisi berbeda");
});

test("Lihat sumber membuka penerbit dan lokasi sel asal", async ({ page }) => {
  await page.goto(HALAMAN);
  const k = kartu(page, /Indeks Pembangunan Manusia/);
  await k.getByText("Lihat sumber").click();
  await expect(k).toContainText("data-2026/");
  await expect(k).toContainText("Penerbit");
});

test("Ringkasan paket: jumlah nilai tervalidasi dan nomor paket", async ({ page }) => {
  await page.goto(HALAMAN);
  const b = bagian(page);
  await expect(b).toContainText("31.531 nilai tervalidasi");
  await expect(b).toContainText("arsip-nilai-a1e504c17702aecf");
  await expect(b).toContainText("bukan data teramati langsung dari satu sumber");
});

test("Tanpa luapan horizontal dan tanpa permintaan keluar origin", async ({ page }) => {
  const keluar: string[] = [];
  page.on("request", r => { const u = new URL(r.url()); if (!["localhost", "127.0.0.1"].includes(u.hostname) && u.protocol.startsWith("http")) keluar.push(r.url()); });
  await page.goto(HALAMAN);
  await expect(bagian(page).locator("article").first()).toBeVisible();
  const lebar = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(lebar.s).toBeLessThanOrEqual(lebar.c + 1);
  expect(keluar.filter(u => !/tile|basemap|pmtiles|fonts/.test(u))).toEqual([]);
});

test("Galat muat berkas data menampilkan pesan dan tombol coba lagi", async ({ page }) => {
  await page.route("**/data/ikhtisar/ikhtisar-arsip.v1.json", r => r.fulfill({ status: 500, body: "x" }));
  await page.goto(HALAMAN);
  const b = bagian(page);
  await expect(b).toContainText("belum dapat dimuat");
  await page.unroute("**/data/ikhtisar/ikhtisar-arsip.v1.json");
  await b.getByRole("button", { name: "Coba lagi" }).click();
  await expect(b.locator("article").first()).toBeVisible();
});

test("Perubahan hanya dihitung antar periode dari penyedia yang sama, dan tidak pernah tampil sebagai -0%", async ({ page }) => {
  await page.goto(HALAMAN);
  await expect(bagian(page).locator("article").first()).toBeVisible();
  // Jumlah penduduk 2024 (BPS) dan 2025 (Dukcapil/OPD) berasal dari penyedia berbeda: tidak dibandingkan.
  const penduduk = kartu(page, /Jumlah penduduk/);
  await expect(penduduk).toContainText(/tidak dibandingkan/i);
  await expect(penduduk).not.toContainText("▼");
  await expect(penduduk).not.toContainText("▲");
  const semua = bagian(page).locator("article");
  for (let i = 0; i < await semua.count(); i++) {
    const t = (await semua.nth(i).innerText()).replace(/\s+/g, " ");
    expect(t, `kartu ${i}`).not.toMatch(/[▲▼] [+-]?0%/);
  }
  // Perbandingan yang sah tetap tampil (PDRB harga konstan 2024 -> 2025, penyedia sama).
  await expect(kartu(page, /PDRB harga konstan/)).toContainText("▲ +");
});
