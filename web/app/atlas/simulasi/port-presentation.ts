import calibration from "../../../../contracts/kendal/port-calibration-v1.json";
import county from "../../../../contracts/kendal/macro-2026-11-30.json";
import geography from "../../../../contracts/county/geography-index.json";
import type { SourceArtifact } from "../../komponen/SourceEvidence";

export const portPresentationName = "Pelabuhan Kendal · skenario presentasi PH1";

const constructionSector = county.baseline.sectors.find(({ title }) => title === "Konstruksi")!;
const operationSector = county.baseline.sectors.find(({ title }) => title === "Transportasi dan pergudangan")!;
const construction2025 = constructionSector.history.at(-1)!;
const operation2025 = operationSector.history.at(-1)!;
const county2025 = county.baseline.history.at(-1)!;
const countySource = county.sources.find(({ id }) => id === "bps-kda-pdrb")!;

function calibrationSource(sourceId: string, locator: string): SourceArtifact {
  const source = calibration.sources.find(({ id }) => id === sourceId)!;
  return { title: source.title, href: source.url ?? undefined, publisher: source.publisher,
    period: source.period, locator };
}

export const portEvidenceSources = {
  capex: { title: "Kajian FS Pelabuhan Kendal · CAPEX Aktivasi",
    href: "/api/v3/kendal/macro/port-cost-reference", publisher: "Kajian FS Pelabuhan Kendal", period: "Desember 2026",
    locator: "F2 §4 (kasus rencana) dan asumsi/model-finansial.yaml (jadwal penarikan). Tautan membuka metadata biaya paket lokal." },
  operation: { title: "Kajian FS Pelabuhan Kendal · pasar, tarif, dan skenario",
    href: "/api/v3/kendal/macro/snapshot", publisher: "Kajian FS Pelabuhan Kendal", period: "Desember 2026",
    locator: "F3 §§1, 2, 4 dan keluaran/hasil.json, tahap Aktivasi (ID 1). Tautan membuka snapshot dan metadata kalender." },
  escalation: { title: "Kajian FS Pelabuhan Kendal · asumsi model finansial",
    href: "/api/v3/kendal/macro/snapshot", publisher: "Kajian FS Pelabuhan Kendal", period: "Desember 2026",
    locator: "asumsi/model-finansial.yaml · indeksasi. Tautan membuka snapshot dan metadata paket lokal." },
  pdrb: { title: countySource.title, href: countySource.url ?? undefined, publisher: countySource.publisher,
    period: "2025", locator: "Tabel 12.1–12.2, hlm. tercetak 388–391. Angka 2025 sangat sementara." },
  labour: { title: "Kabupaten Kendal Dalam Angka 2026 · Sakernas",
    href: countySource.url ?? undefined, publisher: countySource.publisher, period: "Agustus 2025",
    locator: "Tabel 3.2.1 dan 3.2.6, hlm. tercetak 60 dan 70–72." },
  io: { ...calibrationSource("bps-io-jateng-2016", "I-31 Konstruksi dan I-39 Pergudangan dan jasa penunjang angkutan, pos, dan kurir. Baris 2090 dan 2100."),
    href: "https://jateng.bps.go.id/id/statistics-table/1/MjQ4MSMx/tabel-input-output-provinsi-jawa-tengah-transaksi-domestik-atas-dasar-harga-produsen-52-industri-2016-juta-rupiah-.html" },
  industries: calibrationSource("dinas-small-industry-2019", "Kolom H, baris Kaliwungu dan Brangsong."),
  population: { ...calibrationSource("dkb-2024", "DKB Semester II, hlm. tercetak 16, baris 113, 114, 123, dan 124."),
    href: "https://dispendukcapil.kendalkab.go.id/assets2/download/ppid/berkala/profil%202024.pdf#page=25" },
  wage: calibrationSource("bps-wage-2025", "Baris 3324 Kabupaten Kendal, kolom Jumlah, satuan ribu rupiah."),
  sme: calibrationSource("dinas-umkm-rkpd", "Urusan koperasi dan UKM, hlm. PDF 127."),
  projectRecords: calibrationSource("fs-port-gaps", "Register bukti pengadaan, payroll, dan relasi domisili pekerja."),
} satisfies Record<string, SourceArtifact>;

export const portPhaseOne = {
  construction: [{ year: 2027, capex: 124 }, { year: 2028, capex: 186 }],
  operation: [{ year: 2029, tonnes: 99_912 }, { year: 2030, tonnes: 183_172 },
    { year: 2031, tonnes: 249_780 }, { year: 2032, tonnes: 299_736 }, { year: 2033, tonnes: 333_040 }],
  operatorTariff: 28_000,
  operatorTariffRange: [18_000, 38_000],
  berthCapacity: 750_000,
  fixedOpex: 10,
  variableOpex: 8_000,
  maintenance: 12,
  fsPriceEscalation: 0.025,
} as const;

const implicitIndex = (row: typeof construction2025) => row.pdrb_nominal_idr_billion / row.pdrb_real_idr_billion;
const constructionPriceIndex2026 = implicitIndex(construction2025) * (1 + portPhaseOne.fsPriceEscalation);
const operationPriceIndex2026 = implicitIndex(operation2025) * (1 + portPhaseOne.fsPriceEscalation);

export const portPresentationBenchmarks = {
  county2025, employment2025: county.employment,
  benchmarks: calibration.benchmarks,
  context: calibration.context,
};

export const portPresentationAllocationNote = "Lokasi tapak dan penduduk desa bersumber dari Atlas Kendal. Sebaran manfaat menunggu lokasi pemasok dan domisili pekerja dari catatan proyek.";

const localityIds = ["33.24.08.2014", "33.24.08.2015", "33.24.09.2009", "33.24.09.2010"] as const;

export const portPresentationLocalities = localityIds.map(id => {
  const village = geography.desa.find(row => row.id === id)!;
  const district = geography.kecamatan.find(row => row.id === village.districtId)!;
  return { id, name: village.nama, districtName: district.nama, population: calibration.references.population_villages[id] };
});

const trim = (value: number) => Number(value.toFixed(6));

export function buildPortPresentation() {
  const construction = portPhaseOne.construction.map(({ year, capex }) => ({
    year, spend_real_idr_billion: trim(capex / constructionPriceIndex2026),
    evidence_note: "CAPEX rencana FS F2 §4 dan jadwal penarikan FS. Konversi memakai proksi deflator BPS Kendal.",
  }));
  const tariffReal = portPhaseOne.operatorTariff / operationPriceIndex2026;
  const operationYears = portPhaseOne.operation.map(({ year, tonnes }) => ({
    year, tonnes, output: trim(tonnes * tariffReal / 1e9),
  }));
  const operation = operationYears.map(({ year, output }) => ({
    year, spend_real_idr_billion: output,
    evidence_note: "Keluaran kotor dari volume × tarif model FS F3 §§1, 4. Konversi memakai proksi deflator BPS Kendal.",
  }));
  const endYear = operationYears.at(-1)!.year;
  const payload = { growth_scenario: "base", project_type: "pelabuhan", scenario_kind: "project",
    scenario_name: portPresentationName, sector_id: operationSector.id, end_year: endYear,
    counterfactual_mode: "require_explicit", construction, operation };
  return { payload, construction, operation, endYear, operationYears };
}
