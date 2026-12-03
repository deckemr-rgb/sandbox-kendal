
import { expect, test, type Page } from "../../web/node_modules/@playwright/test";
import program from "../../contracts/kendal/program.json";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";

const api = "/api/v3/kendal";
const pdrb = {
  metric_id: "pdrb_adhk_2010", label: "PDRB Kendal atas dasar harga konstan 2010",
  status: "available", unit: "miliar IDR", publisher: "BPS Kabupaten Kendal",
  points: [30000, 31000, 31800, 33000, 35100].map((value, index) => ({
    year: 2020 + index, value: String(value), status: index === 4 ? "sangat sementara" : "resmi",
  })),
};
const catalog = {...program, package_id: "fixture-ui", prefill: {
  project_id: {value: "pelabuhan-kendal", source_id: "fixture"},
  tariff: {value: "1250", unit: "IDR/TEU", lower: "1000", upper: "1500", reason: "Rentang fixture",
    owner: "Tim pasar", source_id: "fixture", evidence_class: "synthetic"},
}};
const point = (value: string | null, unit: string, status: string, reason_codes: string[] = []) => ({value, unit, status, reason_codes});
const finance = {metrics: {fnpv: point("0", "IDR", "computed"), firr: point(null, "%", "missing_input", ["IRR_NONUNIQUE"]),
  funding_gap: point("900000000", "IDR", "computed")}, phases: [], annual: [], reconciliation: [],
  published_reference: {case_id: "12-S-B-rencana"}};
const result = {
  finance, status: "partial", phase_schedule: [{phase_id: "PH1", operation_year: 2028}], end_year: 2061,
  activity: {metrics: [], ledger: [], diagnostics: {}}, regional: {metrics: [], diagnostics: {}},
  environment: {metrics: [], diagnostics: {}},
  annual_comparison: [{year: 2028, metric_id: "throughput", geography_id: "33.24", unit: "TEU",
    baseline: "0", scenario: "0", delta: "0", status: "computed", source_ids: ["fixture"]}],
  policy: [{dimension: "Keuangan", metric_id: "fnpv", status: "computed", value: "0", unit: "IDR",
    source_ids: ["fixture"], responsible_party: "Tim pendanaan", timing: "Sebelum pembiayaan",
    monitoring: "Rekonsiliasi arus kas"}], horizons: [],
};

async function fit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test("snapshot adalah layar pertama dan tren memakai seri dari API", async ({page}, info) => {
  await page.route("**" + api + "/snapshot", route => route.fulfill({json: {
    snapshot_id: "fixture-snapshot", cutoff_at: program.cutoff_at, status: "partial",
    manifest_hash: "fixture-hash", layer_ids: [], layers: [], sources: [], series: [pdrb],
  }}));
  await page.goto("/");
  await expect(page.getByRole("heading", {name: "Kondisi Kendal", exact: true})).toBeVisible({timeout: 12_000});
  await expect(page.getByText("30 November 2026", {exact: true}).first()).toBeVisible();
  await expect(page.getByRole("link", {name: "Buka simulasi Pelabuhan Kendal"})).toHaveCount(1);
  const frame = page.locator(".kc-map-frame").first();
  const bounds = await frame.boundingBox();
  expect(bounds!.y).toBeLessThan(page.viewportSize()!.height / 2);
  expect(bounds!.height).toBeGreaterThan(280);
  await expect(page.getByRole("heading", {name: "Tren PDRB Kendal"})).toBeVisible();
  await page.getByText("Lihat angka dan sumber").click();
  await expect(page.getByRole("row").filter({hasText: "35.100"})).toContainText("sangat sementara");
  await page.getByText("Lihat angka dan sumber").click();
  const accessibility = await new AxeBuilder({page}).include(".kd-rail").include(".kd-heading").include(".kd-trend")
    .withRules(["color-contrast", "button-name", "link-name", "label"]).analyze();
  expect(accessibility.violations).toEqual([]);
  await fit(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(frame.locator("[data-map-mode]")).toHaveAttribute("data-map-mode", /3d|fallback/, {timeout: 35_000});
  await page.screenshot({path: info.outputPath("kondisi.png"), animations: "disabled"});
});

test("simpan default, rekam patch dan override, klon lalu buka hasil parsial", async ({page}, info) => {
  const posts: Record<string, unknown>[] = [];
  const versions = new Map<string, Record<string, unknown>>();
  let storedRun: Record<string, unknown>;
  await page.route("**" + api + "/**", route => {
    const pathname = new URL(route.request().url()).pathname.slice(api.length);
    const post = route.request().method() === "POST";
    if (pathname === "/program") return route.fulfill({json: catalog});
    if (pathname === "/proposals" && post) {
      const body = route.request().postDataJSON();
      posts.push(body);
      const version = (body.parent_version ?? 0) + 1;
      const proposal_ref = body.proposal_id + "@" + version;
      const stored = {...body, version, proposal_ref};
      versions.set(proposal_ref, stored);
      return route.fulfill({status: 201, json: stored});
    }
    if (pathname.startsWith("/proposals/")) {
      return route.fulfill({json: versions.get(decodeURIComponent(pathname.split("/").at(-1)!))});
    }
    if (pathname === "/runs" && post) {
      storedRun = {run_id: "kendal-ui-fixture", proposal_ref: route.request().postDataJSON().proposal_ref,
        status: "partial", result, manifest: {result_hash: "fixture-result", input_hash: "fixture-input"}};
      return route.fulfill({status: 201, json: storedRun});
    }
    if (pathname.endsWith("/context")) return route.fulfill({json: {case_id: "program-14", method_id: "ui-fixture"}});
    if (pathname.endsWith("/replay")) return route.fulfill({json: {matches: true, result_hash: "fixture-result"}});
    if (pathname.endsWith("/kendal-ui-fixture")) return route.fulfill({json: storedRun});
    return route.fulfill({status: 404});
  });
  await page.goto("/pelabuhan");
  await expect(page.getByRole("heading", {name: "Pelabuhan Kendal", exact: true})).toBeVisible();
  await page.getByRole("button", {name: "Simpan versi usulan"}).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({case_id: "program-12", groups: {}, patches: [], shocks: {}, parent_version: null});
  await expect(page.getByRole("status").filter({hasText: "Versi 1 tersimpan"})).toBeVisible();
  await page.getByLabel("Kasus program").selectOption("program-14");
  await page.getByText("Pengaturan tekanan").click();
  await page.getByLabel("Pengali permintaan").fill("0.8");
  await page.getByRole("link", {name: "Input"}).click();
  for (const group of program.groups) await expect(page.getByText(group.title, {exact: true})).toBeVisible();
  await page.getByText("Pasar dan jaringan", {exact: true}).click();
  await expect(page.getByText("Rentang fixture")).toBeVisible();
  await expect(page.getByText("Tim pasar")).toBeVisible();
  await page.getByLabel("Tarif · nilai usulan").fill("1300");
  await page.getByRole("link", {name: "Tapak dan desain"}).click();
  await page.getByLabel("Nama objek").fill("Poligon uji");
  await page.getByLabel("GeoJSON tapak").fill(JSON.stringify({type: "Polygon", coordinates: [
    [[110.25,-6.94],[110.252,-6.94],[110.252,-6.938],[110.25,-6.94]],
  ]}));
  await page.getByRole("button", {name: "Impor GeoJSON"}).click();
  await page.getByRole("button", {name: "Simpan versi perubahan"}).click();
  await page.getByRole("button", {name: "Simpan versi usulan"}).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toMatchObject({case_id: "program-14", parent_version: 1, groups: {market: {tariff: "1300"}},
    shocks: {demand_multiplier: "0.8"}, patches: [{operation: "add", name: "Poligon uji"}]});
  await expect(page.getByRole("status").filter({hasText: "Versi 2 tersimpan"})).toBeVisible();
  await page.getByRole("button", {name: "Klon versi"}).click();
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2]).toMatchObject({parent_version: null, clone_from: posts[1].proposal_id + "@2"});
  await expect(page.getByRole("status").filter({hasText: "Versi 1 tersimpan"})).toBeVisible();
  await page.getByRole("button", {name: "Jalankan simulasi"}).click();
  await expect(page.getByRole("heading", {name: "Hasil simulasi tersimpan"})).toBeVisible();
  await expect(page.getByText("IRR_NONUNIQUE").first()).toBeVisible();
  await expect(page.getByText("Rp0", {exact: true}).first()).toBeVisible();
  await expect(page.getByText("Tim pendanaan")).toBeVisible();
  await page.getByText("Angka rujukan publikasi FS").click();
  await expect(page.getByText("Register angka rujukan belum tersedia dalam hasil ini.")).toBeVisible();
  await page.getByText("Angka rujukan publikasi FS").click();
  await expect(page.getByRole("link", {name: "CSV", exact: true})).toHaveAttribute("href", api + "/runs/kendal-ui-fixture/export/csv");
  await page.getByRole("button", {name: "Verifikasi replay"}).click();
  await expect(page.getByText("Hash hasil cocok.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", {name: "Hasil simulasi tersimpan"})).toBeVisible();
  await expect(page.getByText("Poligon uji · Usulan baru · Tahap 1")).toBeVisible();
  await fit(page);
  await expect(page.getByLabel("Editor tapak").locator("[data-map-mode]")).toHaveAttribute("data-map-mode", /3d|fallback/, {timeout: 35_000});
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({path: info.outputPath("pelabuhan.png"), animations: "disabled"});
  await page.locator("#hasil").screenshot({path: info.outputPath("hasil.png"), animations: "disabled"});
});

test("kegagalan snapshot dan WebGL tetap memiliki pemilih wilayah lewat keyboard", async ({page}) => {
  await page.route("**" + api + "/snapshot", route => route.fulfill({status: 503, json: {message: "Tidak tersedia"}}));
  await page.addInitScript(() => {
    const old = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {value: function (type: string, ...args: unknown[]) {
      return type.startsWith("webgl") ? null : Reflect.apply(old, this, [type, ...args]);
    }});
  });
  await page.goto("/");
  await expect(page.getByRole("button", {name: "Muat ulang snapshot"})).toBeVisible();
  await expect(page.getByRole("img", {name: "Batas wilayah Kendal dua dimensi"})).toBeVisible();
  const district = page.getByRole("combobox", {name: "Kecamatan", exact: true});
  await expect(district.locator("option").nth(1)).toBeAttached();
  await district.focus();
  await expect(district).toBeFocused();
  await page.getByRole("searchbox", {name: "Cari wilayah atau objek"}).fill("Sukorejo");
  await page.getByRole("button", {name: "Sukorejo · 33.24.03", exact: true}).press("Enter");
  const villages = page.getByRole("combobox", {name: "Desa atau kelurahan", exact: true});
  await expect(villages).toBeVisible();
  const [selected] = await villages.selectOption({index: 1});
  expect(selected).toMatch(/^33\.24\.03\./);
  await expect(page.locator('svg [data-region-id="' + selected + '"]')).toBeAttached();
  await fit(page);
});

test("deep link Kabupaten dan dua rute riwayat tetap membuka aplikasi lama", async ({page}) => {
  await page.goto("/?run=county-dec-ux");
  await expect(page.getByRole("link", {name: "Usulan", exact: true})).toBeVisible();
  await page.goto("/riwayat/kabupaten");
  await expect(page.getByRole("link", {name: "Usulan", exact: true})).toBeVisible();
  await page.goto("/riwayat/pelabuhan");
  await expect(page.getByRole("heading", {name: "Bandingkan skenario"})).toBeVisible();
});
