// Paket parameter ILUSTRATIF. Semua nilai berstatus "asumsi": belum diputuskan pemilik, bukan fakta Kendal.
// Pengecualian tercatat: lintasan penduduk per kecamatan (`jalurPenduduk`) berstatus "diestimasi" dari data resmi BPS (dinamika.ts, data-penduduk-bps.ts);
// nilai global `pertumbuhanPendudukPerTahun` tinggal sebagai cadangan untuk kecamatan di luar tabel itu.
// Mengganti nilai di sini adalah satu-satunya jalan mengubah perilaku mesin; rumus tidak berubah.
import type { Assumptions, Family, FamilyParam, Mode } from "./jenis.ts";
import { JALUR_PENDUDUK_BPS, PENYUSUTAN_KAPASITAS } from "./dinamika.ts";

export const PARAMETER_VERSI = "ilustratif-2026-12-13";

const fam = (p: Omit<FamilyParam, "status">): FamilyParam => ({ ...p, status: "asumsi" });

export const FAMILY_PARAMS: Record<Family, FamilyParam> = {
  pendidikan: fam({ id: "pendidikan", label: "Pendidikan", satuan: "kursi", targetPerOrang: 1, bagianSasaran: 0.22,
    kernel: { tipe: "gaussian", t0Min: 20 }, modeBawaan: "motor", kapasitasBawaan: 800, kapasitasProyek: 400, biayaPerUnitRpJuta: 28, opexRasio: 0.04,
    kunjunganPerTerlayani: 220, hematPerKunjunganRp: 4000 }),
  kesehatan: fam({ id: "kesehatan", label: "Kesehatan", satuan: "kunjungan/tahun", targetPerOrang: 3, bagianSasaran: 1,
    kernel: { tipe: "gaussian", t0Min: 30 }, modeBawaan: "motor", kapasitasBawaan: 36000, kapasitasProyek: 36000, biayaPerUnitRpJuta: 0.3, opexRasio: 0.06,
    kunjunganPerTerlayani: 3, hematPerKunjunganRp: 6000 }),
  pasar_rakyat: fam({ id: "pasar_rakyat", label: "Pasar rakyat", satuan: "lapak", targetPerOrang: 0.004, bagianSasaran: 1,
    kernel: { tipe: "gaussian", t0Min: 25 }, modeBawaan: "motor", kapasitasBawaan: 600, kapasitasProyek: 150, biayaPerUnitRpJuta: 55, opexRasio: 0.05,
    kunjunganPerTerlayani: 52, hematPerKunjunganRp: 5000 }),
  pemerintahan: fam({ id: "pemerintahan", label: "Pemerintahan", satuan: "layanan/tahun", targetPerOrang: 1.2, bagianSasaran: 1,
    kernel: { tipe: "linear", t0Min: 30 }, modeBawaan: "motor", kapasitasBawaan: 9000, kapasitasProyek: 9000, biayaPerUnitRpJuta: 0.7, opexRasio: 0.05,
    kunjunganPerTerlayani: 1.2, hematPerKunjunganRp: 7000 }),
  pelayanan_sosial: fam({ id: "pelayanan_sosial", label: "Pelayanan sosial", satuan: "tempat", targetPerOrang: 0.02, bagianSasaran: 0.12,
    kernel: { tipe: "gaussian", t0Min: 35 }, modeBawaan: "motor", kapasitasBawaan: 40, kapasitasProyek: 40, biayaPerUnitRpJuta: 90, opexRasio: 0.07,
    kunjunganPerTerlayani: 24, hematPerKunjunganRp: 6000 }),
  budaya: fam({ id: "budaya", label: "Budaya", satuan: "kursi/sesi", targetPerOrang: 0.06, bagianSasaran: 1,
    kernel: { tipe: "gaussian", t0Min: 35 }, modeBawaan: "motor", kapasitasBawaan: 1800, kapasitasProyek: 1800, biayaPerUnitRpJuta: 4, opexRasio: 0.05,
    kunjunganPerTerlayani: 6, hematPerKunjunganRp: 6000 }),
  olahraga: fam({ id: "olahraga", label: "Olahraga", satuan: "jam-lapangan", targetPerOrang: 0.5, bagianSasaran: 0.45,
    kernel: { tipe: "gaussian", t0Min: 20 }, modeBawaan: "motor", kapasitasBawaan: 6000, kapasitasProyek: 6000, biayaPerUnitRpJuta: 0.45, opexRasio: 0.05,
    kunjunganPerTerlayani: 30, hematPerKunjunganRp: 3000 }),
  keselamatan: fam({ id: "keselamatan", label: "Keselamatan", satuan: "unit siaga", targetPerOrang: 0.00006, bagianSasaran: 1,
    kernel: { tipe: "step", t0Min: 15 }, modeBawaan: "mobil", kapasitasBawaan: 6, kapasitasProyek: 3, biayaPerUnitRpJuta: 2400, opexRasio: 0.12,
    kunjunganPerTerlayani: 0.05, hematPerKunjunganRp: 40000 }),
  kebencanaan: fam({ id: "kebencanaan", label: "Kebencanaan", satuan: "tempat aman", targetPerOrang: 0.05, bagianSasaran: 1,
    kernel: { tipe: "step", t0Min: 30 }, modeBawaan: "jalan", kapasitasBawaan: 3000, kapasitasProyek: 3000, biayaPerUnitRpJuta: 1.5, opexRasio: 0.03,
    kunjunganPerTerlayani: 0.02, hematPerKunjunganRp: 0 }),
  transportasi: fam({ id: "transportasi", label: "Transportasi", satuan: "penumpang/hari", targetPerOrang: 0.05, bagianSasaran: 1,
    kernel: { tipe: "gaussian", t0Min: 25 }, modeBawaan: "jalan", kapasitasBawaan: 3000, kapasitasProyek: 3000, biayaPerUnitRpJuta: 3, opexRasio: 0.08,
    kunjunganPerTerlayani: 200, hematPerKunjunganRp: 2500 }),
  utilitas: fam({ id: "utilitas", label: "Utilitas", satuan: "sambungan", targetPerOrang: 0.28, bagianSasaran: 1,
    kernel: { tipe: "linear", t0Min: 45 }, modeBawaan: "motor", kapasitasBawaan: 25000, kapasitasProyek: 25000, biayaPerUnitRpJuta: 0.4, opexRasio: 0.05,
    kunjunganPerTerlayani: 12, hematPerKunjunganRp: 1500 }),
  rth: fam({ id: "rth", label: "Ruang terbuka hijau", satuan: "m² efektif", targetPerOrang: 9, bagianSasaran: 1,
    kernel: { tipe: "gaussian", t0Min: 15 }, modeBawaan: "jalan", kapasitasBawaan: 300000, kapasitasProyek: 60000, biayaPerUnitRpJuta: 0.15, opexRasio: 0.03,
    kunjunganPerTerlayani: 40, hematPerKunjunganRp: 0 }),
};

export const ASSUMPTIONS: Assumptions = {
  tahunDasar: 2026, horizon: 10,
  pertumbuhanPendudukPerTahun: 0.008,
  jalurPenduduk: JALUR_PENDUDUK_BPS,
  penyusutanKapasitasPerTahun: PENYUSUTAN_KAPASITAS.rentang.dasar,
  kelokan: 1.3,
  kecepatanKmJam: { jalan: 4.5, motor: 25, mobil: 22, angkutan: 15 } satisfies Record<Mode, number>,
  waktuAksesMenit: { jalan: 0, motor: 2, mobil: 4, angkutan: 10 } satisfies Record<Mode, number>,
  lokal: { kontrak: 0.6, pemasok: 0.4, upah: 0.25, belanja: 0.6 },
  tahunOrangPerMiliar: 3.2,
  rampTahun: 2,
  efekJam: 0.6,
  status: "asumsi",
};

export function param(family: Family): FamilyParam { return FAMILY_PARAMS[family]; }
