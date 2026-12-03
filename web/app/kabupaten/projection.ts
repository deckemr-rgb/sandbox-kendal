export type District = { id: string; nama: string; centroidLat: number; centroidLon: number };
export type Village = District & { districtId: string; kind: string };
export type Geography = {
  kecamatan: District[]; desa: Village[];
  source?: { version: string; sha256: string; boundaries: Record<"kecamatan" | "desa", { sha256: string }> };
};

export const sectors = {
  agro: "Pertanian dan pengolahan pangan", industry: "Industri dan manufaktur",
  logistics: "Transportasi dan logistik", energy: "Energi dan utilitas", tourism: "Pariwisata dan jasa",
  public: "Layanan publik", other: "Lainnya",
};

export type ProjectInput = {
  name: string; sector: keyof typeof sectors; villageId: string; startYear: number; life: number;
  capex: number; jobs: number; valueAdded: number; procurement: number; localSpend: number;
  supplierValueAdded: number; emissions: number; mitigation: number; area: number; radius: number;
};

export const metrics = {
  social: { label: "Sosial", title: "Pekerjaan operasi lokal", unit: "FTE", color: "#36bfa7" },
  economy: { label: "Ekonomi", title: "Nilai tambah langsung", unit: "Rp miliar", color: "#5f99f9" },
  environment: { label: "Lingkungan", title: "Emisi operasi", unit: "tCO₂e", color: "#ecad67" },
  spillover: { label: "Trickle-down", title: "Nilai tambah pemasok lokal", unit: "Rp miliar", color: "#ac91ff" },
};

export type Dimension = keyof typeof metrics;
export type Values = Record<Dimension, number>;
export type RegionResult = District & { values: Values };
export const horizons = [1, 5, 10, 20, 30] as const;
export const zero = (): Values => ({ social: 0, economy: 0, environment: 0, spillover: 0 });
const rad = Math.PI / 180;

function distance(a: District, b: District) {
  const dLat = (a.centroidLat - b.centroidLat) * rad;
  const dLon = (a.centroidLon - b.centroidLon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.centroidLat * rad) * Math.cos(b.centroidLat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function validate(input: ProjectInput, geo: Geography) {
  if (!input.name.trim() || input.name.length > 120 || !Object.hasOwn(sectors, input.sector) || !geo.desa.some(row => row.id === input.villageId)) {
    return "Isi nama proyek, sektor dan desa/kelurahan tapak yang valid.";
  }
  const values = [input.capex, input.jobs, input.valueAdded, input.procurement, input.emissions, input.area];
  const pct = [input.localSpend, input.supplierValueAdded, input.mitigation];
  if (values.some(value => !Number.isFinite(value) || value < 0 || value > 1e9) ||
      pct.some(value => !Number.isFinite(value) || value < 0 || value > 100)) {
    return "Isi seluruh asumsi angka. Persentase harus berada di antara 0 dan 100.";
  }
  if (!Number.isInteger(input.startYear) || input.startYear < 2026 || input.startYear > 2100 ||
      !Number.isInteger(input.life) || input.life < 1 || input.life > 50 ||
      !Number.isFinite(input.radius) || input.radius < 1 || input.radius > 80) {
    return "Periksa tahun awal operasi, umur operasi dan radius distribusi.";
  }
  return null;
}

export function project(input: ProjectInput, geo: Geography, year: number) {
  const site = geo.desa.find(row => row.id === input.villageId);
  if (!site) throw new Error("Tapak proyek tidak ditemukan.");
  const elapsed = year - input.startYear + 1;
  const active = elapsed >= 1 && elapsed <= input.life;
  const weights = geo.desa.map(row => {
    const km = distance(site, row);
    // Weights describe an illustrative access proxy, independent of population size and road travel.
    return km <= input.radius ? Math.exp(-2 * km / input.radius) : 0;
  });
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const county = active ? {
    social: input.jobs,
    economy: input.valueAdded,
    environment: input.emissions * (1 - input.mitigation / 100),
    spillover: input.procurement * input.localSpend / 100 * input.supplierValueAdded / 100,
  } : zero();
  const districts = geo.kecamatan.map(row => ({ ...row, values: zero() }));
  const districtIndex = new Map(districts.map(row => [row.id, row]));
  const villages = geo.desa.map((row, index) => {
    const share = weights[index] / totalWeight;
    const atSite = row.id === site.id;
    const values: Values = {
      social: county.social * share,
      economy: atSite ? county.economy : 0,
      environment: atSite ? county.environment : 0,
      spillover: county.spillover * share,
    };
    const district = districtIndex.get(row.districtId);
    if (district) for (const key of Object.keys(metrics) as Dimension[]) district.values[key] += values[key];
    return { ...row, values };
  });
  const operatingYears = Math.min(input.life, Math.max(0, elapsed));
  return {
    site, county, districts, villages, year, active, operatingYears,
    cumulative: { social: input.jobs * operatingYears, economy: input.valueAdded * operatingYears,
      environment: input.emissions * (1 - input.mitigation / 100) * operatingYears,
      spillover: input.procurement * input.localSpend / 100 * input.supplierValueAdded / 100 * operatingYears },
  };
}

export const initial: ProjectInput = {
  name: "Sentra pengolahan pangan", sector: "agro", villageId: "", startYear: 2028, life: 25,
  capex: 90, jobs: 125, valueAdded: 28, procurement: 35, localSpend: 55, supplierValueAdded: 35,
  emissions: 850, mitigation: 20, area: 4, radius: 15,
};
