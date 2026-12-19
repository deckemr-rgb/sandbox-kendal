// Satu jalur ringkasan proyek untuk UI (F23): `ringkasanProyek(ctx, scn, proyekId)` untuk SEMUA jenis proyek (akses, layanan area, ruas jaringan, simpul/kawasan).
// Hasil berstruktur sama: { ringkasanKeputusan, dampakDenganTanpa, perubahanPerDesa, titikSempit, penjelasan }.
// Dampak akses (ΔΦ, ΔΦ tertimbang kesenjangan, Δ menit) selalu dari mesin akses (simulasi.ts) sebagai SELISIH dengan − tanpa proyek ini (proyek lain di skenario tetap terpasang).
// Dampak turunan logistik (hasilLogistik) disertakan bila proyek berbasis templat. Rentang Monte Carlo berbenih tetap; parameter nilai manfaat per warga adalah ASUMSI berlabel.
// Rasio manfaat-biaya (F23, versi 2): manfaat dari ΔΦ MENTAH (warga-layanan tambahan terlayani), dinilai selama UMUR EKONOMIS aset (bukan horizon permainan, tanpa nilai sisa).
// Versi berbobot kesetaraan (ΔΦ × (1 − cakupan awal desa)) dipisahkan sebagai `rasioTertimbangKesetaraan`; ia ukuran prioritas pemerataan, bukan nilai uang. Pembanding 10 tahun: `rasioManfaatBiayaH10`.
//
// DUA LENSA, SATU CERITA (putaran 2). Proyek layanan area/utilitas dan ruas jaringan punya DUA rasio manfaat-biaya dari dua cara menghitung manfaat YANG SAMA (layanan tambahan bagi warga), bukan dua manfaat yang dijumlahkan:
//  - lensa "sistem" (templat; hasilLogistik): rantai kapasitas min(tahap) + antrean + biaya pengguna terhadap alternatif; mengacak kapasitas awal tahap, parameter antrean, biaya per satuan aksi, diskonto, umur.
//    Manfaat positif hanya bila kapasitas tambahan MENAIKKAN layanan tertangani atau memendekkan antrean: pada utilisasi sistem 0,80–0,88 pasar yang belum penuh tidak menghemat apa pun.
//  - lensa "akses" (ΔΦ): warga yang bertambah terlayani menurut letak fasilitas dan desa sebenarnya (mesin akses), dikali kunjungan per warga dan hemat per kunjungan (umum dan seluruhnya ASUMSI); rantai kapasitas ditahan pada nilai dasar.
// Penyebab keduanya berbeda: (1) lensa sistem meratakan seluruh area layanan menjadi SATU fasilitas bertipikal (kapasitas awal tipikal templat bila titik proyek bukan fasilitas yang sudah ada), lensa akses memakai letak nyata;
// (2) nilai satu layanan tambahan memakai dua himpunan asumsi berbeda; (3) lensa sistem mengacak kapasitas awal, lensa akses menahannya pada nilai dasar; (4) pada ruas jalan, lensa akses hanya mencakup kemudahan mencapai
// fasilitas layanan, satu bagian kecil dari manfaat jalan. LENSA UTAMA = sistem untuk semua proyek berbasis templat (alasan tertulis di `lensa.alasanUtama`): satu-satunya lensa yang dipakai pengusul, tornado, dan biaya impas, jadi usulan dan
// kartu setelah dipasang selaras. Lensa akses dilaporkan berdampingan (`lensa.kedua`) beserta kalimat penjelas; bila status keduanya berbeda kalimat itu menjadi alasan kedua di kartu. Manfaat TIDAK dijumlahkan (hitung ganda).
// Skala biaya disatukan: biaya konstruksi DAN operasi berskala sama terhadap pengali biaya (opex = rasio × biaya proyek), seperti jalur templat (proyek-umum.ts).
import type { Family, Project, Scenario, Status } from "./jenis.ts";
import type { BiayaImpas, ItemTornado, KeyakinanData, KondisiSistem, NilaiBerlabel, PerbandinganDenganTanpa, Persentil, Rekomendasi, RingkasanKeputusan, SebabNol, TemplatProyek } from "./dampak-tipe.ts";

import { type Konteks, type ManfaatGabungan, bandingkanKeadaan, biayaPerWargaTerlayani, jadwalBelanja, keluargaTahun, keluargaTerdampak, manfaatGabungan, mulaiOperasi, tahunEvaluasi } from "./simulasi.ts";
import { efekAkses, kelompokLayanan, kondisiLayanan, type KondisiLayananGrup } from "./layanan-akses.ts";
import { keProyekUmum } from "./konversi.ts";
import { hasilLogistik, type SistemLogistik } from "./logistik.ts";
import { templatDariUmum } from "./templat-proyek.ts";
import { DISKONTO } from "./dampak-turunan.ts";
import { HORIZON_PEMBANDING_TAHUN, UMUR_EKONOMIS_BAWAAN, batasiHorizon, horizonDariUmur, jedaSampaiOperasi, umurEkonomisDari } from "./ekonomi-proyek.ts";
import { AMBANG_PANGSA_TERPAKAI, SAMPEL_BAWAAN, hash01, hitungBiayaImpas, kondisiDariParameter, p103090, pangsaAsumsiTornado, persenPeluang, segitiga, susunKeputusan } from "./ketidakpastian.ts";
import { dk, dkOrang } from "./rumus.ts";

export type JenisRingkasan = "akses" | "layanan" | "ruas" | "simpul";

/** Asumsi nilai manfaat per warga terlayani tambahan; SEMUA berstatus asumsi (tanpa sumber), dipakai hanya untuk rasio manfaat-biaya berbasis ΔΦ. */
export const ASUMSI_NILAI_WARGA = {
  hematPerKunjunganRibuRp: { rendah: 20, dasar: 60, tinggi: 150, status: "asumsi" as const, sumber: "asumsi penyusun: ongkos perjalanan + waktu + biaya alternatif per kunjungan; belum bersumber" },
  kunjunganPerWargaPerTahun: { rendah: 2, dasar: 4, tinggi: 12, status: "asumsi" as const, sumber: "asumsi penyusun: kunjungan layanan per warga terlayani per tahun; belum bersumber" },
  pengaliBiaya: { rendah: 0.9, dasar: 1, tinggi: 1.4, status: "asumsi" as const, sumber: "asumsi penyusun: ketidakpastian biaya proyek akses tanpa templat (templat memakai rentang biaya sendiri)" },
};
/** Jumlah simulasi bawaan ringkasan proyek (kartu keputusan): sama dengan SAMPEL_BAWAAN (400), batas bawah dasar keputusan; permintaan lebih kecil (pratinjau peta) ditandai `pratinjau` pada keputusan. */
export const SAMPEL_RINGKASAN = SAMPEL_BAWAAN;
export const BENIH_RINGKASAN = 20261213;

export interface AksesRingkas {
  tahunEvaluasi: number; keluarga: Family[];
  /** ΔΦ: warga-layanan tambahan terlayani (dengan − tanpa proyek ini) */ dTerlayani: number;
  /** ΔΦ berbobot kesenjangan awal desa, ΔΦ × (1 − cakupan awal desa): ukuran prioritas pemerataan, BUKAN dasar nilai uang */ dTerlayaniTertimbang: number;
  /** menit yang DIHEMAT rata-rata (positif = lebih cepat), rata-rata tertimbang penduduk pada desa yang terjangkau di kedua keadaan */ dMenit: number; dGapPp: number; kapasitasTambahanOrang: number;
  /** ΔΦ ÷ kapasitas tambahan (0–1); null bila kapasitas tak bertambah (ruas jaringan) */ utilisasiBersih: number | null;
  /** biaya konstruksi proyek ÷ ΔΦ (Rp juta per warga tambahan terlayani); null bila ΔΦ ≈ 0 (A1: biayaPerWargaTerlayani) */ biayaPerWargaTerlayaniRpJuta: number | null;
  /** UTAMA (v2): nilai kini manfaat (ΔΦ MENTAH × nilai per warga) ÷ nilai kini biaya konstruksi + operasi selama umur ekonomis aset, p10/p50/p90. Sebelum v2 memakai ΔΦ tertimbang pada horizon permainan. */ rasioManfaatBiaya: Persentil;
  /** versi berbobot kesetaraan: sama dengan rasioManfaatBiaya tetapi manfaat memakai ΔΦ tertimbang (lebih kecil bila desa sasaran sudah terlayani); dipisahkan dari rasio utama */ rasioTertimbangKesetaraan: Persentil;
  /** pembanding: rasio utama pada 10 tahun pertama sejak tahun awal (cara lama; tidak dipakai keputusan) */ rasioManfaatBiayaH10: Persentil;
  /** rasio utama pada nilai DASAR semua parameter (tanpa sampel): titik tengah deterministik yang dapat dihitung tangan; p50 simulasi dapat berbeda karena rentang parameter tak simetris */ rasioDasar: number;
  rentangDeltaPhi: Persentil; rentangBiayaPerWargaRpJuta: Persentil | null;
  rekomendasi: RingkasanKeputusan["rekomendasi"];
  /** peluang (0–1) rasio utama ≥ 1 di antara sampel, dasar status rekomendasi */ peluangRasioMinSatu: number;
  /** keyakinan pada data: rendah bila > 50% ayunan rasio berasal dari angka tak bersumber */ keyakinanData: KeyakinanData;
  /** horizon penilaian dasar (tahun sejak tahun awal), apakah dari umur ekonomis (false bila ditetapkan lewat opsi.horizon), dan umur ekonomis yang dipakai (berstatus; asumsi bila tanpa templat) */
  horizonEkonomiTahun: number; horizonDariUmurEkonomis: boolean; umurEkonomis: NilaiBerlabel;
  sampel: number; benih: number;
  /** parameter yang diacak beserta statusnya */ asumsi: Array<{ id: string; label: string; rendah: number; dasar: number; tinggi: number; status: string; sumber: string }>;
  catatan: string[];
}
/** Dua cara menilai manfaat yang sama: "sistem" (kapasitas, antrean, biaya pengguna templat) dan "akses" (warga yang bertambah terlayani). Lihat komentar kepala berkas. */
export type NamaLensa = "sistem" | "akses";
export interface RingkasLensa {
  nama: NamaLensa;
  /** nama awam cara menghitung ini, siap disisipkan ke kalimat (mis. "kapasitas dan antrean layanan") */ label: string;
  rekomendasi: Rekomendasi;
  /** peluang (0–1) rasio manfaat-biaya ≥ 1 menurut lensa ini */ peluangRasioMinSatu: number;
  /** rasio manfaat-biaya tengah menurut lensa ini */ rasioP50: number;
}
export interface LensaKeputusan {
  /** lensa yang menentukan rekomendasi dan angka kartu */ utama: RingkasLensa;
  /** lensa pembanding (dilaporkan berdampingan, TIDAK dijumlahkan); null bila proyek hanya punya satu cara menghitung */ kedua: RingkasLensa | null;
  /** rekomendasi kedua lensa sama; true juga bila hanya ada satu lensa */ sepakat: boolean;
  /** satu lensa menyimpulkan layak dan yang lain belum layak: hasil peka terhadap cara menilai manfaat dan perlu dibaca hati-hati */ bertentangan: boolean;
  /** satu kalimat awam: mengapa lensa ini yang utama pada jenis proyek ini (uraian lengkapnya ada di `rincian`) */ alasanUtama: string;
  /**
   * kalimat awam (tanpa lambang statistik), PALING BANYAK TIGA kalimat pendek (sekitar 420 karakter) bila kedua lensa berbeda status: (1) apa yang diukur tiap lensa dan kesimpulannya, (2) satu sebab utama beda, (3) artinya bagi keputusan
   * (bila saling bertentangan memuat "belum pasti"; manfaat tak dijumlahkan). Satu baris pendek bila sepakat, kosong bila hanya satu lensa. Bila tidak sepakat, kalimat ini juga alasan kedua di kartu (`alasan[1]`).
   */ kalimat: string;
  /**
   * uraian lengkap untuk dilipat/dibuka pembaca (tiap butir satu kalimat awam, tanpa lambang statistik): angka tiap lensa (peluang dan kelipatan biaya), semua sebab beda yang berlaku (termasuk "titik ini bukan fasilitas
   * sejenis yang sudah ada"), arti penuh bagi keputusan, dan alasan tertulis lensa utama. Kosong bila hanya satu lensa.
   */ rincian: string[];
}
export interface RingkasanKeputusanProyek extends RingkasanKeputusan { akses: AksesRingkas | null; lensa: LensaKeputusan | null }

export interface PerubahanDesa {
  zoneId: string;
  /** akses: Δ warga terlayani (jumlah semua keluarga terdampak); simpul/kawasan: bobot pengaruh 0–1 */ delta: number;
  /** akses: Δ cakupan dalam poin persentase (Σ Δterlayani ÷ Σ kebutuhan × 100); simpul/kawasan: 0 */ deltaCakupanPp: number;
}

export interface TahapKapasitasRingkas { id: string; label: string; kapasitasDengan: number; kapasitasTanpa: number; satuan: string }
export interface TitikSempitInfo {
  /** titik sempit SESUDAH proyek (dengan proyek): setelah proyek menutup titik sempit awal, inilah pembatas berikutnya */ tahapId: string; tahapLabel: string; berikutId: string; berikutLabel: string;
  /** titik sempit SEBELUM proyek (tanpa proyek): tahap yang menahan layanan hari ini, sasaran yang tepat bagi proyek */ tahapAwalId: string; tahapAwalLabel: string;
  tahapSasaranId: string | null; tahapSasaranLabel: string | null;
  /** apakah tahap yang dinaikkan proyek adalah titik sempit sistem SEBELUM atau SESUDAH proyek (true juga bila proyek menutup titik sempit awal sehingga pembatas pindah ke tahap berikutnya); false ⇒ penambahan itu sia-sia sampai tahap lain dinaikkan */ sasaranAdalahTitikSempit: boolean;
  kapasitasEfektifFaktor: number; kapasitasEfektifFaktorTanpa: number;
  tahap: TahapKapasitasRingkas[];
  /** satu kalimat awam, mis. "Tempat tidur cukup, tetapi Tenaga medis jadi titik sempit" */ kalimat: string;
  /** satu kalimat peringatan bila tahap yang dinaikkan proyek BUKAN titik sempit (tambahan belum menaikkan layanan); null bila tidak ada masalah */ peringatan: string | null;
}

export interface DampakDenganTanpaProyek {
  tahunEvaluasi: number;
  /** selisih akses dari mesin akses; null untuk proyek yang tak mengubah Φ (pelabuhan, bandara, kawasan) */ akses: ManfaatGabungan | null;
  /** dampak turunan templat (dengan, tanpa, selisih, persentil MC); null untuk proyek akses murni */ turunan: PerbandinganDenganTanpa | null;
}

export interface RingkasanProyek {
  proyekId: string; jenis: JenisRingkasan; templatId: string | null; tahunEvaluasi: number; keluarga: Family[];
  ringkasanKeputusan: RingkasanKeputusanProyek;
  dampakDenganTanpa: DampakDenganTanpaProyek;
  /** SEMUA desa dunia (urutan dunia); gunakan `nDesaBerubah`/`nDesaDalamZona`, bukan panjang daftar ini, untuk menyebut jumlah desa terdampak */
  perubahanPerDesa: PerubahanDesa[];
  /** jumlah desa dalam zona proyek: delta > 0 pada `perubahanPerDesa` (akses: desa yang warga terlayaninya bertambah; simpul/kawasan: desa berbobot pengaruh > 0) */
  nDesaDalamZona: number;
  /** jumlah desa yang benar-benar BERUBAH menurut mesin akses (terlayani ≥ 0,5 warga atau waktu terdekat ≥ 0,05 menit atau status jangkauan beda; lintas keluarga = gabungan, bukan jumlah); null bila proyek tak mengubah akses (simpul/kawasan) */
  nDesaBerubah: number | null;
  /** indeks desa (urutan dunia) yang berubah, terurut menaik; null bila `nDesaBerubah` null */
  indeksDesaBerubah: number[] | null;
  satuanDelta: "warga_terlayani" | "bobot_pengaruh";
  titikSempit: TitikSempitInfo | null;
  /** peringatan satu kalimat bila proyek menambah tahap yang bukan titik sempit (dari titikSempit.peringatan atau keputusan); null bila tidak ada */
  peringatanTitikSempit: string | null;
  /** sebab nol per indikator ("manfaat_pengguna" dan id kanal) yang nol sepanjang horizon tampilan; kosong bila tak ada yang nol; null untuk proyek akses murni (tanpa dampak turunan) */
  sebabNol: Record<string, SebabNol> | null;
  penjelasan: string[];
}

const nUi = (v: number, d = 1) => dk(v, d);

function jenisRingkasan(p: Project): JenisRingkasan {
  const e = efekAkses(p);
  if (e?.tipe === "layanan") return "layanan";
  if (e?.tipe === "ruas" || p.jenis === "rute") return "ruas";
  return p.jenis === "logistik" ? "simpul" : "akses";
}

function titikSempitDari(t: TemplatProyek, dengan: KondisiSistem, tanpa: KondisiSistem, tahapSasaran: string | null, faktorDengan: number, faktorTanpa: number): TitikSempitInfo {
  const label = (id: string) => t.tahap.find(h => h.id === id)?.label ?? id;
  const tahap: TahapKapasitasRingkas[] = t.tahap.map(h => ({ id: h.id, label: h.label, kapasitasDengan: dengan.kapasitasTahap[h.id] ?? 0, kapasitasTanpa: tanpa.kapasitasTahap[h.id] ?? 0, satuan: h.satuanFisik }));
  const satuan = t.permintaan.satuanLayanan, kap = (k: KondisiSistem, id: string) => dkOrang(k.kapasitasTahap[id] ?? 0);
  // tahap sasaran MENGENA bila ia titik sempit sebelum proyek (menaikkannya menaikkan layanan, lalu pembatas boleh pindah ke tahap berikutnya) atau sesudahnya (proyek lain dalam kelompok yang sama mengubah pembatas); selain itu tambahannya menganggur
  const sasaranAdalah = tahapSasaran === null || tahapSasaran === tanpa.titikSempit || tahapSasaran === dengan.titikSempit;
  const pindah = dengan.titikSempit !== tanpa.titikSempit && dengan.kapasitasSistem > tanpa.kapasitasSistem + 1e-9 * Math.max(1, tanpa.kapasitasSistem);
  const lanjutan = dengan.titikSempitBerikut === dengan.titikSempit ? "" : `; setelah dinaikkan, titik sempit berikutnya ${label(dengan.titikSempitBerikut)} (${kap(dengan, dengan.titikSempitBerikut)})`;
  let kalimat: string;
  if (tahapSasaran !== null && !sasaranAdalah) kalimat = `${label(tahapSasaran)} cukup, tetapi ${label(dengan.titikSempit)} jadi titik sempit (${kap(dengan, dengan.titikSempit)} ${satuan}/tahun): menambah ${label(tahapSasaran).toLowerCase()} saja tidak menambah warga terlayani.`;
  else if (pindah) kalimat = `${label(tanpa.titikSempit)} adalah titik sempit awal (${kap(tanpa, tanpa.titikSempit)} ${satuan}/tahun); proyek menaikkan kapasitas sistem ke ${dkOrang(dengan.kapasitasSistem)} ${satuan}/tahun, lalu titik sempit pindah ke ${label(dengan.titikSempit)} (${kap(dengan, dengan.titikSempit)}).`;
  else kalimat = `${label(dengan.titikSempit)} adalah titik sempit (${kap(dengan, dengan.titikSempit)} ${satuan}/tahun)${lanjutan}.`;
  const peringatan = tahapSasaran !== null && !sasaranAdalah
    ? `Proyek ini menambah ${label(tahapSasaran)}, tetapi titik sempit sistem ada di ${label(dengan.titikSempit)} (${dkOrang(dengan.kapasitasTahap[dengan.titikSempit])} ${t.permintaan.satuanLayanan}/tahun): tambahan ini belum menaikkan layanan sampai ${label(dengan.titikSempit)} ikut dinaikkan.`
    : null;
  return { tahapId: dengan.titikSempit, tahapLabel: label(dengan.titikSempit), berikutId: dengan.titikSempitBerikut, berikutLabel: label(dengan.titikSempitBerikut), tahapAwalId: tanpa.titikSempit, tahapAwalLabel: label(tanpa.titikSempit),
    tahapSasaranId: tahapSasaran, tahapSasaranLabel: tahapSasaran ? label(tahapSasaran) : null, sasaranAdalahTitikSempit: sasaranAdalah,
    kapasitasEfektifFaktor: faktorDengan, kapasitasEfektifFaktorTanpa: faktorTanpa, tahap, kalimat, peringatan };
}

/** Selisih akses per desa (jumlah keluarga terdampak): Δ terlayani dan Δ cakupan (pp). */
function perubahanAkses(ctx: Konteks, scn: Scenario, p: Project, fams: Family[], tahun: number): PerubahanDesa[] {
  const tanpaSet = scn.proyek.filter(x => x.id !== p.id);
  const n = ctx.world.zones.length, dT = new Array<number>(n).fill(0), perm = new Array<number>(n).fill(0);
  for (const f of fams) {
    const a = keluargaTahun(ctx, scn.proyek, f, tahun, scn.moda), b = keluargaTahun(ctx, tanpaSet, f, tahun, scn.moda);
    for (let i = 0; i < n; i++) { const za = a.zones[i], zb = b.zones[i]; if (za.terlayani !== null && zb.terlayani !== null) dT[i] += za.terlayani - zb.terlayani; perm[i] += zb.permintaan; }
  }
  return ctx.world.zones.map((z, i) => ({ zoneId: z.id, delta: dT[i], deltaCakupanPp: perm[i] > 0 ? (100 * dT[i]) / perm[i] : 0 }));
}

const pvFaktor = (r: number, i: number) => Math.pow(1 + r, -i);

/** Manfaat tahunan relatif terhadap tahun evaluasi: 0 sebelum beroperasi, naik linear selama rampa, 1 sesudahnya. */
const pangsaOperasi = (ctx: Konteks, p: Project, tahun: number): number => { const sejak = tahun - mulaiOperasi(p); return sejak < 0 ? 0 : Math.min(1, (sejak + 1) / (ctx.asumsi.rampTahun + 1)); };

/** Fungsi respons ΔΦ tertimbang terhadap pengali ΔC (layanan): 5 titik dihitung dengan mesin akses, interpolasi linear di antaranya (di luar jangkauan: dijepit ke ujung). */
function kurvaResponsLayanan(ctx: Konteks, scn: Scenario, p: Project, g: KondisiLayananGrup, fam: Family, tahun: number, dasar: { tertimbang: number; terlayani: number }): (m: number) => { tertimbang: number; terlayani: number } {
  const titik = [0.5, 0.75, 1, 1.25, 1.5];
  const tanpaSet = scn.proyek.filter(x => x.id !== p.id);
  const a0 = keluargaTahun(ctx, tanpaSet, fam, tahun, scn.moda);
  const proksi = (m: number): Project => ({ id: `proksi-${p.id}`, nama: "proksi kapasitas", family: fam, jenis: g.fasilitasId ? "kapasitas" : "bangun", fasilitasId: g.fasilitasId ?? undefined, lon: g.lon, lat: g.lat,
    kapasitas: g.deltaKeluarga * m, mulai: p.mulai, tahunBangun: p.tahunBangun, biayaRpMiliar: 0 });
  const nilai = titik.map(m => { const mf = bandingkanKeadaan(ctx, keluargaTahun(ctx, [...tanpaSet, proksi(m)], fam, tahun, scn.moda), a0); return { tertimbang: mf.dTerlayaniTertimbang ?? 0, terlayani: mf.dTerlayani }; });
  const ref = nilai[2];
  // skala ke angka resmi proyek (kelompok bersama proyek lain): bentuk kurva dari proksi, tinggi dari dampak sebenarnya
  const sT = ref.tertimbang > 1e-9 ? dasar.tertimbang / ref.tertimbang : 0, sL = ref.terlayani > 1e-9 ? dasar.terlayani / ref.terlayani : 0;
  return m => {
    const x = Math.min(titik[titik.length - 1], Math.max(titik[0], m));
    let i = 0; while (i < titik.length - 2 && x > titik[i + 1]) i++;
    const w = (x - titik[i]) / (titik[i + 1] - titik[i]);
    return { tertimbang: (nilai[i].tertimbang + (nilai[i + 1].tertimbang - nilai[i].tertimbang) * w) * sT, terlayani: (nilai[i].terlayani + (nilai[i + 1].terlayani - nilai[i].terlayani) * w) * sL };
  };
}

/**
 * Biaya (konstruksi + operasi) satu tahun pada satu sampel, dikalikan faktor diskonto `f`: pengali biaya `pengaliBiaya` menskala konstruksi DAN operasi sama besar, karena opex = rasio × biaya proyek
 * (jalur templat melakukan hal yang sama: proyek-umum.ts menambah biaya × pengali ke dasar opex). Sebelum putaran 2 jalur akses hanya menskala konstruksi, jadi dua lensa memakai skala biaya berbeda.
 */
export const biayaTahunSampel = (b: { konstruksi: number; opex: number }, pengaliBiaya: number, f: number): number => (b.konstruksi + b.opex) * pengaliBiaya * f;

// ---------------------------------------------------------------------------------------------------------------------------------
// Dua lensa
// ---------------------------------------------------------------------------------------------------------------------------------
const namaRek = (r: Rekomendasi) => r.replace("_", " ");
const labelLensa = (nama: NamaLensa, jenis: JenisRingkasan): string => (nama === "sistem"
  ? (jenis === "ruas" ? "biaya perjalanan seluruh pengguna ruas" : jenis === "simpul" ? "kapasitas, antrean, dan biaya pengguna sistem" : "kapasitas dan antrean layanan")
  : (jenis === "ruas" ? "kemudahan warga mencapai fasilitas layanan" : "warga yang terjangkau dan terlayani"));

/** Alasan tertulis lensa utama menurut jenis proyek, SATU kalimat (lihat komentar kepala berkas); uraian lengkapnya: `alasanLensaUtamaRinci`. */
export function alasanLensaUtama(jenis: JenisRingkasan, adaKedua: boolean): string {
  if (!adaKedua) return jenis === "akses"
    ? "Proyek ini tidak punya model templat, jadi satu-satunya cara menilai manfaat adalah jumlah warga yang bertambah terlayani."
    : "Proyek ini tidak mengubah akses warga ke layanan dasar, jadi satu-satunya cara menilai manfaat adalah kapasitas, antrean, dan biaya pengguna sistem.";
  if (jenis === "ruas") return "Manfaat jalan terutama penghematan biaya perjalanan seluruh pengguna ruas; cara akses hanya mencakup bagian kecilnya.";
  return "Cara utama memakai kapasitas, antrean, dan biaya pengguna milik templat, cara yang sama dengan pengusul dan biaya impas, jadi usulan dan kartu setelah dipasang selaras.";
}
/** Uraian lengkap alasan lensa utama (untuk `rincian`); kosong bila hanya satu lensa. */
export function alasanLensaUtamaRinci(jenis: JenisRingkasan, adaKedua: boolean): string {
  if (!adaKedua) return "";
  if (jenis === "ruas") return "Manfaat jalan terutama penghematan biaya perjalanan seluruh pengguna ruas (cara utama); cara akses hanya mencakup kemudahan warga mencapai fasilitas layanan, satu bagian kecil dari manfaat jalan.";
  return "Cara utama memakai rantai kapasitas, antrean, dan biaya pengguna milik templat serta mengacak kapasitas awalnya; hanya cara ini yang dipakai pengusul dan biaya impas, jadi usulan dan kartu setelah dipasang selaras. Cara akses menjadi pembanding karena nilai per warganya umum dan seluruhnya asumsi.";
}

interface MasukanLensa {
  jenis: JenisRingkasan;
  sistem: RingkasanKeputusan | null; sebabNol: Record<string, SebabNol> | null;
  akses: AksesRingkas | null; keputusanAkses: RingkasanKeputusan | null;
  /** true bila titik proyek bukan fasilitas sejenis yang sudah ada (diperlakukan fasilitas baru oleh mesin akses); null bila tak berlaku */ fasilitasBaru: boolean | null;
}

/** Klausa pendek mengapa lensa sistem menemukan sedikit manfaat (dari kode sebab nol pada keadaan dasar), tanpa lambang statistik. */
const klausaSistemNol = (kode: string | undefined): string => (kode === "kapasitas_tak_terpakai" ? "permintaan belum melebihi kapasitas semula sehingga layanan yang tertangani tidak bertambah"
  : kode === "biaya_di_atas_alternatif" ? "biaya layanan tetap di atas biaya alternatif sehingga pengguna tidak beralih"
  : kode === "kapasitas_tak_berubah" ? "tahap yang ditambah bukan titik sempit sehingga kapasitas sistem tidak naik"
  : "penghematan biaya pengguna kecil dibanding biayanya");

/** Angka ringkas satu lensa untuk kalimat awam (tanpa lambang statistik selain ≥). */
const angkaLensa = (r: RingkasLensa) => `peluang manfaat ≥ biaya ${persenPeluang(r.peluangRasioMinSatu)}%, manfaat tengah ${dk(r.rasioP50, 2)} kali biaya`;
/** Klausa sangat pendek (untuk kalimat ringkas) mengapa lensa sistem menemukan sedikit manfaat. */
const klausaSistemNolPendek = (kode: string | undefined): string => (kode === "kapasitas_tak_terpakai" ? "permintaan belum melebihi kapasitas semula"
  : kode === "biaya_di_atas_alternatif" ? "biaya layanan tetap di atas biaya alternatif"
  : kode === "kapasitas_tak_berubah" ? "tahap yang ditambah bukan titik sempit"
  : "penghematan biaya pengguna kecil dibanding biayanya");

/**
 * Merakit dua lensa dari keputusan sistem (templat) dan keputusan akses (ΔΦ). null bila proyek tak punya model sama sekali.
 * Kalimat penjelas hanya memuat kata sehari-hari (tanpa Φ, ΔΦ, pp, p10, p50, p90, B/C, ENPV); angka berupa peluang (%) dan kelipatan biaya.
 * Tiga bagian bila berbeda: (1) apa yang diukur tiap lensa dan kesimpulannya, (2) mengapa berbeda (dari diagnosis, bukan dari tebakan), (3) artinya bagi keputusan; manfaat tidak pernah dijumlahkan.
 */
export function rakitLensa(x: MasukanLensa): LensaKeputusan | null {
  const { sistem, akses, keputusanAkses } = x;
  const ringkas = (nama: NamaLensa, k: RingkasanKeputusan): RingkasLensa => ({ nama, label: labelLensa(nama, x.jenis), rekomendasi: k.rekomendasi, peluangRasioMinSatu: k.peluangRasioMinSatu, rasioP50: k.rasioManfaatBiaya.p50 });
  if (sistem) {
    const utama = ringkas("sistem", sistem);
    const kedua = akses && keputusanAkses && (x.jenis === "layanan" || x.jenis === "ruas") ? ringkas("akses", keputusanAkses) : null;
    const sepakat = kedua === null || kedua.rekomendasi === utama.rekomendasi;
    const bertentangan = kedua !== null && ((kedua.rekomendasi === "layak" && utama.rekomendasi === "belum_layak") || (kedua.rekomendasi === "belum_layak" && utama.rekomendasi === "layak"));
    let kalimat = "";
    const rincian: string[] = [];
    if (kedua && akses) {
      rincian.push(
        `Cara utama (${utama.label}): ${namaRek(utama.rekomendasi)}; ${angkaLensa(utama)}.`,
        `Cara kedua (${kedua.label}): ${namaRek(kedua.rekomendasi)}; ${angkaLensa(kedua)}.`,
      );
      if (sepakat) kalimat = `Dua cara menghitung manfaat (${utama.label}; ${kedua.label}) sama-sama menyimpulkan ${namaRek(utama.rekomendasi)}.`;
      else {
        const bagianManfaat = sistem.biayaImpas ? sistem.biayaImpas.pangsaManfaatPositif : null;
        let sebabPendek: string, sebabRinci: string;
        if (x.jenis === "ruas") {
          sebabPendek = "Cara kedua hanya menghitung warga yang jadi lebih mudah mencapai fasilitas layanan, satu bagian kecil dari manfaat jalan.";
          sebabRinci = "Cara kedua hanya menghitung warga yang jadi lebih mudah mencapai fasilitas layanan lewat ruas ini, satu bagian kecil dari manfaat jalan, sedangkan cara utama menghitung penghematan biaya perjalanan seluruh pengguna ruas.";
        } else if (akses.dTerlayani < 0.5) {
          sebabPendek = "Pada nilai dasar proyek ini tidak menambah warga terlayani, jadi cara kedua tidak menemukan manfaat.";
          sebabRinci = "Pada nilai dasar proyek ini tidak menambah warga terlayani (tahap yang diperluas bukan titik sempit, atau tak ada warga belum terlayani di sekitar lokasinya), sehingga cara kedua tidak menemukan manfaat; cara utama mengacak kapasitas awal tiap tahap, jadi pada sebagian simulasi tahap itu menjadi titik sempit dan proyek bermanfaat.";
        } else if (utama.rasioP50 < 0.05 && kedua.rekomendasi !== "belum_layak") {
          const kode = x.sebabNol?.manfaat_pengguna?.kode;
          sebabPendek = `Cara utama hampir tidak menemukan manfaat karena ${klausaSistemNolPendek(kode)}, sedangkan cara kedua menghitung ${dkOrang(akses.dTerlayani)} warga tambahan terlayani.`;
          sebabRinci = `Cara utama hampir tidak menemukan manfaat${bagianManfaat !== null ? ` (hanya pada ${persenPeluang(bagianManfaat)}% simulasi)` : ""} karena ${klausaSistemNol(kode)}, sedangkan cara kedua menghitung ${dkOrang(akses.dTerlayani)} warga tambahan terlayani di sekitar lokasi (nilai tiap kunjungan pada cara kedua adalah asumsi umum, belum bersumber).`;
        } else {
          sebabPendek = "Keduanya menilai satu layanan tambahan dengan asumsi berbeda.";
          sebabRinci = "Keduanya menilai satu layanan tambahan dengan asumsi berbeda: cara utama dari biaya pengguna dan antrean milik templat, cara kedua dari kunjungan dan hemat per kunjungan yang umum dan seluruhnya asumsi.";
        }
        rincian.push(sebabRinci);
        if (x.jenis === "layanan" && x.fasilitasBaru) rincian.push("Titik ini bukan fasilitas sejenis yang sudah ada: cara utama memakai kapasitas awal tipikal templat (asumsi), sedangkan cara kedua memperlakukannya sebagai fasilitas baru.");
        const [artiPendek, artiRinci] = x.jenis === "ruas"
          ? [bertentangan ? "Keduanya tidak dijumlahkan; keputusan mengikuti cara utama, tetapi karena satu layak dan yang lain belum layak, anggap hasil ini belum pasti." : "Keduanya tidak dijumlahkan; keputusan mengikuti cara utama.",
            "Keduanya tidak dijumlahkan: cara kedua hanya sebagian kecil manfaat jalan, jadi selisih ini wajar dan keputusan mengikuti cara utama; yang perlu dibaca, manfaat yang terhitung bersandar pada penghematan perjalanan, bukan pada akses ke layanan."]
          : bertentangan
            ? ["Keduanya tidak dijumlahkan; karena satu layak dan yang lain belum layak, anggap hasil ini belum pasti.",
              "Keduanya mengukur manfaat yang sama dengan cara berbeda dan tidak dijumlahkan; karena satu menyimpulkan layak dan yang lain belum layak, anggap hasil ini belum pasti dan periksa kapasitas serta kebutuhan setempat sebelum memutuskan."]
            : ["Keduanya tidak dijumlahkan; hasilnya peka terhadap cara menilai manfaat, jadi baca keduanya.",
              "Keduanya mengukur manfaat yang sama dengan cara berbeda dan tidak dijumlahkan; hasilnya peka terhadap cara menilai manfaat, jadi baca keduanya sebelum memutuskan."];
        rincian.push(artiRinci);
        kalimat = `Cara utama (${utama.label}) menyimpulkan ${namaRek(utama.rekomendasi)}; cara kedua (${kedua.label}) menyimpulkan ${namaRek(kedua.rekomendasi)}. ${sebabPendek} ${artiPendek}`;
      }
      const rinciUtama = alasanLensaUtamaRinci(x.jenis, true);
      if (rinciUtama) rincian.push(rinciUtama);
    }
    return { utama, kedua, sepakat, bertentangan, alasanUtama: alasanLensaUtama(x.jenis, kedua !== null), kalimat, rincian };
  }
  if (keputusanAkses) return { utama: ringkas("akses", keputusanAkses), kedua: null, sepakat: true, bertentangan: false, alasanUtama: alasanLensaUtama("akses", false), kalimat: "", rincian: [] };
  return null;
}

export interface OpsiRingkasan {
  /** jumlah simulasi lensa akses; bawaan SAMPEL_RINGKASAN (400). Di bawah SAMPEL_MIN_KEPUTUSAN hasil berlabel `pratinjau` (mis. lapisan peta yang hanya memakai perubahan per desa). */ sampel?: number; benih?: number;
  /** jumlah simulasi lensa sistem (templat/logistik); bawaan mengikuti `sampel` bila diberikan, selain itu SAMPEL_BAWAAN (400) */ sampelTemplat?: number;
  /** horizon penilaian ekonomi yang ditetapkan pemanggil (tahun sejak tahun awal); tanpa ini horizon = jeda sampai operasi + umur ekonomis aset */ horizon?: number;
}

/** Parameter berrentang yang diacak pada rasio proyek akses (id unik; `hash` = kunci benih sampel, dipertahankan agar urutan sampel stabil). */
interface ParAkses { id: string; hash: string; label: string; rendah: number; dasar: number; tinggi: number; status: Status }

/**
 * Ringkasan SATU proyek (apa pun jenisnya) dalam skenario; null bila id tak ditemukan.
 * Deterministik. Untuk proyek layanan area (rumah sakit, pasar, air bersih): kapasitas efektif rantai → kapasitas keluarga (F22), dampak turunan tetap tersedia.
 * Untuk ruas jaringan: perubahan waktu tempuh (F21) pada semua keluarga. Untuk simpul/kawasan: hanya dampak turunan, `perubahanPerDesa` berisi bobot zona pengaruh.
 */
export function ringkasanProyek(ctx: Konteks, scn: Scenario, proyekId: string, opsi: OpsiRingkasan = {}): RingkasanProyek | null {
  const p = scn.proyek.find(x => x.id === proyekId);
  if (!p) return null;
  const jenis = jenisRingkasan(p);
  const umum = keProyekUmum(p), t = templatDariUmum(p.umum);
  const tahun = tahunEvaluasi(ctx, scn, [p]);
  const fams = jenis === "simpul" ? [] : keluargaTerdampak([p]);
  const tanpaSet = scn.proyek.filter(x => x.id !== p.id);
  const akses = fams.length ? manfaatGabungan(ctx, scn.moda, scn.proyek, tanpaSet, tahun, fams) : null;
  const penjelasan: string[] = [];

  // --- dampak turunan templat (logistik) --------------------------------------------------------------------------------------------------------------
  let sistem: SistemLogistik | undefined;
  if (p.jenis === "logistik") {
    const hl = hasilLogistik(ctx, scn, "dasar", { sampel: opsi.sampelTemplat ?? opsi.sampel ?? SAMPEL_BAWAAN, benih: opsi.benih, horizonEkonomi: opsi.horizon });
    sistem = hl.sistem.find(s => s.proyekIds.includes(p.id));
  }

  // --- titik sempit -------------------------------------------------------------------------------------------------------------------------------------
  let titikSempit: TitikSempitInfo | null = null;
  let grupLayanan: { g: KondisiLayananGrup; fam: Family } | null = null;
  if (jenis === "layanan" && t?.keluargaAkses) {
    const fam = t.keluargaAkses as Family;
    const gr = kelompokLayanan(scn.proyek, fam).find(x => x.proyek.some(q => q.id === p.id));
    if (gr) {
      const g = kondisiLayanan(ctx, gr, tahun);
      grupLayanan = { g, fam };
      const aksi = t.aksi.find(a => a.id === umum?.aksiId);
      titikSempit = titikSempitDari(t, g.dengan, g.tanpa, aksi?.tahapSasaran ?? null, g.kapasitasEfektifFaktor, g.kapasitasEfektifFaktorTanpa);
      penjelasan.push(titikSempit.kalimat);
      penjelasan.push(`Kapasitas efektif rantai ${dkOrang(g.dengan.kapasitasSistem)} ${t.permintaan.satuanLayanan}/tahun (min tahap) dari ${dkOrang(g.tanpa.kapasitasSistem)}; ditambahkan ke mesin akses ${dkOrang(g.deltaKeluarga)} satuan ${fam} sebagai ${g.keteranganTempat}.`);
    }
  } else if (sistem && t) {
    const h = sistem.hasil, i = h.kondisiDengan.length - 1;
    titikSempit = titikSempitDari(t, h.kondisiDengan[i], h.kondisiTanpa[i], t.aksi.find(a => a.id === umum?.aksiId)?.tahapSasaran ?? null, h.kondisiDengan[i].kapasitasEfektifFaktor, h.kondisiTanpa[i].kapasitasEfektifFaktor);
  }

  // --- perubahan per desa -----------------------------------------------------------------------------------------------------------------------------
  let perubahan: PerubahanDesa[];
  let satuan: RingkasanProyek["satuanDelta"] = "warga_terlayani";
  if (fams.length) perubahan = perubahanAkses(ctx, scn, p, fams, tahun);
  else {
    satuan = "bobot_pengaruh";
    const peta = new Map((sistem?.hasil.zonaPengaruh ?? []).map(z => [z.zoneId, z.bobot]));
    const maks = Math.max(1e-12, ...peta.values());
    perubahan = ctx.world.zones.map(z => ({ zoneId: z.id, delta: (peta.get(z.id) ?? 0) / maks, deltaCakupanPp: 0 }));
    penjelasan.push("Proyek ini tidak mengubah akses layanan (Φ); peta menampilkan zona pengaruh (bobot relatif), bukan perubahan warga terlayani.");
  }

  // --- ringkasan akses + Monte Carlo ----------------------------------------------------------------------------------------------------------------
  let aksesRingkas: AksesRingkas | null = null;
  let keputusanAkses: RingkasanKeputusan | null = null;
  if (akses) {
    const n = opsi.sampel ?? SAMPEL_RINGKASAN, benih = opsi.benih ?? BENIH_RINGKASAN;
    // F23 v2: manfaat dan biaya dinilai selama UMUR EKONOMIS aset (templat bila ada, selain itu bawaan berstatus asumsi), bukan scn.horizon; opsi.horizon menetapkan horizon sendiri
    const umurNb = t ? umurEkonomisDari(t) : UMUR_EKONOMIS_BAWAAN;
    const paksa = opsi.horizon !== undefined;
    const jeda = jedaSampaiOperasi(mulaiOperasi(p), scn.tahunAwal);
    const horizonDasar = paksa ? batasiHorizon(opsi.horizon as number) : horizonDariUmur(jeda, umurNb.rentang.dasar);
    const horizonMaks = Math.max(HORIZON_PEMBANDING_TAHUN, paksa ? horizonDasar : horizonDariUmur(jeda, umurNb.rentang.tinggi));
    const jadwal = jadwalBelanja(ctx, [p], scn.tahunAwal, horizonMaks);
    const biayaKonstruksi = [...jadwal.values()].reduce((a, b) => a + b.konstruksi, 0);
    const bersih = (v: number) => (Math.abs(v) < 1e-6 ? 0 : v); // derau numerik aliran (±1e-9) bukan dampak
    const dTert = bersih(akses.dTerlayaniTertimbang ?? 0);
    const dTl = bersih(akses.dTerlayani);
    const respons = grupLayanan && grupLayanan.g.deltaKeluarga > 1e-9 && dTert > 1e-9
      ? kurvaResponsLayanan(ctx, scn, p, grupLayanan.g, grupLayanan.fam, tahun, { tertimbang: dTert, terlayani: dTl }) : null;
    // rentang pengali kapasitas dari rentang koefisien efek aksi (hanya layanan)
    const aksiT = t?.aksi.find(a => a.id === umum?.aksiId);
    const efekKap = aksiT?.efek.find(e => e.jenis === "kapasitas");
    const rKap = efekKap ? efekKap.koefisien : null;
    const rBiaya = aksiT ? aksiT.biayaPerSatuan.rentang : null;
    const A = ASUMSI_NILAI_WARGA;
    const par: ParAkses[] = [
      { id: "hemat", hash: "hemat", label: "Hemat per kunjungan (ribu Rp)", rendah: A.hematPerKunjunganRibuRp.rendah, dasar: A.hematPerKunjunganRibuRp.dasar, tinggi: A.hematPerKunjunganRibuRp.tinggi, status: A.hematPerKunjunganRibuRp.status },
      { id: "kunjungan", hash: "kunj", label: "Kunjungan per warga terlayani per tahun", rendah: A.kunjunganPerWargaPerTahun.rendah, dasar: A.kunjunganPerWargaPerTahun.dasar, tinggi: A.kunjunganPerWargaPerTahun.tinggi, status: A.kunjunganPerWargaPerTahun.status },
      aksiT && rBiaya && rBiaya.dasar > 0
        ? { id: "biaya", hash: "biaya", label: "Pengali biaya per satuan aksi (templat)", rendah: rBiaya.rendah / rBiaya.dasar, dasar: 1, tinggi: rBiaya.tinggi / rBiaya.dasar, status: aksiT.biayaPerSatuan.status }
        : { id: "biaya", hash: "biaya", label: "Pengali biaya proyek", rendah: A.pengaliBiaya.rendah, dasar: A.pengaliBiaya.dasar, tinggi: A.pengaliBiaya.tinggi, status: A.pengaliBiaya.status },
      ...(respons && efekKap && rKap && rKap.dasar > 0 ? [{ id: "kapasitas", hash: "kap", label: "Pengali kapasitas efek aksi (templat)", rendah: rKap.rendah / rKap.dasar, dasar: 1, tinggi: rKap.tinggi / rKap.dasar, status: efekKap.status } as ParAkses] : []),
      { id: "diskonto", hash: "diskonto", label: "Laju diskonto", rendah: DISKONTO.rentang.rendah, dasar: DISKONTO.rentang.dasar, tinggi: DISKONTO.rentang.tinggi, status: DISKONTO.status },
      ...(paksa ? [] : [{ id: "umur", hash: "umur", label: "Umur ekonomis aset (tahun operasi)", rendah: umurNb.rentang.rendah, dasar: umurNb.rentang.dasar, tinggi: umurNb.rentang.tinggi, status: umurNb.status } as ParAkses]),
    ];
    // satu evaluasi rasio untuk satu set nilai parameter: manfaat = ΔΦ × kunjungan × hemat × pangsa operasi, didiskonto; ΔΦ dianggap tetap pada nilai tahun evaluasi selama umur aset
    const hitung = (v: Record<string, number>) => {
      const dp = respons ? respons(v.kapasitas ?? 1) : { tertimbang: dTert, terlayani: dTl };
      const Hs = paksa ? horizonDasar : horizonDariUmur(jeda, v.umur ?? umurNb.rentang.dasar);
      const perWarga = v.kunjungan * v.hemat / 1e6;
      let pvB = 0, pvM = 0, pvB10 = 0, pvM10 = 0;
      for (let k = 0; k < Math.max(Hs, HORIZON_PEMBANDING_TAHUN); k++) {
        const y = scn.tahunAwal + k, b = jadwal.get(y), f = pvFaktor(v.diskonto, k);
        const biayaK = b ? biayaTahunSampel(b, v.biaya, f) : 0, manfaatK = perWarga * pangsaOperasi(ctx, p, y) * f;
        if (k < Hs) { pvB += biayaK; pvM += manfaatK; }
        if (k < HORIZON_PEMBANDING_TAHUN) { pvB10 += biayaK; pvM10 += manfaatK; }
      }
      return {
        dp, pvB, pvManfaat: dp.terlayani * pvM, raw: pvB > 0 ? dp.terlayani * pvM / pvB : 0, tertimbang: pvB > 0 ? dp.tertimbang * pvM / pvB : 0, h10: pvB10 > 0 ? dp.terlayani * pvM10 / pvB10 : 0,
      };
    };
    const rasio: number[] = [], rasioT: number[] = [], rasioH10: number[] = [], dPhi: number[] = [], bpw: number[] = [], pvManfaatS: number[] = [], pvBiayaS: number[] = [];
    const nilai: Record<string, number[]> = Object.fromEntries(par.map(x => [x.id, [] as number[]]));
    let tanpaBiaya = true;
    for (let i = 0; i < n; i++) {
      const v: Record<string, number> = {};
      for (const x of par) { const s = segitiga(hash01(benih, i, `${p.id}|${x.hash}`), x.rendah, x.dasar, x.tinggi); v[x.id] = s; nilai[x.id].push(s); }
      const h = hitung(v);
      if (h.pvB > 0) tanpaBiaya = false;
      rasio.push(h.raw); rasioT.push(h.tertimbang); rasioH10.push(h.h10); dPhi.push(h.dp.terlayani); pvManfaatS.push(h.pvManfaat); pvBiayaS.push(h.pvB);
      const bw = biayaPerWargaTerlayani(biayaKonstruksi * v.biaya, h.dp.terlayani);
      if (bw !== null) bpw.push(bw);
    }
    // sensitivitas satu-per-satu (tornado mini) atas rasio utama: dasar pangsa asumsi (keyakinan data), risiko utama, dan syarat parameter
    const dasarV: Record<string, number> = Object.fromEntries(par.map(x => [x.id, x.dasar]));
    const hasilDasar = hitung(dasarV).raw;
    const torn: ItemTornado[] = [];
    for (const x of par) {
      if (!(x.tinggi > x.rendah)) continue;
      const lo = hitung({ ...dasarV, [x.id]: x.rendah }).raw, hi = hitung({ ...dasarV, [x.id]: x.tinggi }).raw;
      torn.push({ parameter: x.id, label: x.label, hasilRendah: lo, hasilDasar, hasilTinggi: hi, ayunan: Math.abs(hi - lo), pangsaPengaruh: 0, status: x.status });
    }
    const totalAyunan = torn.reduce((a, x) => a + x.ayunan, 0);
    for (const x of torn) x.pangsaPengaruh = totalAyunan > 0 ? x.ayunan / totalAyunan : 0;
    torn.sort((a, b) => b.ayunan - a.ayunan || a.parameter.localeCompare(b.parameter));

    const rasioP = p103090(rasio), rasioTP = p103090(rasioT), rasioH10P = p103090(rasioH10);
    const peluang = n > 0 ? rasio.filter(r => r >= 1).length / n : 0;
    const dasarBpw = biayaPerWargaTerlayani(biayaKonstruksi, dTl);
    const tahunPenuh = mulaiOperasi(p) + ctx.asumsi.rampTahun;
    const sebab: string[] = [];
    if (dTl === 0) sebab.push(`Proyek tidak menambah warga terlayani pada ${tahun} (ΔΦ = 0), sehingga manfaat yang dihitung nol; penyebab umum: fasilitas di luar jangkauan atau titik sempit di tahap lain.`);
    if (titikSempit?.peringatan) sebab.push(titikSempit.peringatan);
    const terpakai = akses.utilisasiBersih != null ? Math.min(1, Math.max(0, akses.utilisasiBersih as number)) : null;
    if (terpakai !== null && terpakai < AMBANG_PANGSA_TERPAKAI && dTl > 0) sebab.push(`Hanya ${dk(100 * terpakai, 0)}% kapasitas tambahan dipakai warga tambahan terlayani; sisanya menganggur karena tahap lain membatasi sistem atau warga di sekitar tidak menjangkau/membutuhkannya, jadi ukuran proyek lebih kecil memakai biaya lebih efisien.`);
    if (tahun < tahunPenuh) sebab.push(`Tahun evaluasi dibatasi akhir horizon skenario (${tahun}), sebelum dampak penuh (${tahunPenuh}); ΔΦ dianggap tetap pada nilai tahun itu sehingga rasio cenderung terlalu rendah.`);
    keputusanAkses = susunKeputusan({
      ada: n > 0 && !tanpaBiaya,
      alasanTakAda: n === 0 ? "Simulasi ketidakpastian tidak dijalankan, jadi rasio manfaat-biaya belum dapat dinilai." : "Biaya proyek (konstruksi dan operasi) bernilai nol, jadi rasio manfaat-biaya tidak terdefinisi.",
      rasio: rasioP, rasioH10: rasioH10P, peluang, torn, sebab,
      kondisi: () => {
        for (const x of torn) {
          if (!(x.ayunan > 0)) break;
          const q = par.find(y => y.id === x.parameter);
          if (!q) continue;
          const k = kondisiDariParameter(rasio, nilai[q.id], { kunci: q.id, label: q.label, dasar: q.dasar, arah: x.hasilTinggi >= x.hasilRendah ? "tinggi" : "rendah" });
          if (k) return k;
        }
        return null;
      },
      catatanSyarat: ["Hemat per kunjungan dan frekuensi kunjungan dari survei rumah tangga atau data layanan setempat.", ...(t?.catatan ?? [])],
      peringatanTitikSempit: titikSempit?.peringatan ?? null, pangsaKapasitasTerpakai: terpakai, titikSempitSetelah: "-", titikSempitSebelum: "-",
      horizonEkonomi: horizonDasar, horizonDariUmur: !paksa, umurEkonomis: umurNb, tahunAwal: scn.tahunAwal, subjek: "warga",
      sampel: n, biayaImpas: n > 0 && !tanpaBiaya ? hitungBiayaImpas(pvManfaatS, pvBiayaS, p.biayaRpMiliar) : null,
    });
    aksesRingkas = {
      tahunEvaluasi: tahun, keluarga: fams, dTerlayani: dTl, dTerlayaniTertimbang: dTert, dMenit: akses.dMenit, dGapPp: akses.dGapPp, kapasitasTambahanOrang: akses.kapasitasTambahanOrang ?? 0,
      utilisasiBersih: akses.utilisasiBersih ?? null, biayaPerWargaTerlayaniRpJuta: dasarBpw, rasioManfaatBiaya: rasioP, rasioTertimbangKesetaraan: rasioTP, rasioManfaatBiayaH10: rasioH10P, rasioDasar: hasilDasar,
      rentangDeltaPhi: p103090(dPhi), rentangBiayaPerWargaRpJuta: bpw.length >= Math.ceil(n * 0.5) ? p103090(bpw) : null, rekomendasi: keputusanAkses.rekomendasi,
      peluangRasioMinSatu: peluang, keyakinanData: keputusanAkses.keyakinanData, horizonEkonomiTahun: horizonDasar, horizonDariUmurEkonomis: !paksa, umurEkonomis: umurNb, sampel: n, benih,
      asumsi: [
        { id: "hemat", label: "Hemat per kunjungan (ribu Rp)", ...A.hematPerKunjunganRibuRp }, { id: "kunjungan", label: "Kunjungan per warga terlayani per tahun", ...A.kunjunganPerWargaPerTahun },
        ...(aksiT && rBiaya && rBiaya.dasar > 0 ? [{ id: "biaya", label: "Biaya per satuan aksi (templat)", rendah: rBiaya.rendah, dasar: rBiaya.dasar, tinggi: rBiaya.tinggi, status: aksiT.biayaPerSatuan.status, sumber: aksiT.biayaPerSatuan.sumber }] : [{ id: "biaya", label: "Pengali biaya", ...A.pengaliBiaya }]),
        ...(efekKap && rKap ? [{ id: "kapasitas", label: "Koefisien kapasitas aksi (templat)", rendah: rKap.rendah, dasar: rKap.dasar, tinggi: rKap.tinggi, status: efekKap.status, sumber: efekKap.sumber }] : []),
        { id: "diskonto", label: "Laju diskonto", rendah: DISKONTO.rentang.rendah, dasar: DISKONTO.rentang.dasar, tinggi: DISKONTO.rentang.tinggi, status: DISKONTO.status, sumber: DISKONTO.sumber },
        ...(paksa ? [] : [{ id: "umur", label: "Umur ekonomis aset (tahun operasi)", rendah: umurNb.rentang.rendah, dasar: umurNb.rentang.dasar, tinggi: umurNb.rentang.tinggi, status: umurNb.status, sumber: umurNb.sumber }]),
      ],
      catatan: [
        `Manfaat dihitung dari ΔΦ mentah (warga-layanan tambahan terlayani) × kunjungan per warga × hemat per kunjungan selama ${paksa ? `horizon ${horizonDasar} tahun yang ditetapkan pemanggil` : `umur ekonomis aset (±${dk(umurNb.rentang.dasar, 0)} tahun operasi, horizon ${horizonDasar} tahun sejak ${scn.tahunAwal})`}, tanpa nilai sisa; kedua nilai per warga adalah asumsi penyusun tanpa sumber, jadi hasil ini berdasarkan asumsi, belum terverifikasi data.`,
        `ΔΦ dianggap tetap pada nilai tahun ${tahun} selama umur aset (tanpa pertumbuhan permintaan atau penurunan kapasitas); biaya mencakup konstruksi dan operasi tahunan, tanpa penggantian peralatan.`,
        "Versi berbobot kesetaraan (ΔΦ × (1 − cakupan awal desa)) dilaporkan terpisah sebagai rasioTertimbangKesetaraan: ia memberi bobot pada desa yang kurang terlayani dan bukan ukuran nilai uang.",
        ...(jenis === "ruas" ? ["Ketidakpastian kecepatan koridor tidak diacak pada ΔΦ (mesin akses memakai nilai dasar); rentang berasal dari biaya, nilai manfaat per warga, diskonto, dan umur aset."] : []),
        `Rentang p10–p90 dari ${n} sampel berbenih tetap.`,
      ],
    };
    penjelasan.push(`ΔΦ ${dkOrang(dTl)} warga-layanan (tertimbang kesenjangan ${dkOrang(dTert)}) pada ${tahun}; ${dasarBpw !== null ? `biaya ${nUi(dasarBpw, 2)} juta Rp per warga tambahan terlayani` : "tidak ada warga tambahan terlayani sehingga biaya per warga tak bermakna"}${akses.utilisasiBersih != null ? `; ${dk(100 * (akses.utilisasiBersih as number), 0)}% kapasitas tambahan benar-benar terpakai` : ""}.`);
    penjelasan.push(`Rasio manfaat-biaya dinilai selama ${paksa ? `horizon ${horizonDasar} tahun (ditetapkan pemanggil)` : `umur ekonomis aset (horizon ${horizonDasar} tahun sejak ${scn.tahunAwal})`}: tengah ${nUi(rasioP.p50, 2)}, peluang ≥ 1 sebesar ${dk(100 * peluang, 0)}%; pembanding 10 tahun pertama ${nUi(rasioH10P.p50, 2)}; versi berbobot kesetaraan ${nUi(rasioTP.p50, 2)}.`);
    if (jenis === "ruas") penjelasan.push(`Waktu tempuh rata-rata dihemat ${nUi(akses.dMenit, 2)} menit (positif = lebih cepat); jalan kaki tidak terpengaruh jalan raya.`);
  }

  // --- keputusan ----------------------------------------------------------------------------------------------------------------------------------------------
  const tanpaModel = () => susunKeputusan({
    ada: false, alasanTakAda: "Proyek ini tidak punya model manfaat pada jenis ini.", rasio: { p10: 0, p50: 0, p90: 0 }, rasioH10: { p10: 0, p50: 0, p90: 0 }, peluang: 0, torn: [], kondisi: () => null, sebab: [], catatanSyarat: [],
    peringatanTitikSempit: null, titikSempitSetelah: "-", titikSempitSebelum: "-", horizonEkonomi: 0, horizonDariUmur: false, umurEkonomis: UMUR_EKONOMIS_BAWAAN, tahunAwal: scn.tahunAwal, subjek: "warga", sampel: 0,
  });
  const dasarKeputusan: RingkasanKeputusan = sistem?.hasil.keputusan ?? keputusanAkses ?? tanpaModel();
  const lensa = rakitLensa({ jenis, sistem: sistem?.hasil.keputusan ?? null, sebabNol: sistem?.hasil.sebabNol ?? null, akses: aksesRingkas, keputusanAkses, fasilitasBaru: grupLayanan ? grupLayanan.g.fasilitasId === null : null });
  // bila kedua lensa berbeda status, kalimat penjelas menjadi alasan kedua di kartu (setelah angka utama), jadi pembaca tidak melihat satu status tanpa tahu cara lain menilainya
  const alasanKartu = lensa && lensa.kedua && !lensa.sepakat && lensa.utama.nama === "sistem" ? [dasarKeputusan.alasan[0], lensa.kalimat, ...dasarKeputusan.alasan.slice(1)] : dasarKeputusan.alasan;
  const ringkasanKeputusan: RingkasanKeputusanProyek = { ...dasarKeputusan, alasan: alasanKartu, akses: aksesRingkas, lensa };

  return {
    proyekId: p.id, jenis, templatId: umum?.templatId ?? null, tahunEvaluasi: tahun, keluarga: fams, ringkasanKeputusan,
    dampakDenganTanpa: { tahunEvaluasi: tahun, akses, turunan: sistem?.hasil.dampak ?? null },
    perubahanPerDesa: perubahan, nDesaDalamZona: perubahan.filter(x => x.delta > 0).length, nDesaBerubah: akses ? akses.nDesaBerubah ?? null : null, indeksDesaBerubah: akses?.indeksDesaBerubah ? [...akses.indeksDesaBerubah] : null,
    satuanDelta: satuan, titikSempit, peringatanTitikSempit: titikSempit?.peringatan ?? dasarKeputusan.peringatanTitikSempit ?? null,
    sebabNol: sistem?.hasil.sebabNol ?? null, penjelasan,
  };
}
