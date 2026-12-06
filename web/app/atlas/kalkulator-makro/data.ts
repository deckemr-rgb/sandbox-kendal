import type { PdrbYear } from "./model";

export type Source = {
  id: string;
  title: string;
  publisher: string;
  url: string | null;
  observation_period: string;
  released_at?: string | null;
  revision_at?: string | null;
  status?: string;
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
  },
};

export const laborRelease = "https://kendalkab.bps.go.id/id/pressrelease/2025/12/05/485/keadaan-ketenagakerjaan-kabupaten-kendal-agustus-2025.html";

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
