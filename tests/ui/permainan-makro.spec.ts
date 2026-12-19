import { expect, test, type Locator, type Page } from "@playwright/test";

// Dampak ekonomi makro dengan dan tanpa proyek pada kartu keputusan (13 Des 2026): tampil, berisi kerangka, grafik, tabel, aspek inti, dan tidak membuat halaman meluap.
const URL = "/atlas/simulasi/permainan";
const klik = (l: Locator) => l.evaluate(e => (e as HTMLElement).click());
async function buka(page: Page) { await page.goto(URL); await expect(page.getByTestId("hud-kpi")).toBeVisible({ timeout: 60000 }); }
async function pasang(page: Page, templat: string, aksi: string) {
  await buka(page);
  const a = page.getByLabel(/^Anggaran (per tahun|\/th)/); await a.fill("4000"); await a.blur();
  await klik(page.getByRole("button", { name: "Kesehatan", exact: false }).first());
  if (!(await page.locator(".rs-tabel[open]").count())) await klik(page.locator(".rs-tabel summary"));
  await klik(page.locator(".rs-tabel tbody button").first());
  await expect(page.getByTestId("panel-zona")).toBeVisible();
  await klik(page.getByRole("button", { name: "Pasang proyek di sini" }));
  const form = page.getByTestId("panel-proyek"); await expect(form).toBeVisible();
  await form.getByLabel("Jenis").selectOption("katalog");
  const kat = form.getByTestId("panel-katalog"); await expect(kat).toBeVisible();
  await kat.getByTestId("pilih-templat").selectOption(templat);
  await kat.getByTestId("pilih-aksi").selectOption(aksi);
  await expect(kat.getByTestId("pratinjau-katalog")).toBeVisible();
  await klik(kat.getByTestId("pasang-katalog"));
  await expect(page.getByTestId("keputusan-proyek")).toBeVisible({ timeout: 60000 });
}

for (const [templat, aksi] of [["kawasan_industri", "tambah_listrik"], ["pelabuhan", "pengerukan_alur"]] as const) {
  test(`dampak makro dengan dan tanpa proyek tampil lengkap: ${templat}`, async ({ page }, info) => {
    await pasang(page, templat, aksi);
    const m = page.getByTestId("makro");
    await expect(m).toBeVisible({ timeout: 60000 });
    await expect(m.getByRole("heading", { name: "Dampak ekonomi makro: dengan dan tanpa proyek" })).toBeVisible();
    await expect(page.getByTestId("makro-rumus")).toContainText("Kendal dengan proyek − Kendal tanpa proyek");
    // ringkasan eksekutif: 3 sampai 5 poin; diketuk memperlihatkan perhitungan
    const eks = page.getByTestId("makro-eksekutif").locator("> li");
    expect(await eks.count()).toBeGreaterThanOrEqual(3); expect(await eks.count()).toBeLessThanOrEqual(5);
    const pertama = eks.first(); await pertama.locator("summary").click();
    await expect(pertama.getByTestId("poin-hitung")).toBeVisible();
    // dua keadaan, tabel indikator, per fase, sensitivitas
    await expect(page.getByTestId("makro-dua-skenario")).toContainText("Tanpa proyek");
    await expect(page.getByTestId("makro-tabel").locator("tbody tr")).toHaveCount(5);
    await expect(page.getByTestId("makro-tabel")).toContainText("Inflasi lokal");
    await expect(page.getByTestId("makro-per-fase")).toContainText("Pembangunan");
    await expect(page.getByTestId("makro-per-fase")).toContainText("Operasi");
    await expect(page.getByTestId("makro-sensitivitas")).toContainText("Pesimis");
    await expect(page.getByTestId("makro-sensitivitas")).toContainText("Optimis");
    // tujuh aspek inti dapat dibuka; pelengkap dilipat dan jujur
    await expect(page.getByTestId("makro-aspek-inti").locator("> li")).toHaveCount(7);
    await klik(page.getByTestId("makro-pelengkap").locator("> summary"));
    await expect(page.getByTestId("makro-aspek-pelengkap").locator("> li")).toHaveCount(3);
    // kerangka berpikir dan asumsi
    await klik(page.getByTestId("makro-kerangka").locator("> summary"));
    await expect(page.getByTestId("makro-pembeda")).toContainText("Dengan−tanpa");
    await klik(page.getByTestId("makro-asumsi").locator("> summary"));
    await expect(page.getByTestId("makro-asumsi")).toContainText("Garis dasar");
    // grafik (bila ada selisih) atau kalimat jujur
    expect(await page.getByTestId("makro-grafik").count() + await page.getByTestId("makro-grafik-kosong").count()).toBe(1);
    // tidak meluap ke samping dan tidak memuat istilah mentah
    const lebih = await m.evaluate(e => { const r = e.getBoundingClientRect(); return [...e.querySelectorAll("*")].filter(x => { const b = x.getBoundingClientRect(); return b.width > 0 && (b.right > r.right + 1 || b.left < r.left - 1) && !x.closest(".rsm-gulir, svg"); }).map(x => `${x.tagName}.${(x as HTMLElement).className}: ${Math.round(x.getBoundingClientRect().right - r.right)}`); });
    expect(lebih, "elemen yang meluap").toEqual([]);
    const teks = await m.innerText();
    expect(teks).not.toMatch(/NaN|undefined|Infinity|\$\{|\bp10\b|\bp90\b/);
    await m.scrollIntoViewIfNeeded();
    for (const id of ["makro-dua-skenario", "makro-grafik", "makro-tabel", "makro-per-fase", "makro-sensitivitas", "makro-aspek", "makro-kerangka"]) {
      const e = page.getByTestId(id); if (await e.count()) { await e.scrollIntoViewIfNeeded(); await e.screenshot({ path: `test-results-permainan/makro-${templat}-${info.project.name}-${id}.png` }); }
    }
  });
}
