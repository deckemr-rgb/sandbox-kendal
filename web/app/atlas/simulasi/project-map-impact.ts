import geography from "../../../../contracts/county/geography-index.json";
import calibration from "../../../../contracts/kendal/port-calibration-v1.json";
import type { ProjectMetric, ProjectSnapshot, ProjectYear } from "./project-calculation";

export const impactIndicators = [
  { id: "pdrbDelta", label: "Perubahan PDRB", scope: "Nilai tambah langsung yang teralokasi ke wilayah." },
  { id: "constructionJobs", label: "Pekerjaan konstruksi (FTE-tahun)", unit: "FTE-tahun", scope: "Satu FTE-tahun setara kerja penuh waktu selama satu tahun." },
  { id: "operationJobs", label: "Pekerjaan operasi (FTE)", unit: "FTE", scope: "Satu FTE setara satu posisi penuh waktu pada tahun tersebut." },
  { id: "smeSales", label: "Penjualan UMKM", scope: "Omzet UMKM pemasok yang teralokasi ke wilayah." },
  { id: "householdIncome", label: "Pendapatan rumah tangga", scope: "Pendapatan dari upah proyek dan pemasok yang teralokasi ke wilayah." },
  { id: "population2024", label: "Penduduk tercatat · 2024", unit:"jiwa", scope:"Warna menunjukkan penduduk terdaftar tahun 2024 menurut Atlas Kendal dan Dispendukcapil. Pilih indikator ekonomi untuk melihat dampak proyek." },
] as const;

type Indicator = typeof impactIndicators[number];
export type IndicatorId = Indicator["id"];
export type MapMetric = Omit<ProjectMetric, "status"> & { status: ProjectMetric["status"] | "mixed" };

const villageIndex = new Map(geography.desa.map(row => [row.id, row]));
const districtIds = new Set(geography.kecamatan.map(row => row.id));
const qualityOrder = ["high", "limited", "low", "missing"] as const;
const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 6 });
const smallNumber = new Intl.NumberFormat("id-ID", { maximumSignificantDigits: 3 });
const sortName = new Intl.Collator("id-ID");

export function impactIndicator(id: string): Indicator {
  return impactIndicators.find(item => item.id === id) ?? impactIndicators[0];
}

export function impactVillageList(districtId: string) {
  return geography.desa.filter(village => village.districtId === districtId)
    .sort((a, b) => sortName.compare(a.nama, b.nama));
}

export function resolveImpactYear(snapshot: ProjectSnapshot | undefined, pickedYear?: number) {
  return snapshot?.years.find(row => row.year === pickedYear)
    ?? snapshot?.years.find(row => row.year === snapshot.defaultYear) ?? snapshot?.years[0];
}

export function impactValue(metric: MapMetric | undefined) {
  return metric?.status !== "unknown" && typeof metric?.value === "number" && Number.isFinite(metric.value) ? metric.value : null;
}

export function formatImpactNumber(value: number) {
  return value && Math.abs(value) < .000001 ? smallNumber.format(value) : number.format(value);
}

export function formatImpact(metric: MapMetric | undefined) {
  const value = impactValue(metric);
  return value === null ? "Belum tersedia" : `${formatImpactNumber(value)} ${metric?.unit ?? ""}`.trim();
}

export function impactStatus(metric: MapMetric | undefined) {
  if (impactValue(metric) === null) return "Belum tersedia";
  if (metric?.status === "mixed") return "Tercatat dan proyeksi";
  return metric?.status === "recorded" ? "Tercatat" : "Proyeksi";
}

export function impactQuality(quality: MapMetric["quality"]) {
  switch (quality) {
    case "high": return "Kualitas data tinggi";
    case "limited": return "Kualitas data terbatas";
    case "low": return "Kualitas data rendah";
    case "missing": return "Bukti belum tersedia";
  }
}

function aggregate(metrics: ProjectMetric[]): MapMetric {
  const [first] = metrics;
  const values = metrics.map(impactValue);
  const incompatible = metrics.some(metric => metric.unit !== first.unit);
  const unavailable = incompatible || values.some(value => value === null);
  const sum = values.reduce<number>((total, value) => total + (value ?? 0), 0);
  const value = unavailable || !Number.isFinite(sum) ? null : Number(sum.toPrecision(15));
  const status = value === null ? "unknown" : metrics.every(metric => metric.status === first.status) ? first.status : "mixed";
  const quality = qualityOrder.findLast(item => metrics.some(metric => metric.quality === item));
  const note = incompatible ? "Satuan pada data desa berbeda."
    : value === null ? "Sebagian data desa yang teralokasi belum tersedia."
      : "Jumlah nilai desa yang teralokasi di kecamatan ini.";
  return { ...first, value, status, quality, note };
}

export function mapImpact(year: ProjectYear, indicator: Indicator) {
  const metricFor = (metrics?: ProjectMetric[]) => metrics?.find(metric => metric.id === indicator.id);
  const villages = new Map<string, MapMetric>();
  const buckets = new Map<string, ProjectMetric[]>();
  const districts = new Map<string, MapMetric>();
  let unmatchedCount = 0;
  if (indicator.id === "population2024") {
    const observation = (value: number): MapMetric => ({id:indicator.id,label:indicator.label,unit:"jiwa",value,status:"recorded"});
    for (const [id, count] of Object.entries(calibration.references.population_districts)) districts.set(id, observation(count));
    for (const [id, count] of Object.entries(calibration.references.population_villages)) villages.set(id, observation(count));
    return {districts,villages,unmatchedCount,county:undefined,residual:undefined};
  }

  for (const row of year.localEffects) {
    if (row.id === "unallocated") continue;
    const metric = metricFor(row.metrics);
    if (!metric) continue;
    const village = villageIndex.get(row.id);
    if (!village) { unmatchedCount++; continue; }
    villages.set(village.id, metric);
    const bucket = buckets.get(village.districtId) ?? [];
    bucket.push(metric);
    buckets.set(village.districtId, bucket);
  }
  for (const [id, bucket] of buckets) districts.set(id, aggregate(bucket));
  for (const row of year.districtEffects ?? []) {
    const metric = metricFor(row.metrics);
    if (!metric) continue;
    if (districtIds.has(row.id)) districts.set(row.id, metric);
    else unmatchedCount++;
  }

  return { districts, villages, unmatchedCount,
    county: metricFor(year.macro) ?? metricFor(year.trickleDown),
    residual: metricFor(year.unallocatedMetrics) ?? metricFor(year.localEffects.find(row => row.id === "unallocated")?.metrics),
  };
}

const colors = { negative: "#a83f26", nearNegative: "#e99876", zero: "#d1deec", nearPositive: "#72bfb2", positive: "#17746c", unknown: "#e6e9ef" };

export function impactScale(values: (number | null)[]) {
  let min = 0, max = 0;
  for (const value of values) {
    if (value === null) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max, negativeCut: min / 2, positiveCut: max / 2 };
}

export function impactColor(value: number | null, scale: ReturnType<typeof impactScale>) {
  if (value === null) return colors.unknown;
  if (value < 0) return value < scale.negativeCut ? colors.negative : colors.nearNegative;
  if (value > 0) return value > scale.positiveCut ? colors.positive : colors.nearPositive;
  return colors.zero;
}

export function impactLegend(scale: ReturnType<typeof impactScale>) {
  const f = (value: number) => smallNumber.format(value);
  return [
    ...(scale.min < 0 ? [
      { color: colors.negative, text: `${f(scale.min)} ≤ nilai < ${f(scale.negativeCut)}` },
      { color: colors.nearNegative, text: `${f(scale.negativeCut)} ≤ nilai < 0` },
    ] : []),
    { color: colors.zero, text: "0" },
    ...(scale.max > 0 ? [
      { color: colors.nearPositive, text: `0 < nilai ≤ ${f(scale.positiveCut)}` },
      { color: colors.positive, text: `${f(scale.positiveCut)} < nilai ≤ ${f(scale.max)}` },
    ] : []),
    { color: colors.unknown, text: "Belum tersedia", pattern: true },
  ];
}
