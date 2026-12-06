import type { PdrbYear } from "./model";
import type { SourceArtifact, SourceEvidence } from "../../komponen/SourceEvidence";

export type Source = {
  id: string;
  title: string;
  publisher: string;
  url: string | null;
  observation_period: string;
  released_at?: string | null;
  revision_at?: string | null;
  status?: string;
  coverage?: string;
  licence?: string;
};

type Labor = {
  year: number;
  period: string;
  employed: number;
  labor_force: number;
  unemployed: number;
  unemployment_rate_pct: number;
  source_id: string;
};

type Indicator = { id: string; value?: number; source_id: string } & Partial<Labor>;

export type Snapshot = {
  cutoff: string;
  price_base_year: number;
  sources: Source[];
  indicators: Indicator[];
  employment: Labor & { by_sector: { sector_id: string; employed: number; worked_35_plus: number }[] };
  baseline: {
    latest_year: number;
    source_id: string;
    history: PdrbYear[];
    growth_rate_pct: { low: number; base: number; high: number };
    sectors: { id: string; title: string; history: PdrbYear[] }[];
  };
  example?: {
    name: string;
    schedule: { phase_id: string; construction_start_year: number; operation_year: number };
    capacity_tonnes_per_year: number;
    source: Source;
  } | null;
};

// The PDF reports thousands of persons to two decimals. Convert those published totals to persons.
export const populationReference = {
  source: {
    id: "bps-proyeksi-penduduk-sp2020",
    title: "Proyeksi Penduduk Kabupaten/Kota Jawa Tengah 2020–2035 · Tabel 4.25.1.3",
    publisher: "BPS Provinsi Jawa Tengah",
    url: "https://jateng.bps.go.id/id/publication/2023/07/14/373be3755ab9b902b7969101/proyeksi-penduduk-kabupaten-kota--provinsi-jawa-tengah-2020-2035-hasil-sensus-penduduk-2020---.html",
    observation_period: "2021–2025",
    released_at: "2023-07-14",
    coverage: "Tabel 4.25.1.3. Angka ribu jiwa dikalikan 1.000 untuk isian dalam jiwa.",
  },
  peopleByYear: new Map([[2021, 1027950], [2022, 1040530], [2023, 1052830], [2024, 1064810], [2025, 1076480]]),
};

export const nominalReference = {
  amountBillion: 19492.05,
  source: {
    id: "bps-pmtb-2025",
    title: "PDRB Kendal Menurut Pengeluaran ADHB · PMTB tahunan",
    publisher: "BPS Kabupaten Kendal",
    url: "https://kendalkab.bps.go.id/id/statistics-table/2/Nzg2IzI%3D/produk-domestik-regional-bruto--pdrb--triwulanan-menurut-pengeluaran-atas-dasar-harga-berlaku-kabupaten-kendal.html",
    observation_period: "2025",
    revision_at: "2026-03-05",
    coverage: "Baris Pembentukan Modal Tetap Bruto, kolom Tahunan 2025. Angka sangat sangat sementara pada tabel triwulanan.",
  },
};

export const laborRelease = "https://kendalkab.bps.go.id/id/pressrelease/2025/12/05/485/keadaan-ketenagakerjaan-kabupaten-kendal-agustus-2025.html";
export const laborRelease2026: Source = {
  id: "bps-kendal-tpak-tpt-2026",
  title: "Tingkat Partisipasi Angkatan Kerja dan Tingkat Pengangguran Terbuka Tahun 2026",
  publisher: "BPS Kabupaten Kendal",
  url: "https://data.kendalkab.go.id/ca/dataset/tpak-tpt-tahun-2026",
  observation_period: "2026",
  released_at: "2026-11-17",
  coverage: "Tabel TPAK dan TPT 2026 di Portal Satu Data Kabupaten Kendal, tercatat pada Atlas Kendal.",
};

export const perCapitaReference: Source = {
  id: "bps-jateng-pdrb-per-kapita-2025",
  title: "PDRB per Kapita ADHB Menurut Kabupaten/Kota di Provinsi Jawa Tengah",
  publisher: "BPS Provinsi Jawa Tengah",
  url: "https://jateng.bps.go.id/id/statistics-table/3/YWtoQlRVZzNiMU5qU1VOSlRFeFZiRTR4VDJOTVVUMDkjMyMzMzAw/produk-domestik-regional-bruto-per-kapita-atas-dasar-harga-berlaku-menurut-kabupaten-kota-di-provinsi-jawa-tengah--ribu-rupiah-.html",
  observation_period: "2025",
  revision_at: "2026-03-10",
  coverage: "Baris Kendal, Rp60.002 ribu per jiwa, angka sangat sementara. Nilai sama tercatat pada Atlas Kendal.",
};

export const atlasRegister: SourceArtifact = {
  title: "Register sumber data Atlas Kendal",
  href: "/atlas/sumber-data",
};

export function sourceArtifact(source: Source, period = source.observation_period): SourceArtifact {
  const date = source.revision_at ?? source.released_at;
  return { title: source.title, href: source.url ?? undefined, publisher: source.publisher, period,
    locator: source.coverage, note: date ? `${source.revision_at ? "Revisi" : "Rilis"} ${date}.` : undefined };
}

export function sourced(title: string, source?: Source, options: { period?: string; note?: string; additional?: SourceArtifact[] } = {}): SourceEvidence {
  const artifacts = source ? [sourceArtifact(source, options.period), ...(options.additional ?? [])] : options.additional;
  return { title, kind: artifacts?.length ? "source" : "missing", artifacts, note: options.note };
}

export function calculated(title: string, note: string, artifacts: SourceArtifact[], kind: "calculation" | "scenario" = "calculation"): SourceEvidence {
  return { title, kind, note, artifacts };
}

export function inputEvidence(title: string, value: string, initial: string, initialEvidence: SourceEvidence): SourceEvidence {
  if (value.trim() === "") return { title, kind: "missing", note: "Isian belum diisi." };
  return value === initial ? initialEvidence : { title, kind: "scenario", note: "Isian pengguna." };
}

export function snapshotSource(data: Snapshot, id?: string) {
  return data.sources.find(source => source.id === id);
}

export function priceIndicators(data: Snapshot) {
  return [
    { id: "cpi_inflation_yoy", title: "Inflasi IHK nasional", unit: "% yoy" },
    { id: "policy_rate", title: "BI-Rate", unit: "%" },
    { id: "jisdor", title: "JISDOR", unit: "Rp/USD" },
  ].map(item => {
    const indicator = data.indicators.find(indicator => indicator.id === item.id);
    return { ...item, value: indicator?.value, source: snapshotSource(data, indicator?.source_id) };
  });
}
