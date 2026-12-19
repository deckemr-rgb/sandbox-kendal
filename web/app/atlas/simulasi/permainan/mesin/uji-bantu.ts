// Bantu uji (BUKAN berkas uji): templat mini bernilai tetap dan keadaan sintetis sehingga hasil mesin dapat dihitung dengan tangan.
// Dipakai uji emas (ekonomi-golden.test.ts), uji aturan keputusan, dan uji templat kustom. Tidak diimpor kode produksi.
import type { AksiTemplat, EfekAksi, KondisiSistem, NilaiBerlabel, ProyekUmum, Rentang, TemplatProyek } from "./dampak-tipe.ts";
import type { Status } from "./jenis.ts";
import { templatKustomKosong } from "./templat-proyek.ts";

export const R = (rendah: number, dasar: number, tinggi: number): Rentang => ({ rendah, dasar, tinggi });

/** nilai tetap (rendah = dasar = tinggi, status teramati): tanpa varian di Monte Carlo, cocok untuk hitungan tangan */
export const tetapNb = (v: number, status: Status = "teramati"): NilaiBerlabel => ({ rentang: R(v, v, v), status, sumber: "uji: nilai tetap untuk hitungan tangan", alasan: "Nilai tetap uji." });

/** nilai berrentang (status asumsi bila tidak disebut), untuk uji Monte Carlo dan keputusan */
export const rentangNb = (rendah: number, dasar: number, tinggi: number, status: Status = "asumsi"): NilaiBerlabel => ({ rentang: R(rendah, dasar, tinggi), status, sumber: "uji: rentang sintetis", alasan: "Rentang sintetis untuk uji." });

export const efekKapasitas = (tahap: string, koef: number | Rentang, pangkat?: { eksponen: number; acuan: number }): EfekAksi => ({
  jenis: "kapasitas", tahap, koefisien: typeof koef === "number" ? R(koef, koef, koef) : koef, status: typeof koef === "number" ? "teramati" : "asumsi", sumber: "uji", pangkat,
});
export const efekBiayaSatuan = (eps: number, pangkat: { eksponen: number; acuan: number }): EfekAksi => ({ jenis: "biaya_satuan", koefisien: R(eps, eps, eps), status: "teramati", sumber: "uji", pangkat });

export const aksiMini = (over: Partial<AksiTemplat> = {}): AksiTemplat => ({
  id: "a1", label: "Aksi 1", satuanBesaran: "unit", deskripsiAwam: "Aksi uji.", tahapSasaran: "t1", besaranMin: 1, besaranMaks: 100, besaranBawaan: 5, durasiBawaanTahun: 1,
  efek: [efekKapasitas("t1", 10_000)], biayaPerSatuan: tetapNb(2), ...over,
});

/**
 * Templat satu tahap bernilai tetap: kapasitas awal 100.000, permintaan 200.000 tanpa pertumbuhan (selalu melebihi kapasitas), biaya dasar 50 dan alternatif 100 (Rp ribu per satuan),
 * tanpa biaya tunggu (τ = 0 ⇒ antrean 0), rampa 4 tahun, biaya operasi 10% investasi, umur ekonomis 10 tahun, tanpa dampak turunan. Satu aksi: +10.000 kapasitas per unit, Rp2 miliar per unit.
 * Semua angka tetap (bukan asumsi berrentang) agar hasil dapat dihitung tangan; bukan model proyek nyata.
 */
export function templatMini(over: Partial<TemplatProyek> = {}): TemplatProyek {
  const dasar = templatKustomKosong("mini", "Templat mini uji");
  return {
    ...dasar,
    id: "mini", label: "Templat mini uji", kategori: "Uji", sumber: "uji", status: "teramati", catatan: [],
    tahap: [{ id: "t1", label: "Tahap 1", satuanFisik: "unit", urutan: 1, kapasitasAwal: tetapNb(100_000), deskripsiAwam: "Satu-satunya tahap." }],
    aksi: [aksiMini()],
    permintaan: { penggerak: "uji", satuanLayanan: "satuan", areaLayanan: null, awal: tetapNb(200_000), pertumbuhanPerTahun: tetapNb(0) },
    biaya: { dasarPerSatuanRpRibu: tetapNb(50), alternatifPerSatuanRpRibu: tetapNb(100), nilaiTungguPerHariRpRibu: tetapNb(0), waktuLayananHari: tetapNb(0), variasiKuadrat: tetapNb(1), utilisasiFisikPadaKapasitas: tetapNb(0.9) },
    waktu: { rampaTahun: 4 }, opexRasio: tetapNb(0.1), umurEkonomisTahun: tetapNb(10),
    dampakTurunan: [],
    ...over,
  };
}

/** proyek uji: mulai 2027, durasi 2 tahun (beroperasi 2029), besaran 5, biaya Rp10 miliar */
export const proyekMini = (t: TemplatProyek, over: Partial<ProyekUmum> = {}): ProyekUmum => ({
  id: "p1", nama: "Proyek uji", templatId: t.id, aksiId: t.aksi[0].id, besaran: 5, biayaMiliar: 10, statusBiaya: "asumsi", tahunMulai: 2027, durasiTahun: 2, lon: 110.2, lat: -7.0, ...over,
});

/** keadaan sistem sintetis (semua bidang bernilai netral kecuali yang disebut) */
export const kondisi = (tahun: number, over: Partial<KondisiSistem> = {}): KondisiSistem => ({
  tahun, kapasitasTahap: { t1: 0 }, kapasitasSistem: 0, titikSempit: "t1", titikSempitBerikut: "t1", kapasitasEfektifFaktor: 1, permintaan: 0, tertangani: 0, tertahan: 0, utilisasi: 0, tekananPermintaan: 0,
  antreanHari: 0, biayaPerSatuanLayanan: 0, kecepatanKmJam: null, faktorWaktuTempuh: 1, biayaKonstruksiMiliar: 0, biayaOperasiMiliar: 0, penjelasan: "", status: "asumsi", ...over,
});

/** mendekati sama dalam toleransi mutlak (default 1e-9) */
export const dekat = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol;
