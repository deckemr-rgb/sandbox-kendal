import { expect, test, type Page, type Route } from "../../web/node_modules/@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";

// Respons dibekukan KS-00 disajikan mock-api; varian kasus dibuat dari fixture yang sama lewat page.route.
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, "../../contracts/fixtures/kendal-v4/api", name + ".json"), "utf8")).response;
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function noOverflow(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide, "halaman tidak boleh bergulir ke samping").toBeLessThanOrEqual(1);
}
async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).include("#k4-root").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = result.violations.filter(v => v.impact === "serious" || v.impact === "critical");
  expect(bad.map(v => v.id + ": " + v.nodes.map(n => n.target.join(" ")).join(" | "))).toEqual([]);
}

test.describe("Data dan cakupan", () => {
  test("katalog 12 keluarga, matriks, sel kosong beralasan, satu bangunan dua layanan", async ({ page }) => {
    await page.goto("/atlas/simulasi/data");
    await expect(page.getByRole("heading", { level: 1, name: /Data dan cakupan/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Keluarga layanan" }).getByRole("listitem")).toHaveCount(12);
    await expect(page.getByTestId("banner-ilustratif")).toContainText("Ilustratif");
    // kosong bukan nol: kapasitas kesehatan belum tersedia beserta alasan, bukan angka 0
    const cell = page.getByRole("button", { name: /Kesehatan puskesmas \(sintetis\), Kapasitas: Belum tersedia/ });
    await expect(cell).toContainText("Belum tersedia");
    await expect(cell).not.toContainText(/\b0\b/);
    await cell.click();
    const trace = page.getByTestId("telusur-isi");
    await expect(trace).toContainText("sumber belum dikumpulkan");
    await expect(trace).toContainText("src-sintetis-1");
    await expect(trace).toContainText("Sumber sintetis untuk fixture");
    await expect(trace).toContainText("lisensi sintetis");
    // inventaris tersedia memuat jumlah
    await expect(page.getByRole("button", { name: /Kesehatan puskesmas \(sintetis\), Inventaris: Tersedia, 3/ })).toBeVisible();
    // keluarga tanpa cakupan tetap tampil dengan alasan
    await expect(page.getByTestId("baris-kosong")).toHaveCount(11);
    await expect(page.getByTestId("baris-kosong").first()).toContainText("Belum tersedia");
    // satu bangunan dua layanan, kapasitas kosong tetap tercatat
    const detail = page.getByTestId("detail-fasilitas");
    await expect(detail).toContainText("1 bangunan · 2 layanan");
    await expect(detail.getByTestId("layanan")).toHaveCount(2);
    await expect(detail).toContainText("240 kursi");
    await expect(detail).toContainText("kapasitas belum diketahui");
    await expect(detail).toContainText("Asumsi");
    await noOverflow(page);
    await axe(page);
  });

  test("keyboard: tab ke sel matriks dan Enter membuka penelusuran", async ({ page }) => {
    await page.goto("/atlas/simulasi/data");
    const cell = page.getByRole("button", { name: /Kesehatan puskesmas \(sintetis\), Jadwal/ });
    await cell.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("telusur-isi")).toContainText("Jadwal");
  });

  test("keadaan sebagian: katalog gagal, bagian lain tetap terbaca", async ({ page }) => {
    await page.route("**/api/v4/kendal/catalog", route => json(route, { code: "invalid_input", message: "Isian tidak sah.", fields: { "capacity.unit": "satuan wajib" }, run_id: null }, 422));
    await page.goto("/atlas/simulasi/data");
    await expect(page.getByTestId("sebagian")).toContainText("katalog");
    await expect(page.locator("#k4-root").getByRole("alert").first()).toContainText("Isian tidak sah.");
    await expect(page.locator("#k4-root").getByRole("alert").first()).toContainText("capacity.unit");
    await expect(page.getByTestId("matriks-cakupan")).toBeVisible();
    await page.unroute("**/api/v4/kendal/catalog");
    await page.getByRole("button", { name: /Coba lagi/ }).click();
    await expect(page.getByRole("list", { name: "Keluarga layanan" }).getByRole("listitem")).toHaveCount(12);
  });

  test("keadaan memuat terbaca teks", async ({ page }) => {
    await page.route("**/api/v4/kendal/coverage*", async route => { await new Promise(r => setTimeout(r, 1200)); await route.continue(); });
    await page.goto("/atlas/simulasi/data");
    await expect(page.getByRole("status").filter({ hasText: /Memuat/ }).first()).toBeVisible();
    await expect(page.getByTestId("matriks-cakupan")).toBeVisible();
  });
});

test.describe("Diagnosis dan prioritas", () => {
  test("peta, tabel padanan, legenda dan satuan bergerak bersama indikator", async ({ page }) => {
    await page.goto("/atlas/simulasi/diagnosis");
    await expect(page.getByRole("heading", { level: 1, name: /Diagnosis kesenjangan/ })).toBeVisible();
    await expect(page.getByTestId("banner-ilustratif")).toContainText("Ilustratif");
    const unit = page.getByTestId("satuan-aktif");
    await expect(unit).toContainText("Kesenjangan");
    await expect(unit).toContainText("poin persen");
    await expect(page.getByTestId("legenda")).toContainText("poin persen");
    await expect(page.getByTestId("tabel-padanan")).toContainText("Kesenjangan (poin persen)");
    await expect(page.getByTestId("titik-zona")).toHaveAttribute("aria-label", /Zona 33\.24\.01\.2001, Kesenjangan: 30 poin persen/);
    await expect(page.getByTestId("nilai-indikator")).toContainText("30");
    // ganti indikator: satuan, legenda, kepala tabel dan nilai peta berubah
    await page.getByRole("button", { name: "Akses efektif" }).click();
    await expect(unit).toContainText("skala 0–100");
    await expect(page.getByTestId("legenda")).toContainText("skala 0–100");
    await expect(page.getByTestId("tabel-padanan")).toContainText("Akses efektif (skala 0–100");
    await expect(page.getByTestId("titik-zona")).toHaveAttribute("aria-label", /Akses efektif: 18 skala/);
    await expect(page.getByTestId("nilai-indikator")).toContainText("18");
    await page.getByRole("button", { name: "Skor prioritas" }).click();
    await expect(unit).toContainText("skor");
    await expect(page.getByTestId("nilai-indikator")).toContainText("30");
    await noOverflow(page);
    await axe(page);
  });

  test("prioritas: penyebab belum ditentukan, konsekuensi belum tersedia (bukan nol), opsi", async ({ page }) => {
    await page.goto("/atlas/simulasi/diagnosis");
    const item = page.getByTestId("prioritas").first();
    await expect(item).toContainText("Penyebab belum dapat ditentukan");
    await expect(item).toContainText("data yang belum ada: jadwal");
    const consequence = item.getByTestId("konsekuensi");
    await expect(consequence).toContainText("Belum tersedia");
    await expect(consequence).toContainText("deret waktu tidak ada");
    await expect(consequence).not.toContainText(/(^|\s)0(\s|$)/);
    await expect(item.getByRole("list", { name: /Pilihan untuk peringkat 1/ }).getByRole("listitem")).toHaveCount(2);
    await expect(item).toContainText("Pakai aset tersedia");
    await expect(item).toContainText("Bangunan baru");
    await expect(item).toContainText("Berpotensi relokasi");
    await expect(page.getByText("Indikator tertahan")).toBeVisible();
    await expect(page.getByText("aturan belum disetujui")).toBeVisible();
  });

  test("opsi tanpa_proyek dan kenaikan konsekuensi tampil dari respons", async ({ page }) => {
    const body = fixture("diagnoses-get");
    body.options.push({ alt_id: "alt-0", diagnosis_id: body.diagnosis_id, kind: "tanpa_proyek", relocation: "tanpa", costs: { investasi: "0" }, benefits: {}, excluded_reasons: [] });
    body.priority_list[0].options.unshift("alt-0");
    body.priority_list[0].consequence_if_delayed = { value: 6, unit: "poin persen", horizon_years: 3, status: "computed", reason_codes: [] };
    await page.route("**/api/v4/kendal/diagnoses/*", route => json(route, body));
    await page.goto("/atlas/simulasi/diagnosis");
    const item = page.getByTestId("prioritas").first();
    await expect(item).toContainText("Tanpa proyek (pembanding)");
    await expect(item.getByTestId("konsekuensi")).toContainText("+6 poin persen");
  });

  test("keyboard: titik peta fokus dan Enter menyorot baris tabel", async ({ page }) => {
    await page.goto("/atlas/simulasi/diagnosis");
    const point = page.getByTestId("titik-zona");
    await point.focus();
    await expect(point).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(point).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("tabel-padanan").locator("tr[data-selected=true]")).toHaveCount(1);
  });

  test("gagal: galat 422 dari layanan terbaca dengan kolomnya dan bisa dicoba lagi", async ({ page }) => {
    await page.route("**/api/v4/kendal/diagnoses", route => json(route, { code: "invalid_input", message: "Isian tidak sah.", fields: { zone_ids: "zona wajib" }, run_id: null }, 422));
    await page.goto("/atlas/simulasi/diagnosis");
    const alert = page.locator("#k4-root").getByRole("alert");
    await expect(alert).toContainText("Diagnosis gagal dimuat");
    await expect(alert).toContainText("zona wajib");
    await expect(page.getByTestId("tabel-padanan")).toHaveCount(0);
  });

  test("sebagian: titik fasilitas gagal, tabel tetap ada dan zona tanpa koordinat disebut", async ({ page }) => {
    await page.route("**/api/v4/kendal/facilities?*", route => json(route, { code: "http_500", message: "Layanan fasilitas sedang gangguan.", fields: {} }, 500));
    await page.goto("/atlas/simulasi/diagnosis");
    await expect(page.getByTestId("sebagian")).toContainText("titik fasilitas");
    await expect(page.getByTestId("tabel-padanan")).toBeVisible();
    await expect(page.getByTestId("tanpa-koordinat")).toContainText("33.24.01.2001");
  });

  test("memuat: proses diagnosis berjalan terbaca teks lalu selesai", async ({ page }) => {
    let polls = 0;
    await page.route("**/api/v4/kendal/diagnoses/*", route => (++polls < 2 ? json(route, { run_id: "diag-sintetis-1", status: "running", error: null }) : json(route, fixture("diagnoses-get"))));
    await page.goto("/atlas/simulasi/diagnosis");
    await expect(page.getByRole("status").filter({ hasText: /Memuat diagnosis/ })).toBeVisible();
    await expect(page.getByTestId("tabel-padanan")).toBeVisible({ timeout: 15000 });
  });
});

test.describe("Perbandingan tapak", () => {
  test("contoh sintetis: A didahulukan dan B tetap terlihat dengan alasan", async ({ page }) => {
    await page.goto("/atlas/simulasi/diagnosis/tapak");
    const result = page.getByTestId("hasil-preferensi");
    await expect(result).toContainText("Dahulukan A");
    await expect(result).toHaveAttribute("data-result", "DAHULUKAN_A");
    await expect(result).not.toContainText("DAHULUKAN_A");
    await expect(result.getByTestId("alasan")).toBeVisible();
    await expect(result).toContainText("Dalam toleransi");
    await expect(page.getByTestId("panel-a")).toContainText("Pakai aset tersedia");
    await expect(page.getByTestId("panel-b")).toContainText("Bangunan baru");
    await expect(page.getByTestId("panel-b")).toContainText("18 rumah tangga");
    await expect(page.getByTestId("banner-ilustratif")).toBeVisible();
    await noOverflow(page);
    await axe(page);
  });

  const base = () => fixture("site-comparisons");
  const cases: { name: string; mutate: (b: any) => void; title: RegExp; extra?: RegExp }[] = [
    { name: "2 selisih tepat di batas", mutate: b => { b.preference.deltas = [{ indicator_id: "additional_people_served", lo: 10, hi: 10 }, { indicator_id: "travel_time_saving_min", lo: 2, hi: 2 }]; }, title: /Dahulukan A/, extra: /Dalam toleransi/ },
    { name: "3 rentang melintasi batas", mutate: b => { b.preference = { ...b.preference, result: "TELAAH", deltas: [{ indicator_id: "additional_people_served", lo: 4, hi: 14 }, { indicator_id: "travel_time_saving_min", lo: 1, hi: 1 }], reason_codes: ["rentang_melintasi_batas"] }; }, title: /Perlu ditelaah/, extra: /Melampaui toleransi/ },
    { name: "4 A melanggar batas kelompok rentan", mutate: b => { b.preference = { ...b.preference, result: "TELAAH", reason_codes: ["batas_kelompok_rentan_dilanggar_A"] }; }, title: /Perlu ditelaah/, extra: /batas kelompok rentan dilanggar A/ },
    { name: "5 dampak kelompok belum diketahui", mutate: b => { b.preference = { ...b.preference, result: "TELAAH", reason_codes: ["dampak_kelompok_belum_diketahui"] }; }, title: /Perlu ditelaah/, extra: /dampak kelompok belum diketahui/ },
    { name: "6 selisih besar dengan beban sosial", mutate: b => { b.preference = { ...b.preference, result: "TAMPILKAN_KEDUANYA", social_burden: { households: 18 }, deltas: [{ indicator_id: "additional_people_served", lo: 40, hi: 40 }, { indicator_id: "travel_time_saving_min", lo: 5, hi: 5 }] }; }, title: /Tampilkan keduanya/, extra: /18 rumah tangga berpotensi direlokasi/ },
    { name: "7 kelompok B kosong", mutate: b => { b.b_group = []; b.preference = { ...b.preference, result: "A_TUNGGAL", b_shown: false, deltas: [] }; b.panel_b_reason = "Tidak ada tapak B yang lolos penapisan; diperiksa: zonasi, bahaya, kepemilikan."; }, title: /Hanya A tersedia/, extra: /Tidak ada tapak B yang lolos penapisan/ },
    { name: "F-TOL belum disepakati", mutate: b => { b.preference = { ...b.preference, result: "TELAAH", label: "usulan—belum disepakati", uncapped_result: "DAHULUKAN_A" }; }, title: /Perlu ditelaah/, extra: /usulan—belum disepakati/ },
    { name: "tanpa toleransi", mutate: b => { b.preference = { ...b.preference, result: "DITOLAK", reason_codes: ["butuh_toleransi"], deltas: [] }; }, title: /Perbandingan ditolak/, extra: /butuh toleransi yang disepakati/ },
  ];
  for (const c of cases) {
    test("F-PREF kasus " + c.name, async ({ page }) => {
      const body = base();
      c.mutate(body);
      await page.route("**/api/v4/kendal/site-comparisons", route => json(route, body));
      await page.goto("/atlas/simulasi/diagnosis/tapak");
      const result = page.getByTestId("hasil-preferensi");
      await expect(result.getByRole("heading", { level: 2 })).toContainText(c.title);
      if (c.extra) await expect(page.locator("main")).toContainText(c.extra);
    });
  }

  test("kelompok B kosong: panel B menyebut alasan, bukan kosong diam-diam", async ({ page }) => {
    const body = base();
    body.b_group = []; body.preference.result = "A_TUNGGAL"; body.preference.b_shown = false; body.panel_b_reason = "Tidak ada tapak B yang lolos penapisan.";
    await page.route("**/api/v4/kendal/site-comparisons", route => json(route, body));
    await page.goto("/atlas/simulasi/diagnosis/tapak");
    await expect(page.getByTestId("panel-b").getByTestId("panel-kosong")).toContainText("Belum tersedia");
    await expect(page.getByTestId("panel-b")).toContainText("Tidak ada tapak B yang lolos penapisan.");
  });

  test("gagal: galat layanan tampil dan formulir tetap dapat dipakai", async ({ page }) => {
    await page.route("**/api/v4/kendal/site-comparisons", route => json(route, { code: "forbidden_role", message: "Peran tidak berhak.", fields: {}, run_id: null }, 403));
    await page.goto("/atlas/simulasi/diagnosis/tapak");
    await expect(page.locator("#k4-root").getByRole("alert")).toContainText("Peran tidak berhak.");
    await expect(page.getByRole("button", { name: /Bandingkan/ })).toBeEnabled();
  });

  test("toleransi tanpa penyepakat dikirim sebagai usulan", async ({ page }) => {
    let sent: any = null;
    await page.route("**/api/v4/kendal/site-comparisons", async route => { sent = route.request().postDataJSON(); await route.continue(); });
    await page.goto("/atlas/simulasi/diagnosis/tapak");
    await page.getByLabel(/Disepakati oleh/).fill("");
    await page.getByRole("button", { name: /Bandingkan/ }).click();
    await expect.poll(() => sent?.tolerance_set?.label).toBe("usulan");
    expect(sent.tolerance_set.agreed_by).toBeNull();
  });
});

test.describe("Pemeriksaan hunian", () => {
  test("tanpa calon layak: headline, calon gagal dan perlu verifikasi tidak berlabel layak", async ({ page }) => {
    await page.goto("/atlas/simulasi/diagnosis/hunian");
    await expect(page.getByTestId("headline-hunian").getByRole("heading", { level: 2 })).toHaveText("Belum ada hunian layak terverifikasi");
    await expect(page.getByTestId("kapasitas")).toContainText("sisa kebutuhan 18");
    await expect(page.getByTestId("headline-hunian")).toContainText("belum ada urutan");
    const calon = page.getByTestId("calon");
    await expect(calon).toHaveCount(2);
    await expect(calon.nth(0)).toContainText("Gagal");
    await expect(calon.nth(0)).toContainText("Belum berlabel layak");
    await expect(calon.nth(1)).toContainText("Perlu verifikasi");
    await expect(calon.nth(1)).toContainText("belum ada bukti");
    await expect(page.getByTestId("banner-ilustratif")).toBeVisible();
    await noOverflow(page);
    await axe(page);
  });

  test("calon lolos: urutan dan kebutuhan terpenuhi", async ({ page }) => {
    const body = fixture("housing-checks");
    body.overall.H2 = "lolos"; body.ranking = ["H2"]; body.feasible_ids = ["H2"];
    body.combination = { unit_count: 24, remaining_need: 0, need_met: true }; body.headline = null;
    await page.route("**/api/v4/kendal/housing-checks", route => json(route, body));
    await page.goto("/atlas/simulasi/diagnosis/hunian");
    await expect(page.getByTestId("headline-hunian").getByRole("heading", { level: 2 })).toContainText("Calon hunian layak terdekat: H2");
    await expect(page.getByTestId("urutan")).toContainText("H2");
    await expect(page.getByTestId("kapasitas")).toContainText("terpenuhi");
  });

  test("kapasitas kurang menyebut sisa kebutuhan dan tidak menyatakan terpenuhi", async ({ page }) => {
    const body = fixture("housing-checks");
    body.overall = { H1: "lolos", H2: "lolos" }; body.ranking = ["H1", "H2"]; body.feasible_ids = ["H1", "H2"];
    body.combination = { unit_count: 12, remaining_need: 6, need_met: false };
    await page.route("**/api/v4/kendal/housing-checks", route => json(route, body));
    await page.goto("/atlas/simulasi/diagnosis/hunian");
    await expect(page.getByTestId("kapasitas")).toContainText("sisa kebutuhan 6");
    await expect(page.getByTestId("headline-hunian")).toContainText("Kebutuhan belum terpenuhi");
  });

  test("gagal: galat terbaca dan dapat dicoba lagi", async ({ page }) => {
    await page.route("**/api/v4/kendal/housing-checks", route => route.abort("failed"));
    await page.goto("/atlas/simulasi/diagnosis/hunian");
    await expect(page.locator("#k4-root").getByRole("alert")).toContainText("Layanan tidak dapat dihubungi");
    await page.unroute("**/api/v4/kendal/housing-checks");
    await page.getByRole("button", { name: /Coba lagi/ }).click();
    await expect(page.getByTestId("headline-hunian")).toBeVisible();
  });
});

test("navigasi antarhalaman lewat tab dapat dicapai dengan keyboard", async ({ page }) => {
  await page.goto("/atlas/simulasi/data");
  const tabs = page.getByRole("navigation", { name: "Halaman diagnosis wilayah" });
  await expect(tabs.getByRole("link", { name: "Data dan cakupan" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Pemeriksaan hunian" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/diagnosis\/hunian/);
  await expect(page.getByTestId("halaman-hunian")).toBeVisible();
});

test("API v4: coverage tanpa snapshot_id, snapshot dari respons dipakai, header peran pada panggilan tulis", async ({ page }) => {
  const seen: { url: string; role?: string; body?: any }[] = [];
  page.on("request", r => { if (r.url().includes("/api/v4/kendal/")) seen.push({ url: r.url().split("/api/v4/kendal")[1], role: r.headers()["x-sandbox-role"], body: r.method() === "POST" ? r.postDataJSON() : undefined }); });
  await page.goto("/atlas/simulasi/diagnosis");
  await expect(page.getByTestId("tabel-padanan")).toBeVisible();
  expect(seen.find(s => s.url.startsWith("/coverage"))?.url).toBe("/coverage");
  const post = seen.find(s => s.url === "/diagnoses");
  expect(post?.role).toBe("analis");
  expect(post?.body.snapshot_id).toBe("snap-sintetis-0001");
  await page.goto("/atlas/simulasi/diagnosis/hunian");
  await expect(page.getByTestId("headline-hunian")).toBeVisible();
  expect(seen.find(s => s.url === "/housing-checks")?.role).toBe("petugas_perumahan");
  await page.goto("/atlas/simulasi/diagnosis/tapak");
  await expect(page.getByTestId("hasil-preferensi")).toBeVisible();
  expect(seen.find(s => s.url === "/site-comparisons")?.role).toBe("perencana");
});

test("diagnosis missing_input nyata: dijelaskan, tanpa angka, tetap menawarkan opsi pembanding", async ({ page }) => {
  const body = fixture("diagnoses-get");
  Object.assign(body, { status: "missing_input", data_quality: "tidak_ada", mode: "keputusan", gaps: [{ ...body.gaps[0], need: null, effective_access: null, target: null, gap_pp: null, data_quality: "tidak_ada", status: "missing_input" }], priority_list: [], options: [], held_indicators: [{ indicator_id: "kesehatan:layanan:target_cakupan", reason_codes: ["ATURAN_TIDAK_ADA"] }] });
  await page.route("**/api/v4/kendal/diagnoses/*", route => json(route, body));
  await page.goto("/atlas/simulasi/diagnosis");
  await expect(page.getByTestId("belum-dihitung")).toContainText("Belum ada aturan teori yang disetujui");
  await expect(page.getByTestId("nilai-indikator")).toContainText("Belum tersedia");
  await expect(page.getByTestId("nilai-indikator")).not.toContainText(/\d/);
  await expect(page.getByTestId("banner-ilustratif")).toHaveCount(0);
});

test("403 dari layanan: pesan jelas dan peran dapat diganti", async ({ page }) => {
  await page.route("**/api/v4/kendal/diagnoses", route => json(route, { code: "forbidden_role", message: "Peran tidak berwenang untuk menjalankan diagnosis.", fields: {} }, 403));
  await page.goto("/atlas/simulasi/diagnosis");
  await expect(page.locator("#k4-root").getByRole("alert")).toContainText("Peran tidak berwenang");
  await expect(page.getByTestId("peran")).toBeVisible();
});
