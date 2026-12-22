import { expect, test, type Route } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Perbaikan dari tinjauan UX independen (KS-32). Respons dasar tetap fixture beku KS-00.
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, "../../contracts/fixtures/kendal-v4/api", name + ".json"), "utf8")).response;
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const emptyDiagnosis = () => {
  const b = fixture("diagnoses-get");
  b.gaps = [{ ...b.gaps[0], need: null, effective_access: null, target: null, gap_pp: null, data_quality: "tidak_ada", status: "missing_input" }];
  b.priority_list = [];
  return b;
};

test.describe("perbaikan UX", () => {
  test("perbaikan-tapak: tidak ada kesepakatan bawaan, label dijelaskan, kode mentah tidak tampil", async ({ page }) => {
    let sent: any = null;
    await page.route("**/api/v4/kendal/site-comparisons", async route => { sent = route.request().postDataJSON(); await route.continue(); });
    await page.goto("/atlas/simulasi/diagnosis/tapak");
    await expect(page.getByLabel(/Disepakati oleh/)).toHaveValue("");
    await expect(page.getByText(/Isi hanya bila toleransi di atas sudah disepakati/)).toBeVisible();
    await expect(page.getByText(/tidak boleh ada dampak tambahan/)).toBeVisible();
    await expect(page.getByTestId("hasil-preferensi").getByRole("heading", { level: 2 })).toHaveText("Hasil preferensi: Dahulukan A");
    await expect(page.getByTestId("hasil-preferensi")).toContainText("Toleransi usulan, belum disepakati");
    await expect.poll(() => sent?.tolerance_set?.label).toBe("usulan");
    expect(sent.tolerance_set.agreed_by).toBeNull();
  });

  test("perbaikan-kosong-nol: legenda tanpa data, baseline tanpa proyek, jumlah terdampak tanpa sumber", async ({ page }) => {
    await page.route("**/api/v4/kendal/diagnoses/*", route => json(route, emptyDiagnosis()));
    await page.goto("/atlas/simulasi/diagnosis");
    const legend = page.getByTestId("legenda");
    await expect(legend.getByTestId("legenda-kosong")).toContainText("Belum tersedia");
    await expect(legend).not.toContainText("0–0");
    const body = fixture("diagnoses-get");
    body.options.push({ alt_id: "alt-0", diagnosis_id: body.diagnosis_id, kind: "tanpa_proyek", relocation: "tanpa", costs: { investasi: "0" }, benefits: { additional_people_served: 0 }, excluded_reasons: [] });
    await page.unroute("**/api/v4/kendal/diagnoses/*");
    await page.route("**/api/v4/kendal/diagnoses/*", route => json(route, body));
    await page.reload();
    await expect(page.getByTestId("catatan-baseline").first()).toContainText("bukan data kosong");
    // tapak: 0 tanpa sumber = tidak diketahui; dengan sumber = 0 terukur
    await page.goto("/atlas/simulasi/diagnosis/tapak");
    await expect(page.getByTestId("panel-b")).toContainText("penyewa tidak diketahui");
    await expect(page.getByTestId("panel-b")).toContainText("usaha tidak diketahui");
    await expect(page.getByTestId("panel-b")).not.toContainText("0 penyewa");
    const cmp = fixture("site-comparisons");
    cmp.b_group[0].affected.source_ids = ["src-sintetis-1"];
    await page.route("**/api/v4/kendal/site-comparisons", route => json(route, cmp));
    await page.reload();
    await expect(page.getByTestId("panel-b")).toContainText("0 penyewa");
  });

  test("perbaikan-validasi-zona: kode zona tidak sah ditolak inline tanpa memanggil layanan", async ({ page }) => {
    let posts = 0;
    await page.route("**/api/v4/kendal/diagnoses", async route => { posts++; await route.continue(); });
    await page.goto("/atlas/simulasi/diagnosis");
    await expect(page.getByTestId("tabel-padanan")).toBeVisible();
    const before = posts;
    await page.getByTestId("zona").fill("abc");
    await page.getByRole("button", { name: /Jalankan diagnosis/ }).click();
    await expect(page.getByTestId("zona-bantuan")).toContainText("Kode zona tidak sah");
    await expect(page.getByTestId("zona")).toHaveAttribute("aria-invalid", "true");
    expect(posts).toBe(before);
    await page.getByTestId("zona").fill("33.24.02.2005");
    await page.getByRole("button", { name: /Jalankan diagnosis/ }).click();
    await expect.poll(() => posts).toBe(before + 1);
  });

  test("perbaikan-responsif: ID panjang tidak membuat halaman melebar dan tabel digulir dalam wilayah berlabel", async ({ page }) => {
    const body = fixture("diagnoses-get");
    const long = "diag-711d5e06505e5d78fdb2.33.24.01.2001.kesehatan.tanpa_proyek.sangat.panjang.sekali.tanpa.spasi";
    body.options[0].alt_id = long; body.priority_list[0].options[0] = long;
    await page.route("**/api/v4/kendal/diagnoses/*", route => json(route, body));
    await page.goto("/atlas/simulasi/diagnosis");
    await expect(page.getByTestId("tabel-padanan")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    const region = page.getByRole("region", { name: /Tabel padanan peta/ });
    await expect(region).toBeVisible();
    await expect(region.getByRole("columnheader", { name: "Kualitas data" })).toBeVisible();
    await expect(page.getByText(/Tabel dapat digulir ke samping/).first()).toBeVisible();
  });

  test("perbaikan-aksesibilitas: semua aturan axe tanpa pelanggaran serius pada diagnosis (titik tanpa nilai)", async ({ page }) => {
    await page.route("**/api/v4/kendal/diagnoses/*", route => json(route, emptyDiagnosis()));
    await page.goto("/atlas/simulasi/diagnosis");
    await expect(page.getByTestId("titik-zona")).toHaveAttribute("aria-label", /belum tersedia/i);
    const result = await new AxeBuilder({ page }).include("#k4-root").analyze();
    const bad = result.violations.filter(v => v.impact === "serious" || v.impact === "critical");
    expect(bad.map(v => v.id + ": " + v.nodes.map(n => n.target.join(" ")).join(" | "))).toEqual([]);
  });

  test("perbaikan-galat-403: pesan menyebut peran yang boleh", async ({ page }) => {
    await page.route("**/api/v4/kendal/diagnoses", route => json(route, { code: "forbidden_role", message: "Peran tidak berwenang untuk menjalankan diagnosis.", fields: {} }, 403));
    await page.goto("/atlas/simulasi/diagnosis");
    const advice = page.getByTestId("saran-peran");
    await expect(advice).toContainText("Peran yang boleh");
    await expect(advice).toContainText("Analis");
  });

  test("perbaikan-penanda: data menjelaskan status Asumsi dan pintu masuk membedakan Sistem 1 dan 2", async ({ page }) => {
    await page.goto("/atlas/simulasi/data");
    await expect(page.getByTestId("catatan-status")).toContainText("Asumsi = belum diverifikasi lapangan");
    await expect(page.getByTestId("catatan-status")).toContainText("Apa yang nyata");
    await page.goto("/atlas/simulasi/klasik");
    const door = page.getByTestId("pintu-diagnosis");
    await expect(door).toContainText("Sistem 1");
    await expect(door).toContainText("Sistem 2");
    await expect(door.getByRole("link", { name: "portofolio pembangunan" })).toHaveAttribute("href", "/atlas/simulasi/portofolio");
  });
});
