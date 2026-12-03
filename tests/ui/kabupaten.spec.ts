
import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "../../web/node_modules/@playwright/test";
import AxeBuilder from "../../web/node_modules/@axe-core/playwright";
import examples from "../../contracts/county/examples.json";
import catalog from "../../contracts/county/metrics.json";
import hand from "../../contracts/county/fixtures/hand.json";
import fixtureGeography from "../../contracts/county/fixtures/geography.json";
const geo = { ...fixtureGeography, source: { version: "fixture-geo", sha256: "fixture-geo-hash",
  boundaries: { kecamatan: { sha256: "batas-kecamatan" }, desa: { sha256: "batas-desa" } } } };
import type { RunBundle, RunRequest, Scenario, ScenarioDraft } from "../../web/app/kabupaten/county-contract";

const api = "/api/v2/county";
const source = examples.sources[0];
const handScenario = hand.scenarios[1];
const runIds = ["fixture-kopi", "fixture-energi"];
const value = (number: string) => ({ value: number, status: "illustrative" as const, reason_codes: [], source_ids: [source.source_id] });
const missing = { value: null, status: "missing_input" as const, reason_codes: ["inventory_missing"] };

async function mock(page: Page) {
  const scenarios = [...examples.scenarios] as Scenario[];
  const runs = new Map<string, RunBundle>();
  const requests: RunRequest[] = [];
  const downloads: string[] = [];
  await page.route("**/wilayah-data/indeks", route => route.fulfill({ json: geo }));
  await page.route(/\/wilayah-data\/.*(?:\.geojson|\.pmtiles)$/, route => route.fulfill({ status: 503 }));
  await page.route("**" + api + "/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice(api.length);
    if (path === "/metadata") return route.fulfill({ json: {
      contract_version: "county-v2", metrics: catalog, sources: examples.sources, geography_version: "fixture-geo",
    } });
    if (path === "/scenarios") {
      if (req.method() === "GET") return route.fulfill({ json: scenarios });
      const draft = req.postDataJSON() as ScenarioDraft;
      if (draft.label === "Tolak") return route.fulfill({ status: 422, json: {
        code: "invalid_scenario", message: "Periksa asumsi biaya", fields: { "inputs.capex_idr": "CAPEX perlu dikonfirmasi" },
      } });
      const version = scenarios.filter(s => s.scenario_id === draft.scenario_id).length + 1;
      const scenario = { ...draft, version, scenario_ref: draft.scenario_id + "@" + version };
      scenarios.push(scenario);
      return route.fulfill({ status: 201, json: scenario });
    }
    if (path.startsWith("/scenarios/")) {
      const scenario = scenarios.find(s => s.scenario_ref === decodeURIComponent(path.slice(11)));
      return route.fulfill({ status: scenario ? 200 : 404, json: scenario ?? { code: "missing", message: "Versi tidak ditemukan." } });
    }
    if (path === "/runs") {
      const input = req.postDataJSON() as RunRequest;
      requests.push(input);
      const selected = [input.baseline_ref, ...input.scenario_refs].map(ref => scenarios.find(s => s.scenario_ref === ref)!);
      const run_id = selected[0].project_id === "energi-plantaran" ? runIds[1] : runIds[0];
      const bundle: RunBundle = {
        run_id, status: "partial", baseline_ref: input.baseline_ref, scenarios: selected,
        manifest: {
          input_hash: "fixture-input", result_hash: "fixture-result", contract_version: "county-v2",
          model_version: "fixture-model", code_ref: "fixture-code", geography_version: "fixture-geo",
          geography_hash: "fixture-geo-hash", source_ids: [source.source_id], sources: [source],
        },
        comparisons: selected.slice(1).map(scenario => {
          const emission = scenario.kind === "stress" ? "17" : hand.expected.net_emissions;
          const emissionAt = (year: number) => year === 2029 ? emission : String(Number(emission) + 2);
          const spatial = Object.fromEntries([2029, 2030].map(year => [year, {
            county: { operation_fte: value(emissionAt(year)), emissions: value(emissionAt(year)) },
            districts: { [scenario.village_id.slice(0, -5)]: { operation_fte: value(emissionAt(year)), emissions: value(emissionAt(year)) } },
            villages: { [scenario.village_id]: { operation_fte: value(emissionAt(year)), emissions: value(emissionAt(year)) } },
            unallocated: { operation_fte: value("0"), emissions: value("0") }, outside: {},
          }]));
          return {
            scenario_ref: scenario.scenario_ref,
            annual: [2029, 2030].map(year => ({ year,
              values: { operation_fte: value(emissionAt(year)), emissions: value(emissionAt(year)), water: missing,
                supplier_va: value(hand.expected.supplier_va), land: value("0") },
              scenario_values: { emissions: value(String(Number(hand.expected.baseline_emissions) + Number(emissionAt(year)))) },
              baseline_values: { emissions: value(hand.expected.baseline_emissions) },
            })),
            spatial,
            summary: { fnpv: value(hand.expected.fnpv), firr: scenario.kind === "stress" ? missing : value(hand.expected.firr_percent),
              funding_peak: value(String(handScenario.inputs.capex_idr)), funding_gap: value(hand.expected.funding_gap),
              funding_gap_year: value(hand.expected.funding_gap_year) },
            horizons: [5, 10, 20, 30].map(years => ({ years, from_year: 2029, through_year: 2030, covered_years: 2, values: { operation_fte: value(emission) } })),
            policy: [{ dimension: "financial", status: "conditional", reason: "Gap belum ditutup",
              conditions: ["Gap puncak ≤ Rp0 · asumsi penyaringan"], responsible_party: "Bappeda", monitoring: ["Kas tahunan"] }],
            forecast: { status: "fallback", method: "Skenario struktural", reason: "Riwayat belum cukup", lower_multiplier: "0.72", upper_multiplier: "1.20" },
            reconciliation: {
              sensitivity: [{ factor: "capex", label: "CAPEX +25%", summary: { fnpv: value("-20") } }],
              intervals: { "2030": { emissions: { status: "illustrative", lower: value("8"), upper: value("16") } } },
              switches: [{ factor: "funding", unit: "IDR", criterion: "gap_zero_on_input_receipt_year", threshold: value("100") }],
              financing: [{ year: 2029, cashflow: value("-100"), committed: value("70"),
                balance_before_funding: value("-100"), balance_after_funding: value("-30") }],
            },
          };
        }),
      };
      runs.set(run_id, bundle);
      return route.fulfill({ status: 201, json: bundle });
    }
    const [, , id, action, format] = path.split("/");
    const bundle = runs.get(id);
    if (!bundle) return route.fulfill({ status: 404, json: { code: "not_found", message: "Run tersimpan tidak ditemukan." } });
    if (action === "context") return route.fulfill({ json: {
      run_id: id, metrics: catalog, geography: geo, geography_hash: bundle.manifest.geography_hash,
      geography_version: bundle.manifest.geography_version,
    } });
    if (action === "replay") return route.fulfill({ json: { run_id: id, input_hash: "fixture-input", result_hash: "fixture-result", matches: true } });
    if (action === "export") {
      downloads.push(id + "/" + format);
      const representations: Record<string, [string, string]> = {
        json: ["application/json", JSON.stringify(bundle)], csv: ["text/csv", "run_id,metric,value\n" + id + ",emissions,12"],
        html: ["text/html", "<h1>" + id + "</h1><p>emissions 12</p>"],
      };
      const [contentType, body] = representations[format];
      return route.fulfill({ contentType, body });
    }
    return route.fulfill({ json: bundle });
  });
  return { scenarios, requests, downloads };
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
}

test("runs both sectors and keeps year, map, table, exports and replay on the saved package", async ({ page, request }, info) => {
  const index = await request.get("/wilayah-data/indeks");
  expect(index.ok()).toBe(true);
  const full = await index.json();
  expect(full.kecamatan).toHaveLength(20);
  expect(full.desa).toHaveLength(286);

  const { requests, downloads } = await mock(page);
  await page.goto("/riwayat/kabupaten");
  await expect(page.getByRole("heading", { name: "Dampak investasi Kendal" })).toBeVisible();
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  await expect(page.getByText("fixture-kopi", { exact: true }).first()).toBeVisible();
  expect(requests[0]).toEqual({ baseline_ref: "kopi-sukorejo-baseline@1", scenario_refs: ["kopi-sukorejo-plan@1", "kopi-sukorejo-stress@1"] });
  await page.getByRole("button", { name: "Lingkungan", exact: true }).click();
  await expect(page.getByText(/Aset Atlas tidak tersedia/).first()).toBeVisible();
  await expect(page.getByRole("table", { name: "Rincian wilayah" })).toContainText("10");
  await expect(page.getByRole("table", { name: "Dampak tahun terpilih" })).toContainText("Data kurang");
  await expect(page.getByRole("table", { name: "Dampak tahun terpilih" })).toContainText("0");
  await page.getByLabel("Tahun kalender").selectOption("2030");
  await expect(page.getByRole("table", { name: "Rincian wilayah" })).toContainText("12");
  await expect(page.getByRole("table", { name: "Dampak tahun terpilih" })).toContainText("42");
  await page.getByLabel("Indikator seri tahunan").selectOption("emissions");
  await expect(page.getByRole("table", { name: "Proyeksi tahunan" })).toContainText("8 – 16");

  const district = page.getByRole("button", { name: "Buka kecamatan Sukorejo" });
  await district.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(district).toBeFocused();
  expect(await district.evaluate(e => getComputedStyle(e).outlineStyle)).not.toBe("none");
  await district.press("Enter");
  await expect(page.getByRole("heading", { name: "Kecamatan Sukorejo" })).toBeFocused();
  await page.getByRole("button", { name: "Pilih desa Sukorejo", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Desa Sukorejo" })).toBeFocused();
  await page.getByRole("button", { name: "Kembali ke kecamatan Sukorejo" }).press("Enter");
  await expect(page.getByRole("button", { name: "Pilih desa Sukorejo", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Kembali ke Kabupaten Kendal" }).press("Enter");
  await expect(district).toBeFocused();

  await expect(page.getByRole("table", { name: "Ambang perubahan keputusan" })).toContainText("100");
  await page.getByText("Saldo kas dan pencairan tahunan · IDR").click();
  await expect(page.getByRole("table", { name: "Saldo kas dan pencairan tahunan" })).toContainText("-30");
  await page.getByLabel("Indikator bukti").selectOption("firr");
  await expect(page.getByText("IRR finansial · Seluruh kalender")).toBeVisible();
  await expect(page.getByText("Gap puncak ≤ Rp0 · asumsi penyaringan")).toBeVisible();
  await expect(page.getByText("Riwayat belum cukup", { exact: false })).toBeVisible();
  await expect(page.getByRole("table", { name: "Kelayakan per skenario" })).toContainText("4,13");
  await noOverflow(page);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
  const screenshot = await page.screenshot({ path: info.outputPath("kabupaten.png"), fullPage: true });
  await info.attach("dashboard", { body: screenshot, contentType: "image/png" });

  for (const format of ["JSON", "CSV", "HTML"]) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Unduh " + format }).click()]);
    const body = await readFile((await download.path())!, "utf8");
    expect(body).toContain(runIds[0]);
    expect(body).toContain("12");
    if (format === "JSON") expect(JSON.parse(body).comparisons[0].spatial["2030"].county.emissions.value).toBe("12");
  }
  expect(downloads).toEqual(["fixture-kopi/json", "fixture-kopi/csv", "fixture-kopi/html"]);
  await page.getByRole("button", { name: "Ulangi run tersimpan" }).click();
  await expect(page.getByText("Replay cocok", { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText("fixture-kopi", { exact: true }).first()).toBeVisible();
  await page.getByLabel("Proyek pembanding").selectOption("energi-plantaran");
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  await expect(page.getByText("fixture-energi", { exact: true }).first()).toBeVisible();
  await page.getByLabel("Skenario hasil").selectOption("energi-plantaran-stress@1");
  await expect(page.getByRole("heading", { name: "Energi surya Plantaran · Uji tekanan" })).toBeVisible();
  await noOverflow(page);
});

test("creates a project, saves versions and clones saved alternatives", async ({ page }) => {
  const { scenarios, requests } = await mock(page);
  await page.goto("/riwayat/kabupaten");
  await page.getByRole("button", { name: "Usulan baru" }).click();
  await page.getByLabel("Nama skenario").fill("Wisata Kendal");
  await page.getByLabel("Sektor investasi").selectOption("tourism");
  await page.getByLabel("Kecamatan tapak").selectOption("33.24.03");
  await page.getByLabel("Desa atau kelurahan tapak").selectOption("33.24.03.2017");
  const next = page.getByRole("button", { name: "Lanjut" });
  await next.click();
  await page.getByLabel("Awal operasi").fill("2030");
  await next.click();
  await page.getByLabel("Nilai tambah alternatif publik per tahun").fill("75");
  await page.getByRole("checkbox", { name: "Asumsi angka yang dimasukkan pengusul" }).check();
  await page.getByText("Tautkan bukti ke angka", { exact: true }).click();
  await page.getByLabel("Sumber · Nilai tambah alternatif publik per tahun", { exact: false })
    .selectOption("county-submitted-assumptions-v1");
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByText(/Versi tersimpan/)).toBeVisible();
  const baseline = scenarios.at(-1)!;
  expect(baseline).toMatchObject({ kind: "baseline", baseline_ref: null, operation_year: 2030,
    inputs: { public_alternative_va_idr: 75, capex_idr: null },
    input_evidence: { public_alternative_va_idr: { source_id: "county-submitted-assumptions-v1", value: 75 } } });

  await page.getByRole("button", { name: "Klon sebagai kasus rencana" }).click();
  await page.getByLabel("Nama skenario").fill("Tolak");
  await next.click();
  await page.getByLabel("CAPEX").fill("900");
  await page.getByLabel("Dana terkomitmen").fill("600");
  await page.getByLabel("Tahun dana tersedia").fill("2065");
  await next.click();
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByText("CAPEX perlu dikonfirmasi", { exact: true })).toBeVisible();
  await expect(page.getByLabel("CAPEX")).toBeFocused();
  await page.getByRole("button", { name: "Kembali", exact: true }).click();
  await page.getByLabel("Nama skenario").fill("Wisata rencana");
  await next.click();
  await next.click();
  const alternative = page.getByLabel("Nilai tambah alternatif publik per tahun", { exact: false }).first();
  await expect(alternative).toHaveValue("75");
  await alternative.fill("40");
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByText(/Versi tersimpan/)).toBeVisible();
  const plan = scenarios.at(-1)!;
  expect(plan).toMatchObject({ kind: "plan", baseline_ref: baseline.scenario_ref, clone_from: baseline.scenario_ref, inputs: { capex_idr: 900, committed_idr: 600, funding_year: 2065,
      public_alternative_va_idr: 40, public_alternative_start_year: 2030 } });
  expect(plan.input_evidence?.public_alternative_va_idr).toBeUndefined();

  await page.getByRole("button", { name: "Klon sebagai uji tekanan" }).click();
  await next.click();
  await page.getByLabel("Awal operasi").fill("2031");
  await next.click();
  await page.getByLabel("Pengali permintaan").fill("0.75");
  await alternative.fill("0");
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByText(/Versi tersimpan/)).toBeVisible();
  const stress = scenarios.at(-1)!;
  expect(stress).toMatchObject({ kind: "stress", project_id: baseline.project_id, baseline_ref: baseline.scenario_ref,
    clone_from: plan.scenario_ref, operation_year: 2031, inputs: { demand_multiplier: 0.75, public_alternative_va_idr: 0 } });
  await page.getByRole("button", { name: "Edit versi terpilih" }).click();
  await page.getByLabel("Nama skenario").fill("Wisata tekanan versi 2");
  await next.click();
  await next.click();
  await page.getByRole("button", { name: "Simpan versi" }).click();
  await expect(page.getByText(/Versi tersimpan/)).toBeVisible();
  const stressV2 = scenarios.at(-1)!;
  expect(stressV2).toMatchObject({ scenario_id: stress.scenario_id, version: 2, inputs: { demand_multiplier: 0.75, public_alternative_va_idr: 0 } });

  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  await expect.poll(() => requests.at(-1)).toEqual({ baseline_ref: baseline.scenario_ref, scenario_refs: [plan.scenario_ref, stressV2.scenario_ref] });
  await noOverflow(page);
});

test("preserves the stored spatial result with two-dimensional boundaries when WebGL is unavailable", async ({ page }, info) => {
  await mock(page);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type.startsWith("webgl") || type === "experimental-webgl") return null;
      return Reflect.apply(original, this, [type, ...args]);
    } as typeof original;
  });
  await page.route(/\/wilayah-data\/(kecamatan|desa)\.geojson$/, route => {
    const places = route.request().url().endsWith("desa.geojson") ? geo.desa : geo.kecamatan;
    return route.fulfill({ json: {
      type: "FeatureCollection",
      features: places.map(({ id, nama, centroidLon: x, centroidLat: y }) => ({
        type: "Feature", id, properties: { nama },
        geometry: { type: "Polygon", coordinates: [[[x, y], [x + 0.04, y], [x + 0.04, y + 0.04], [x, y + 0.04], [x, y]]] },
      })),
    } });
  });
  await page.goto("/riwayat/kabupaten");
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  const frame = page.locator(".kw-map-frame");
  await expect(frame.getByText(/2D/i).first()).toBeVisible();
  await expect(frame.locator("svg path").first()).toBeVisible();
  const spatial = page.locator(".kw-breakdown");
  await expect(spatial).toHaveAttribute("data-run-id", runIds[0]);
  await expect(spatial.getByRole("table", { name: "Rincian wilayah" })).toContainText("10");
  await page.getByRole("button", { name: "Buka kecamatan Sukorejo" }).press("Enter");
  await expect(spatial.getByRole("table", { name: "Rincian wilayah" })).toContainText("Sukorejo");
  await noOverflow(page);
  await spatial.screenshot({ path: info.outputPath("peta-2d.png") });
});

test("county projections conserve annual effects across both government levels", async () => {
  const { initial, project } = await import("../../web/app/kabupaten/projection");
  const districts = [
    { id: "A", nama: "A", centroidLat: -7, centroidLon: 110 },
    { id: "B", nama: "B", centroidLat: -7, centroidLon: 110.01 },
  ];
  const desa = districts.map((row, i) => ({ ...row, id: "D" + i, districtId: row.id, kind: "Desa" }));
  const geo = { kecamatan: districts, desa };
  const input = { ...initial, villageId: "D0" };
  const result = project(input, geo, input.startYear + 4);
  expect(result.county.spillover).toBeCloseTo(6.7375);
  expect(result.villages[1].values.environment).toBe(0);
  expect(result.villages[0].values.environment).toBe(680);
  expect(result.villages[1].values.social).toBeGreaterThan(0);
  for (const key of ["social", "economy", "environment", "spillover"] as const) {
    expect(result.villages.reduce((sum, row) => sum + row.values[key], 0)).toBeCloseTo(result.county[key]);
    expect(result.districts.reduce((sum, row) => sum + row.values[key], 0)).toBeCloseTo(result.county[key]);
    const later = project(input, geo, input.startYear + input.life);
    expect(later.county[key]).toEqual(0);
    expect(later.cumulative[key]).toBeCloseTo(result.county[key] * input.life);
  }
});
