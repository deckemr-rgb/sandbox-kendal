import type { SourceArtifact, SourceEvidence } from "../../komponen/SourceEvidence";
import { portExample } from "../../katalog/model";
import type { ProjectSnapshot } from "./project-calculation";
import audit from "../../../../contracts/kendal/port-actuals-audit-2026-12-06.json";

export const portSite: SourceArtifact = {
  title: "Atlas Kendal · inventaris dermaga", publisher: "Atlas Kendal, olahan OpenStreetMap",
  href: portExample.sourceUrl, locator: "atlas-rilis.db · entitas dermaga:7992dc07ea4e65364be3 · OSM way/1154677227",
  note: "Titik rujukan dermaga di Wonorejo, Kecamatan Kaliwungu.",
};
export const portSchedule: SourceArtifact = {
  title: "Kalender dan kapasitas rencana PH1", publisher: "Kajian FS Pelabuhan Kendal",
  period: "Desember 2026", href: "/api/v3/kendal/macro/snapshot", locator: "example.schedule dan example.capacity_tonnes_per_year",
};
export const portCapex: SourceArtifact = {
  title: "Biaya investasi rencana PH1", publisher: "Kajian FS Pelabuhan Kendal",
  period: "Harga dasar 2026", href: "/api/v3/kendal/macro/port-cost-reference", locator: "fs_canonical · capex_real_idr",
};
export const atlasRegional: SourceArtifact = {
  title: "Atlas Kendal · perhitungan dampak regional", href: "/wilayah-data/acuan-pelabuhan",
  period: "2027–2061", locator: "kendal-fs-20261202 · kasus 12-S-D-tinggi · regionalImpact.kendal.totals",
  note: "Proyeksi pra-kelayakan program tahap 1–3 untuk seluruh Kabupaten Kendal, harga 2026.",
};
export const populationSource: SourceArtifact = {
  title: "Atlas Kendal · penduduk administrasi desa dan kelurahan", publisher: "Dispendukcapil Kabupaten Kendal",
  period: "Semester II 2024", locator: "Profil Perkembangan Kependudukan Kabupaten Kendal 2024 · jumlah penduduk menurut kecamatan dan desa/kelurahan",
  href: "https://dispendukcapil.kendalkab.go.id/assets2/download/ppid/berkala/profil%202024.pdf",
};
const scopeNames = {suppliers:"Transaksi pemasok",sme:"Register status UMKM",payroll:"Upah dan domisili pekerja"};
type Metric = { id: string; value: number | null; status: string; note?: string };

export function impactEvidence(metric: Metric | undefined, title: string, year: number, snapshot?: ProjectSnapshot): SourceEvidence {
  const rowKinds = metric?.id === "smeSales" ? ["suppliers","sme"] : metric?.id.startsWith("supplier") ? ["suppliers"]
    : metric?.id.startsWith("household") ? ["payroll"] : [];
  const artifacts: SourceArtifact[] = (snapshot?.imports ?? []).filter(row => row.years.includes(year) && rowKinds.includes(row.kind))
    .map(row => ({title:scopeNames[row.kind],publisher:"Impor pengguna",period:String(year),locator:row.id,
      note:`Berkas ${row.format.toUpperCase()} · SHA-256 ${row.sha256}`}));
  if (snapshot) artifacts.push({title:snapshot.name, publisher:"Mesin simulasi Kendal",period:String(year),
    href:snapshot.archived ? "/api/v3/kendal/macro/runs/" + encodeURIComponent(snapshot.runId) : undefined,
    locator:snapshot.runId, note:"Konfigurasi dan masukan proyek yang dipakai untuk menghitung tahun terpilih."});
  const portCase = snapshot?.port || snapshot?.name.startsWith("Pelabuhan Kendal");
  if (!metric || metric.value == null || metric.status === "unknown") {
    if (portCase) {
      const report = metric?.id.includes("Jobs") ? audit.reported.staff : audit.reported.operations;
      artifacts.push({title:report.locator,href:report.url,publisher:"Dinas Perhubungan Kabupaten Kendal",period:String(report.year),
        note:"Dokumen yang diperiksa hanya merinci kegiatan atau personel secara agregat. Angka proyek per desa membutuhkan bukti tambahan."});
    }
    return {title,kind:"missing",artifacts,note:metric?.note ?? "Belum tersedia nilai terverifikasi untuk wilayah, tahun, dan indikator ini."};
  }
  return {title,kind:metric.status === "recorded" ? "source" : "calculation",artifacts,
    note:metric.note ?? "Dihitung dari masukan skenario. Nilai wilayah mengikuti pembagian yang tersimpan dalam perhitungan."};
}
