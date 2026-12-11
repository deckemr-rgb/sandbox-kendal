import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

const read = path => JSON.parse(readFileSync(new URL("../../contracts/" + path, import.meta.url), "utf8"));
const demo = read("fixtures/demo.json");
const api = read("fixtures/api.json");
const metrics = read("metrics.json");
const scenarios = new Map([...demo.scenarios, api.scenario_response].map(row => [row.scenario_version_id, row]));
const runs = new Map();
const htmlText = value => String(value ?? "—").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);
const resultRows = bundle => bundle.comparisons.flatMap(item => [...item.decision_metrics, ...item.series]);
function exportHtml(bundle) {
  const rows = resultRows(bundle);
  const { snapshot_id, seed, method_version } = bundle.provenance;
  const cells = row => [row.scenario_version_id, row.metric_id, row.year ?? row.period, row.geography_id,
    row.value === null ? null : new Intl.NumberFormat("id-ID", {
      minimumFractionDigits: metrics.find(m => m.metric_id === row.metric_id)?.display_decimals ?? 0,
      maximumFractionDigits: metrics.find(m => m.metric_id === row.metric_id)?.display_decimals ?? 0,
    }).format(row.value),
    row.unit, row.price_basis, row.status, (row.reason_codes ?? []).join(", "), row.method_id];
  const headings = ["Versi", "Metrik", "Periode", "Wilayah", "Nilai", "Satuan", "Harga dasar", "Status", "Kode alasan", "Metode"];
  return '<!doctype html><html lang="id"><meta charset="utf-8"><title>Ringkasan sintetis</title>' +
    '<style>body{font:14px system-ui}td,th{border:1px solid #aaa;padding:4px}table{border-collapse:collapse}</style>' +
    '<h1>Ringkasan sintetis</h1><p>' + htmlText([snapshot_id, "seed " + seed, method_version, bundle.status].join(" · ")) + '</p>' +
    '<table><thead><tr>' + headings.map(item => '<th>' + item + '</th>').join("") + '</tr></thead><tbody>' +
    rows.map(row => '<tr>' + cells(row).map(value => '<td>' + htmlText(value) + '</td>').join("") + '</tr>').join("") +
    '</tbody></table></html>';
}

function makeBundle(id, input) {
  const cases = input.scenario_version_ids.map(key => scenarios.get(key));
  const provenance = { ...api.comparison_response.provenance, code_ref: "sb23-mock", seed: cases[0].seed, method_version: "v1" };
  const template = api.comparison_response.comparisons[0];
  const comparisons = cases.filter(s => s.scenario_version_id !== input.baseline_ref).map((s, index) => {
    const ref = s.scenario_version_id;
    const point = (metric_id, value, overrides = {}) => {
      const m = metrics.find(m => m.metric_id === metric_id);
      return {
        metric_id, scenario_version_id: ref, geography_id: "33.24", unit: m.unit,
        ...(m.unit === "IDR" ? { price_basis: "IDR real 2026" } : {}),
        value: value === null ? null : String(value), status: value === null ? "missing_input" : "illustrative",
        reason_codes: [value === null ? "INPUT_MISSING" : "SYNTHETIC_INPUT"], method_id: m.method_id,
        source_ids: ["SYN-KENDAL-V1"], assumption_ids: ["SYN-discount_rate"], ...overrides,
      };
    };
    const years = Array.from({ length: 36 }, (_, i) => 2026 + i);
    // UI-only trajectory. The two explicit cases exercise a gap, an interval and different growth.
    const throughput = (year, n) => {
      if (n === 0) return 0;
      if (year === 2028 && index % 2 === 1) return null;
      return Math.round((index % 2 ? 9700 : 7600) * n * (1.16 - .009 * n));
    };
    const series = years.flatMap((year, n) => [
      point("throughput", throughput(year, n), {
        year, ...(n > 3 && index === 0 ? { interval: { kind: "scenario", q10: String(Math.round(throughput(year, n) * .86)), q50: String(throughput(year, n)), q90: String(Math.round(throughput(year, n) * 1.17)) } } : {}),
      }),
      point("project_cashflow", n === 0 ? 0 : (n - 3) * (index ? 415000000000 : 365000000000), { year }),
      point("throughput", year === 2033 ? 80 + index : 0, { year, phase_id: "PH2", geography_id: "33" }),
      point("emissions_net", (n + 1) * (index + 1) * 312, { year }),
      point("operation_fte", n < 3 ? 0 : n * 21, { year, beneficiary_group_id: "pekerja-operasi" }),
      point("coastal_risk", null, { year, reason_codes: ["LAYER_UNAVAILABLE"] }),
      point("fishers_access", null, { year, beneficiary_group_id: "nelayan" }),
    ]);
    const summary = (metric, value, overrides) => point(metric, value, { period: "2026–2061", ...overrides });
    const decision_metrics = [
      index === 0 ? { ...template.decision_metrics[0], scenario_version_id: ref } : summary("fnpv", -275000000000),
      summary("firr", index === 0 ? "10.04" : "8.9"),
      summary("enpv", index === 0 ? 705000000000 : 893000000000),
      summary("funding_gap", index === 0 ? 280000000000 : 548300000000),
      summary("habitat", null, { reason_codes: ["HABITAT_BASELINE_MISSING"] }),
      summary("phase_npv", -158450000000, { phase_id: "PH1" }),
      summary("phase_npv", 96450000000, { phase_id: "PH2" }),
      summary("phase_npv", index ? -213000000000 : "66132231404.9586777", { phase_id: "PH3" }),
    ];
    const actual_schedule = s.phase_schedule.map(row => {
      if (row.phase_id === "PH1" && index === 0) return { ...row, operation_year: 2033 };
      if (row.phase_id === "PH2" && index === 0) return { ...row, construction_start_year: 2033, operation_year: 2036 };
      if (row.phase_id === "PH3" && index === 0) return { phase_id: "PH3", operation_year: 2042 };
      return row;
    });
    const operation = actual_schedule[0]?.operation_year;
    const horizons = operation ? [5, 10, 20, 30].map(years => {
      const end = operation + years - 1;
      const covered = Math.min(years, 2061 - operation + 1);
      const points = series.filter(p => p.metric_id === "throughput" && !p.phase_id && p.year >= operation && p.year <= end);
      const volume = covered === years && points.length === years && points.every(p => p.value !== null)
        ? points.reduce((total, p) => total + Number(p.value), 0) : null;
      return {
        years, start_year: operation, end_year: end, covered_years: covered,
        reason_code: covered < years ? "HORIZON_TRUNCATED" : null,
        metrics: [{ ...point("throughput", volume), aggregation: "annual_sum" }],
      };
    }) : [];
    const decisions = [
      { dimension: "finance", status: "conditional", reason: "Komitmen dana belum menutup kebutuhan puncak.", conditions: ["Tutup gap pada tahun konstruksi."], responsible_party: "Operator", monitoring: ["Saldo kas konstruksi"] },
      { dimension: "economic", status: "illustrative", reason: "Manfaat ekonomi bergantung pada pengalihan kargo.", conditions: [], responsible_party: "Tim penilai", monitoring: [] },
      { dimension: "social", status: "missing_input", reason: "Akses nelayan memerlukan data primer.", conditions: [], responsible_party: "Pemkab", monitoring: [] },
      { dimension: "environment", status: "conditional", reason: "Izin pengerukan dan kualitas perairan perlu ditelaah.", conditions: [], responsible_party: "Operator", monitoring: [] },
      ...template.decisions,
    ];
    return { ...template, run_id: id, scenario_ref: ref, series, decision_metrics, decisions, provenance,
      reconciliation: { actual_schedule, horizons }, risks: { seed: s.seed, latent_correlation: "-0.25", stress_tests: { combined: { fnpv: "-520000000000" } } } };
  });
  return { ...api.comparison_response, run_id: id, status: "partial", baseline_ref: input.baseline_ref, scenarios: cases, comparisons, provenance };
}

// Respons API v4 dari contracts/fixtures/kendal-v4/api (dibekukan KS-00). Hanya contoh berlabel sintetis.
const v4 = Object.fromEntries(readdirSync(new URL("../../contracts/fixtures/kendal-v4/api/", import.meta.url))
  .filter(name => name.endsWith(".json"))
  .map(name => [name.slice(0, -5), JSON.parse(readFileSync(new URL("../../contracts/fixtures/kendal-v4/api/" + name, import.meta.url), "utf8"))]));
function v4Route(method, path) {
  const [, , a, b, c, d] = path;
  const get = method === "GET", post = method === "POST";
  if (get && a === "catalog") return "catalog";
  if (get && a === "coverage") return "coverage";
  if (get && a === "facilities") return b ? "facility-detail" : "facilities";
  if (post && a === "collections") return "collections-post";
  if (get && a === "collections") return "collections-get";
  if (post && a === "diagnoses") return "diagnoses-post";
  if (get && a === "diagnoses") return "diagnoses-get";
  if (post && a === "site-comparisons") return "site-comparisons";
  if (post && a === "housing-checks") return "housing-checks";
  if (post && a === "handoff") return "handoff";
  if (post && a === "proposals" && b === "import") return "proposals-import";
  if (post && a === "proposals" && b === "confirm") return "proposals-confirm";
  if (get && a === "runs" && c === "flows") return "run-flows";
  if (post && a === "decision-sheets") return c === "reviews" ? "decision-sheets-review" : "decision-sheets-post";
  if (get && a === "decision-sheets" && c === "export") return "decision-sheets-export";
  if (get && a === "models") return "models";
  if (get && a === "metrics") return "metrics";
  if (post && a === "corrections") return "corrections";
  return null;
}

createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const json = (payload, status = 200) => res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(payload));
  const fail = (message, status = 404) => json({ code: "mock_error", message, fields: {} }, status);
  const body = async () => { let value = ""; for await (const chunk of req) value += chunk; return JSON.parse(value); };
  try {
    if (path[0] === "health") return json({ status: "ok" });
    if (path[0] === "v4" && path[1] === "kendal") {
      const name = v4Route(req.method, path);
      if (!name) return fail("Rute v4 tidak dikenal.");
      // Kasus galat dipilih lewat header X-Mock-Error (mis. error-409-revision_conflict), bukan acak.
      const wanted = req.headers["x-mock-error"];
      const sample = wanted && v4[wanted] ? v4[wanted] : v4[name];
      return json(sample.response, sample.http_status);
    }
    if (path[1] === "projects") return json([{ ...api.projects[0], ...demo.project, demo_scenarios: demo.scenarios }]);
    if (path[1] === "metrics") return json(metrics);
    if (path[1] === "snapshots") return path[2] === demo.snapshot.snapshot_id ? json(demo.snapshot) : fail("Snapshot tidak ditemukan.");
    if (path[1] === "scenarios") {
      if (req.method === "POST") {
        const { scenario, clone_from } = await body();
        const related = [...scenarios.values()].filter(row => row.scenario_id === scenario.scenario_id);
        const version = Math.max(0, ...related.map(row => row.scenario_version)) + 1;
        const saved = { ...scenario, scenario_version: version, scenario_version_id: scenario.scenario_id + "@" + version, cloned_from: clone_from ?? null };
        scenarios.set(saved.scenario_version_id, saved);
        return json(saved, 201);
      }
      if (path.length === 5) {
        const row = scenarios.get(path[2] + "@" + path[4]);
        return row ? json(row) : fail("Versi tidak ditemukan.");
      }
      return json([...scenarios.values()].filter(row => !path[2] || row.scenario_id === path[2]));
    }
    if (path[1] !== "runs") return fail("Rute tidak dikenal.");
    if (req.method === "POST") {
      const { retry_of, ...input } = await body();
      const prior = runs.get(retry_of);
      if (retry_of && (!prior || JSON.stringify(prior.input) !== JSON.stringify(input))) return fail("Input retry tidak sepadan.", 422);
      const attempt = (prior?.attempt ?? 0) + 1;
      const input_hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
      const run_id = "run-sb23-" + input_hash.slice(0, 10) + "-" + attempt + "-" + (runs.size + 1);
      const willFail = !prior && input.scenario_version_ids.includes("tekanan-gabungan@1");
      runs.set(run_id, { input, input_hash, attempt, willFail, tick: 0, bundle: makeBundle(run_id, input) });
      return json({ ...api.run_response, run_id, input_hash, attempt }, 202);
    }
    const run_id = path[2];
    const run = runs.get(run_id);
    if (!run) return fail("Run tidak ditemukan.");
    if (path[3] === "comparison") return json(run.bundle);
    if (path[3] === "export") {
      if (path[4] === "json") return json(run.bundle);
      if (path[4] === "csv") {
        const keys = ["scenario_version_id", "metric_id", "geography_id", "year", "period", "value", "unit", "price_basis", "status", "method_id", "reason_codes", "snapshot_id", "seed", "method_version"];
        const rows = resultRows(run.bundle);
        const csv = (value) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
        return res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8" }).end([keys.join(","), ...rows.map(row => keys.map(key => csv(row[key] ?? run.bundle.provenance[key])).join(","))].join("\n"));
      }
      if (path[4] === "html") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(exportHtml(run.bundle));
      return fail("Format tidak dikenal.");
    }
    const status = ["queued", "running", "running"][run.tick++] ?? (run.willFail ? "failed" : "partial");
    const error = status === "failed" ? { code: "worker_interrupted", message: "Worker uji terputus.", fields: {}, run_id } : null;
    return json({ run_id, status, input_hash: run.input_hash, attempt: run.attempt, error });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Galat mock", 500);
  }
}).listen(Number(process.env.SB23_MOCK_PORT ?? 3142), "127.0.0.1");
