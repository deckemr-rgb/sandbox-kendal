// Analisis dampak ekonomi makro dengan dan tanpa proyek (permintaan pengguna 13 Des 2026; kerangka: "Analisis With and Without Dampak Ekonomi Makro Proyek").
// Murni dan deterministik. Tidak menghitung ulang dampak proyek: angka tahun operasi penuh dan angka pembangunan dibaca dari `DampakDaerah` (dampak-daerah-*.ts) agar tidak bertentangan dengan kartu,
// lalu DISEBAR menurut waktu (pembangunan, masa naik, operasi) dan dibandingkan dengan garis dasar kota tanpa proyek:
//   dampak = dengan − tanpa, per indikator dan per tahun (bukan sebelum − sesudah, yang memasukkan pertumbuhan alami kota sebagai jasa proyek).
// Rantai: belanja pembangunan di Kendal → efek langsung (nilai tambah) → efek tak langsung (rantai pasok, pengganda tabel I-O) → efek induced (belanja rumah tangga dari tambahan pendapatan).
// Hindari hitung ganda: baris `nilai_tambah` tahap operasi dari modul dampak sudah memuat efek langsung (dan berantai bila modulnya memakainya); efek induced ditambahkan terpisah dan hanya sekali.
// Semua angka dalam Rp miliar harga 2025 (tanpa inflasi umum). Tiga skenario: pesimis, dasar, optimis (batas bawah, tengah, batas atas rentang tiap sumber).
import type { Status } from "./jenis.ts";
import type { Scenario } from "./jenis.ts";
import type { Konteks } from "./simulasi.ts";
import type { AngkaPerkiraan, BarisHitungPoin, DampakDaerah } from "./saran-dampak-tipe.ts";
import { keProyekUmum } from "./konversi.ts";
import { operasiMulai } from "./proyek-umum.ts";
import { templatDariUmum } from "./templat-proyek.ts";
import * as EKO from "./parameter-ekonomi-daerah.ts";
import * as MK from "./parameter-makro-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";
import { rpAwamUmum } from "./dampak-daerah-umum.ts";
import { dkGrup, dkOrang } from "./rumus.ts";

export type NamaSkenarioMakro = "pesimis" | "dasar" | "optimis";
export type FaseMakro = "persiapan" | "pembangunan" | "masa_naik" | "operasi";

/** satu tahun: garis tanpa proyek, garis dengan proyek, dan rincian selisihnya */
export interface TahunMakro {
  tahun: number; fase: FaseMakro;
  pdrbTanpa: number; pdrbDengan: number;
  /** tambahan nilai tambah (Rp miliar) menurut asal */
  langsung: number; takLangsung: number; induced: number;
  pekerjaTanpa: number; pekerjaDengan: number;
  /** pekerjaan tercipta di lokasi/di Kendal tahun ini: sementara (pembangunan) dan tetap (operasi + efek berantai) */
  kerjaSementara: number; kerjaTetap: number;
  tptTanpa: number; tptDengan: number;
  padTanpa: number; padDengan: number;
  investasiProyek: number; investasiMasuk: number;
  /** belanja lokal tambahan tahun ini sebagai persen PDRB tanpa proyek */
  tekananHargaPersen: number;
  pendapatanPekerja: number; konsumsiTambahan: number;
}
export interface RingkasSkenarioMakro {
  nama: NamaSkenarioMakro;
  pdrbKumulatif: number; pdrbTahunAcuan: number; pdrbPuncakPembangunan: number;
  kerjaSementaraPuncak: number; kerjaTetapAcuan: number;
  padTahunAcuan: number; padKumulatif: number; tptSelisihPp: number;
  pengganda: number;
}
export interface BarisHasilMakro {
  id: string; label: string; satuan: string;
  tanpa: number | null; dengan: number | null; dampak: number | null; persen: number | null;
  /** angka tampil siap baca */ teksTanpa: string; teksDengan: string; teksDampak: string; teksPersen: string;
  status: Status;
}
export interface AspekMakro {
  id: string; judul: string; kelompok: "inti" | "pelengkap";
  /** SATU kalimat berangka awam */ ringkas: string;
  hitung: BarisHitungPoin[];
  status: Status;
  /** true bila aspek tidak dapat diangkakan (dijelaskan jujur, tanpa angka karangan) */ tanpaAngka: boolean;
}
export interface AsumsiMakro { label: string; teks: string; status: Status; sumber: string }
export interface DampakMakro {
  judul: string;
  /** tahun proyek mulai, mulai beroperasi, operasi penuh, dan tahun acuan tabel (= operasi penuh) */
  tahunMulai: number; tahunOperasi: number; tahunPenuh: number; tahunAcuan: number;
  satuan: "Rp miliar, harga 2025";
  seri: TahunMakro[];
  skenario: Record<NamaSkenarioMakro, RingkasSkenarioMakro>;
  tabel: BarisHasilMakro[];
  /** tabel per fase: pembangunan (sementara) dan operasi (tetap) */
  perFase: { fase: "pembangunan" | "operasi"; label: string; baris: { label: string; teks: string }[] }[];
  /** 3–5 poin eksekutif (siap tampil dengan perhitungannya) */
  eksekutif: { id: string; ringkas: string; hitung: BarisHitungPoin[]; status: Status }[];
  aspek: AspekMakro[];
  asumsiGarisDasar: AsumsiMakro[];
  asumsiProyek: AsumsiMakro[];
  /** perbandingan sebelum-sesudah dan dengan-tanpa memakai angka proyek ini (nilai tambah tahun acuan) */
  pembeda: { dasar: number; tanpa: number; dengan: number; sebelumSesudah: number; denganTanpa: number; teksDasar: string; teksTanpa: string; teksDengan: string; teksSebelumSesudah: string; teksDenganTanpa: string };
  kesimpulan: string;
  catatan: string[];
  sumber: string[];
  /** true bila operasi hanya potensi bersyarat (belum ada tambahan kegiatan menurut mesin) */ operasiBersyarat: boolean;
}

// ───────────────────────── pembantu ─────────────────────────
const IDX: Record<NamaSkenarioMakro, 0 | 1 | 2> = { pesimis: 0, dasar: 1, optimis: 2 };
/** nilai parameter menurut skenario: pesimis = nilai yang MENGECILKAN dampak, optimis = yang membesarkan (arah dinyatakan lewat `naik`) */
function pilih(p: ParamDaerah, s: NamaSkenarioMakro, naik = true): number {
  if (s === "dasar") return p.nilai;
  const rendah = Math.min(p.rendah, p.nilai), tinggi = Math.max(p.tinggi, p.nilai);
  return (s === "optimis") === naik ? tinggi : rendah;
}
const adaNilai = (p: ParamDaerah) => p.status !== "belum_tersedia" && Number.isFinite(p.nilai) && p.nilai > 0;
const ambilAngka = (d: DampakDaerah | null, ids: string[]): { id: string; a: AngkaPerkiraan } | null => {
  if (!d) return null;
  for (const id of ids) { const b = d.baris.find(x => x.id === id && x.angka); if (b?.angka) return { id, a: b.angka }; }
  return null;
};
const nilaiSkenario = (a: AngkaPerkiraan | null, s: NamaSkenarioMakro): number => (a ? (s === "pesimis" ? a.p10 : s === "optimis" ? a.p90 : a.p50) : 0);
const bulat = (x: number, d = 2): number => { if (!(Math.abs(x) > 0)) return 0; const e = Math.pow(10, Math.floor(Math.log10(Math.abs(x))) - (d - 1)); return Math.round(x / e) * e; };
const orang = (x: number): string => `${dkOrang(bulat(x, 2))}`;
const rp = (m: number): string => (Math.abs(m) < 0.0005 ? "Rp0" : `${m < 0 ? "minus " : ""}${rpAwamUmum(Math.abs(m))}`);
const pen = (x: number, d = 2): string => (Math.abs(x) < 1e-9 ? "0" : dkGrup(bulat(x, d), Math.max(0, d - 1 - Math.floor(Math.log10(Math.abs(x))))));
/** rupiah tepat untuk tabel dengan-tanpa (angka besar tidak boleh dibulatkan sampai selisihnya hilang): "Rp98.912 miliar" */
const rpTepat = (m: number): string => `Rp${dkGrup(Math.abs(m) >= 100 ? Math.round(m) : Math.round(m * 10) / 10, Math.abs(m) >= 100 ? 0 : 1)} miliar`;
const orangTepat = (x: number): string => `${dkGrup(Math.round(x), 0)} orang`;
const gabungStatus = (...s: Status[]): Status => (s.includes("belum_tersedia") ? "belum_tersedia" : s.includes("asumsi") ? "asumsi" : s.includes("diestimasi") ? "diestimasi" : "teramati");

interface Rantai {
  mulai: number; lama: number; operasi: number; penuh: number; ramp: number;
  biaya: number; bersyarat: boolean;
  belanjaLokal: number; kerjaKons: number; vaOps: number; kerjaOps: number; padOps: number; invMasuk: number;
  adaVaOps: boolean; adaKerjaOps: boolean; adaPadOps: boolean;
}

function jalankan(r: Rantai, s: NamaSkenarioMakro, tahunAwal: number, tahunAkhir: number): TahunMakro[] {
  const g = pilih(MK.PERTUMBUHAN_RIIL, s, true) / 100, gk = MK.LAJU_PENDUDUK.nilai / 100;
  const pg = pilih(EKO.PENGGANDA_OUTPUT_RITEL, s), va = pilih(EKO.RASIO_NILAI_TAMBAH_OUTPUT, s), vaRitel = pilih(EKO.RASIO_NILAI_TAMBAH_OUTPUT_RITEL, s);
  const upahTahunMiliar = (MK.UMK_KENDAL_BULAN.nilai * 12 * pilih(MK.KELIPATAN_UPAH_TERHADAP_UMK, s)) / 1e9;
  const mpc = pilih(MK.KECENDERUNGAN_KONSUMSI, s), lokal = pilih(MK.BAGIAN_BELANJA_DI_KENDAL, s), pKendal = pilih(MK.BAGIAN_PEKERJA_KENDAL_KONSTRUKSI, s), dariMenganggur = pilih(MK.BAGIAN_PEKERJA_DARI_PENGANGGUR, s);
  const pajak = adaNilai(EKO.RASIO_PAJAK_DAERAH_PDRB) ? pilih(EKO.RASIO_PAJAK_DAERAH_PDRB, s) / 100 : 0, retr = adaNilai(EKO.RASIO_RETRIBUSI_PDRB) ? pilih(EKO.RASIO_RETRIBUSI_PDRB, s) / 100 : 0;
  const pdrbPerPekerja = EKO.PDRB_PER_PEKERJA.nilai; // Rp juta per orang per tahun
  const akRasio = 1 / (1 - MK.TPT_KENDAL.nilai / 100);
  const hasil: TahunMakro[] = [];
  for (let y = tahunAwal; y <= tahunAkhir; y++) {
    const dt = y - MK.TAHUN_DASAR_MAKRO;
    const pdrbTanpa = EKO.PDRB_KENDAL.nilai * Math.pow(1 + g, dt), pekerjaTanpa = MK.PEKERJA_KENDAL.nilai * Math.pow(1 + gk, dt);
    const angkatan = pekerjaTanpa * akRasio, penganggurTanpa = angkatan - pekerjaTanpa, padTanpa = EKO.PAD_KENDAL.nilai * (pdrbTanpa / EKO.PDRB_KENDAL.nilai);
    const sejak = y - r.mulai;
    const fase: FaseMakro = sejak < 0 ? "persiapan" : sejak < r.lama ? "pembangunan" : y < r.penuh ? "masa_naik" : "operasi";
    let langsung = 0, takLangsung = 0, kerjaSem = 0, kerjaTetapLangsung = 0, pad = 0, invProyek = 0, invMasuk = 0, spendLokal = 0, kerjaKendal = 0;
    if (fase === "pembangunan") {
      spendLokal = r.belanjaLokal / r.lama;
      langsung = spendLokal * va; takLangsung = spendLokal * Math.max(0, pg - 1) * va;
      kerjaSem = r.kerjaKons / r.lama; kerjaKendal += kerjaSem * pKendal;
      invProyek = r.biaya / r.lama;
    } else if (fase === "masa_naik" || fase === "operasi") {
      const frac = fase === "operasi" ? 1 : Math.min(1, (y - r.operasi + 1) / (r.ramp + 1));
      langsung = r.vaOps * frac; kerjaTetapLangsung = r.kerjaOps * frac; kerjaKendal += kerjaTetapLangsung * pKendal;
      pad = r.padOps * frac;
      if (r.invMasuk > 0 && y - r.operasi >= 0 && y - r.operasi <= r.ramp) invMasuk = r.invMasuk / (r.ramp + 1);
      spendLokal = r.vaOps * frac; // tekanan permintaan pada masa operasi mengikuti tambahan nilai tambah
    }
    // induced: pendapatan pekerja (pekerja di Kendal × upah) → konsumsi × bagian belanja di Kendal → nilai tambah ritel
    const pekerjaLangsungTotal = kerjaSem + kerjaTetapLangsung;
    const pendapatan = pekerjaLangsungTotal * pKendal * upahTahunMiliar;
    const konsumsi = pendapatan * mpc * lokal;
    const induced = konsumsi * vaRitel;
    const kerjaInduced = (induced * 1000) / pdrbPerPekerja;
    const kerjaTetap = kerjaTetapLangsung + (fase === "pembangunan" ? 0 : kerjaInduced), kerjaSementara = kerjaSem + (fase === "pembangunan" ? kerjaInduced : 0);
    const tambahVA = langsung + takLangsung + induced;
    if (fase === "pembangunan") pad = tambahVA * (pajak + retr);
    else if (pad === 0 && tambahVA > 0 && !r.adaPadOps) pad = 0; // tanpa angka PAD operasi tidak dikarang
    else if (fase !== "persiapan") pad += induced * (pajak + retr);
    // pengangguran: hanya pekerjaan yang diisi warga Kendal yang dapat menurunkan penganggur
    const kerjaWarga = (kerjaKendal + kerjaInduced), penurunan = kerjaWarga * dariMenganggur;
    const penganggurDengan = Math.max(0, penganggurTanpa - penurunan);
    hasil.push({
      tahun: y, fase, pdrbTanpa, pdrbDengan: pdrbTanpa + tambahVA, langsung, takLangsung, induced,
      pekerjaTanpa, pekerjaDengan: pekerjaTanpa + kerjaSementara + kerjaTetap, kerjaSementara, kerjaTetap,
      tptTanpa: (100 * penganggurTanpa) / angkatan, tptDengan: (100 * penganggurDengan) / angkatan,
      padTanpa, padDengan: padTanpa + pad, investasiProyek: invProyek, investasiMasuk: invMasuk,
      tekananHargaPersen: (100 * spendLokal) / pdrbTanpa, pendapatanPekerja: pendapatan, konsumsiTambahan: konsumsi,
    });
  }
  return hasil;
}

function ringkasSkenario(nama: NamaSkenarioMakro, seri: TahunMakro[], tahunAcuan: number): RingkasSkenarioMakro {
  const dV = (t: TahunMakro) => t.pdrbDengan - t.pdrbTanpa, acuan = seri.find(t => t.tahun === tahunAcuan) ?? seri[seri.length - 1];
  const bangun = seri.filter(t => t.fase === "pembangunan");
  const dasarNilai = bangun.reduce((m, t) => m + t.langsung, 0), kons = bangun.reduce((m, t) => m + t.langsung + t.takLangsung + t.induced, 0);
  return {
    nama, pdrbKumulatif: seri.reduce((m, t) => m + dV(t), 0), pdrbTahunAcuan: dV(acuan), pdrbPuncakPembangunan: bangun.length ? Math.max(...bangun.map(dV)) : 0,
    kerjaSementaraPuncak: Math.max(0, ...seri.map(t => t.kerjaSementara)), kerjaTetapAcuan: acuan.kerjaTetap,
    padTahunAcuan: acuan.padDengan - acuan.padTanpa, padKumulatif: seri.reduce((m, t) => m + (t.padDengan - t.padTanpa), 0),
    tptSelisihPp: acuan.tptDengan - acuan.tptTanpa,
    pengganda: dasarNilai > 0 ? kons / dasarNilai : 1,
  };
}

const baris = (id: string, label: string, satuan: string, tanpa: number | null, dengan: number | null, status: Status, fmt: (x: number) => string, fmtD: (x: number) => string): BarisHasilMakro => {
  const dampak = tanpa !== null && dengan !== null ? dengan - tanpa : null;
  const persen = dampak !== null && tanpa ? (100 * dampak) / tanpa : null;
  return { id, label, satuan, tanpa, dengan, dampak, persen, teksTanpa: tanpa === null ? "belum tersedia" : fmt(tanpa), teksDengan: dengan === null ? "belum tersedia" : fmt(dengan), teksDampak: dampak === null ? "belum tersedia" : Math.abs(dampak) < 1e-9 ? "0" : `${dampak >= 0 ? "+" : "−"}${fmtD(Math.abs(dampak))}`, teksPersen: persen === null ? "–" : Math.abs(persen) < 1e-9 ? "0%" : `${persen >= 0 ? "+" : "−"}${pen(Math.abs(persen), 2)}%`, status };
};

// ───────────────────────── fungsi utama ─────────────────────────
/** null bila proyek bukan jenis yang punya model dampak daerah (`dampak` null) atau tidak punya jadwal dan biaya. */
export function dampakMakro(ctx: Konteks, scn: Scenario, proyekId: string, dampak: DampakDaerah | null): DampakMakro | null {
  if (!dampak) return null;
  const p = scn.proyek.find(x => x.id === proyekId);
  const ini = p ? keProyekUmum(p) : null;
  const t = p?.umum ? templatDariUmum(p.umum) : null;
  if (!p || !ini || !t || !(ini.biayaMiliar > 0) || !adaNilai(EKO.PDRB_KENDAL)) return null;
  void ctx;
  const mulai = ini.tahunMulai, lama = Math.max(1, ini.durasiTahun), operasi = operasiMulai(ini), ramp = Math.max(0, t.waktu.rampaTahun), penuh = operasi + ramp;
  const tahunAwal = Math.min(scn.tahunAwal, mulai), tahunAkhir = Math.min(tahunAwal + 40, penuh + 5);

  const kons = ambilAngka(dampak, ["konstruksi_belanja_lokal"]), konsK = ambilAngka(dampak, ["konstruksi_kerja"]);
  const vaT = ambilAngka(dampak, ["nilai_tambah", "pdrb_tambahan"]), vaP = ambilAngka(dampak, ["potensi_pdrb"]);
  const kjT = ambilAngka(dampak, ["tenaga_kerja"]), kjP = ambilAngka(dampak, ["potensi_tenaga_kerja"]);
  const pdT = ambilAngka(dampak, ["penerimaan_daerah", "pad_tambahan"]), pdP = ambilAngka(dampak, ["potensi_pad_tambahan", "potensi_pajak_daerah"]);
  const invA = ambilAngka(dampak, ["investasi_tertanam"]);
  // operasi bersyarat: modul hanya memberi "potensi" (belum ada tambahan kegiatan): pesimis dan dasar nol, optimis memakai potensi
  const bersyarat = !vaT && !!vaP;
  const sumberVA = vaT?.a ?? vaP?.a ?? null, sumberKJ = kjT?.a ?? kjP?.a ?? null, sumberPD = pdT?.a ?? pdP?.a ?? null;
  const nilaiOps = (a: AngkaPerkiraan | null, s: NamaSkenarioMakro) => (bersyarat ? (s === "optimis" ? a?.p50 ?? 0 : 0) : nilaiSkenario(a, s));

  const buatRantai = (s: NamaSkenarioMakro): Rantai => ({
    mulai, lama, operasi, penuh, ramp, biaya: ini.biayaMiliar, bersyarat,
    belanjaLokal: nilaiSkenario(kons?.a ?? null, s), kerjaKons: nilaiSkenario(konsK?.a ?? null, s),
    vaOps: nilaiOps(sumberVA, s), kerjaOps: nilaiOps(sumberKJ, s), padOps: nilaiOps(sumberPD, s), invMasuk: nilaiOps(invA?.a ?? null, s),
    adaVaOps: !!sumberVA, adaKerjaOps: !!sumberKJ, adaPadOps: !!sumberPD,
  });
  const seriS: Record<NamaSkenarioMakro, TahunMakro[]> = {
    pesimis: jalankan(buatRantai("pesimis"), "pesimis", tahunAwal, tahunAkhir),
    dasar: jalankan(buatRantai("dasar"), "dasar", tahunAwal, tahunAkhir),
    optimis: jalankan(buatRantai("optimis"), "optimis", tahunAwal, tahunAkhir),
  };
  const tahunAcuan = Math.min(penuh, tahunAkhir);
  const skenario = { pesimis: ringkasSkenario("pesimis", seriS.pesimis, tahunAcuan), dasar: ringkasSkenario("dasar", seriS.dasar, tahunAcuan), optimis: ringkasSkenario("optimis", seriS.optimis, tahunAcuan) };
  const seri = seriS.dasar, acuan = seri.find(x => x.tahun === tahunAcuan)!, sk = skenario.dasar;
  const bangun = seri.filter(x => x.fase === "pembangunan");
  const puncak = bangun.reduce((m, x) => (x.pdrbDengan - x.pdrbTanpa > m.pdrbDengan - m.pdrbTanpa ? x : m), bangun[0] ?? acuan);
  const dVA = (x: TahunMakro) => x.pdrbDengan - x.pdrbTanpa;

  // ----- tabel tahun acuan -----
  const stVA = gabungStatus(sumberVA?.status ?? "belum_tersedia", EKO.PENGGANDA_OUTPUT_RITEL.status, MK.KECENDERUNGAN_KONSUMSI.status);
  const stKerja = gabungStatus(sumberKJ?.status ?? "asumsi", MK.BAGIAN_PEKERJA_KENDAL_KONSTRUKSI.status);
  const stPad = gabungStatus(sumberPD?.status ?? "diestimasi", EKO.RASIO_PAJAK_DAERAH_PDRB.status);
  const fKerja = orangTepat;
  const tabel: BarisHasilMakro[] = [
    baris("pdrb", "PDRB Kendal", "Rp miliar", acuan.pdrbTanpa, acuan.pdrbDengan, stVA, rpTepat, rp),
    baris("pekerja", "Penduduk bekerja di Kendal", "orang", acuan.pekerjaTanpa, acuan.pekerjaDengan, stKerja, fKerja, fKerja),
    baris("tpt", "Tingkat pengangguran terbuka", "%", acuan.tptTanpa, acuan.tptDengan, gabungStatus("diestimasi", MK.BAGIAN_PEKERJA_DARI_PENGANGGUR.status), x => `${pen(x, 3)}%`, x => `${pen(x, 2)} poin`),
    baris("pad", "Pendapatan Asli Daerah (PAD)", "Rp miliar", acuan.padTanpa, acuan.padDengan, stPad, rpTepat, rp),
    baris("inflasi", "Inflasi lokal", "%", null, null, "belum_tersedia", () => "", () => ""),
  ];

  // ----- pembeda sebelum-sesudah vs dengan-tanpa (angka proyek ini) -----
  const dasarPdrb = EKO.PDRB_KENDAL.nilai;
  const pembeda = {
    dasar: dasarPdrb, tanpa: acuan.pdrbTanpa, dengan: acuan.pdrbDengan, sebelumSesudah: acuan.pdrbDengan - dasarPdrb, denganTanpa: dVA(acuan),
    teksDasar: rpTepat(dasarPdrb), teksTanpa: rpTepat(acuan.pdrbTanpa), teksDengan: rpTepat(acuan.pdrbDengan), teksSebelumSesudah: `+${rpTepat(acuan.pdrbDengan - dasarPdrb)}`, teksDenganTanpa: `+${rp(dVA(acuan))}`,
  };

  // ----- per fase -----
  const kerjaPuncak = Math.max(0, ...seri.map(x => x.kerjaSementara)), jmlBangun = bangun.reduce((m, x) => m + dVA(x), 0);
  const perFase: DampakMakro["perFase"] = [
    { fase: "pembangunan", label: `Pembangunan (sementara, ${mulai}–${operasi - 1})`, baris: [
      { label: "Tambahan PDRB selama pembangunan", teks: `${rp(jmlBangun)} dalam ${lama} tahun; puncak ${rp(dVA(puncak))} pada ${puncak.tahun}` },
      { label: "Pekerjaan sementara", teks: kerjaPuncak > 0 ? `sekitar ${orang(kerjaPuncak)} orang bekerja pada tahun puncak (hilang setelah proyek selesai)` : "belum dapat dihitung" },
      { label: "Investasi proyek (PMTB)", teks: `${rp(ini.biayaMiliar)} selama pembangunan (nilai proyek sendiri)` },
    ] },
    { fase: "operasi", label: `Operasi (menetap, mulai ${operasi}; penuh ${penuh})`, baris: [
      { label: "Tambahan PDRB per tahun", teks: `${rp(dVA(acuan))} per tahun pada ${tahunAcuan}${bersyarat ? " (hanya bila syarat terpenuhi)" : ""}` },
      { label: "Pekerjaan menetap", teks: acuan.kerjaTetap > 0 ? `sekitar ${orang(acuan.kerjaTetap)} orang (langsung dan dari belanja rumah tangga)` : "belum ada tambahan yang dapat dihitung" },
      { label: "Tambahan PAD per tahun", teks: `${rp(acuan.padDengan - acuan.padTanpa)} per tahun` },
    ] },
  ];

  // ----- bagian-bagian hitung -----
  const kebocoran = kons ? Math.max(0, ini.biayaMiliar - kons.a.p50) : null;
  const upahMiliar = (MK.UMK_KENDAL_BULAN.nilai * 12 * MK.KELIPATAN_UPAH_TERHADAP_UMK.nilai) / 1e9;
  const tekananMaks = Math.max(0, ...seri.map(x => x.tekananHargaPersen));
  const tingkatTekanan = tekananMaks >= MK.AMBANG_TEKANAN_HARGA.tinggi ? "besar" : tekananMaks >= MK.AMBANG_TEKANAN_HARGA.sedang ? "sedang" : "kecil";
  const tahunPAD = acuan.padDengan - acuan.padTanpa;
  const bebanApbd = (100 * (ini.biayaMiliar / lama)) / (bangun.length ? puncak.padTanpa : EKO.PAD_KENDAL.nilai);
  const sumMasuk = seri.reduce((m, x) => m + x.investasiMasuk, 0);
  const tptP = acuan.tptDengan - acuan.tptTanpa;

  const aspek: AspekMakro[] = [
    { id: "pdrb", judul: "Output atau PDRB kota", kelompok: "inti", status: stVA, tanpaAngka: false,
      ringkas: `Ekonomi Kendal ${tahunAcuan} lebih besar ${rp(dVA(acuan))} dengan proyek ini; selama ${bangun.length} tahun pembangunan tambahannya paling besar ${rp(dVA(puncak))} per tahun.`,
      hitung: [
        { label: "Efek langsung", teks: `tahun pembangunan: belanja pembangunan yang beredar di Kendal ${kons ? rp(kons.a.p50) : "(belum dapat dihitung)"} ÷ ${lama} tahun × bagian nilai tambah ${pen(EKO.RASIO_NILAI_TAMBAH_OUTPUT.nilai, 3)}%; tahun operasi: tambahan nilai tambah dari kartu dampak bagi Kendal ${sumberVA ? rp(sumberVA.p50) : "(belum dapat dihitung)"} per tahun${bersyarat ? " (hanya potensi bersyarat; dasar dihitung nol)" : ""}` },
        { label: "Efek tak langsung (rantai pasok)", teks: `belanja lokal × (pengganda ${pen(EKO.PENGGANDA_OUTPUT_RITEL.nilai, 3)} − 1) × bagian nilai tambah; pengganda ini proksi sektor perdagangan tabel I-O Jawa Tengah 2016 (rentang ${pen(EKO.PENGGANDA_OUTPUT_RITEL.rendah, 3)}–${pen(EKO.PENGGANDA_OUTPUT_RITEL.tinggi, 3)}), pengganda konstruksi Kendal belum ada. Pada tahun operasi efek berantai hanya sebesar yang sudah termuat di baris sumber (tidak dihitung dua kali)` },
        { label: "Efek induced", teks: `${rp(acuan.induced)} pada ${tahunAcuan} (belanja rumah tangga dari tambahan pendapatan pekerja; lihat aspek konsumsi)` },
        { label: "Dengan − Tanpa", teks: `${rp(acuan.pdrbDengan)} − ${rp(acuan.pdrbTanpa)} = ${rp(dVA(acuan))} (${tabel[0].teksPersen} dari PDRB tanpa proyek); kumulatif ${bersyarat ? "dasar" : ""} ${rp(sk.pdrbKumulatif)} sampai ${tahunAkhir}` },
      ] },
    { id: "kerja", judul: "Tenaga kerja", kelompok: "inti", status: stKerja, tanpaAngka: false,
      ringkas: `Pembangunan membuka sampai ${orang(kerjaPuncak)} pekerjaan sementara; saat beroperasi ada sekitar ${orang(acuan.kerjaTetap)} pekerjaan menetap dan pengangguran ${tptP < -0.0005 ? `turun ${pen(Math.abs(tptP), 2)} poin` : "nyaris tidak berubah"}.`,
      hitung: [
        { label: "Fase pembangunan (sementara)", teks: `${konsK ? `${orang(konsK.a.p50)} orang-tahun kerja ÷ ${lama} tahun` : "belum dapat dihitung"}; hanya ${pen(100 * MK.BAGIAN_PEKERJA_KENDAL_KONSTRUKSI.nilai, 2)}% (asumsi) warga Kendal` },
        { label: "Fase operasi (menetap)", teks: `${sumberKJ ? orang(sumberKJ.p50) : "belum dapat dihitung"} pekerja langsung menurut kartu dampak bagi Kendal, ditambah pekerjaan dari belanja rumah tangga (nilai tambah induced ÷ nilai tambah per pekerja Rp${pen(EKO.PDRB_PER_PEKERJA.nilai, 4)} juta)` },
        { label: "Upah dan pendapatan", teks: `pekerja Kendal × upah rata-rata ${rp(upahMiliar)} per orang per tahun (UMK Kendal 2026 Rp${dkOrang(MK.UMK_KENDAL_BULAN.nilai)} × ${pen(MK.KELIPATAN_UPAH_TERHADAP_UMK.nilai, 2)}, kelipatan = asumsi); pendapatan pekerja tambahan pada ${tahunAcuan}: ${rp(acuan.pendapatanPekerja)}` },
        { label: "Tingkat pengangguran", teks: `${pen(acuan.tptTanpa, 3)}% tanpa proyek → ${pen(acuan.tptDengan, 3)}% dengan proyek; hanya ${pen(100 * MK.BAGIAN_PEKERJA_DARI_PENGANGGUR.nilai, 2)}% pekerjaan yang diisi warga diambil dari penganggur (asumsi)` },
      ] },
    { id: "pmtb", judul: "Investasi (PMTB)", kelompok: "inti", status: gabungStatus("asumsi", invA?.a.status ?? "asumsi"), tanpaAngka: false,
      ringkas: `Investasi proyek ${rp(ini.biayaMiliar)} selama pembangunan${sumMasuk > 0 ? `, ditambah investasi swasta yang ikut masuk sekitar ${rp(sumMasuk)}` : "; investasi swasta yang ikut tertarik masuk belum dapat dihitung untuk jenis proyek ini"}.`,
      hitung: [
        { label: "Investasi proyek", teks: `biaya proyek ${rp(ini.biayaMiliar)} dibagi rata ${lama} tahun = ${rp(ini.biayaMiliar / lama)} per tahun (sebagian dari luar Kendal; lihat kebocoran)` },
        { label: "Investasi swasta ikut masuk (crowding-in)", teks: invA ? `investasi tertanam di lahan yang terisi ${rp(invA.a.p50)} dari kartu dampak bagi Kendal, disebar selama masa naik` : "tidak dihitung: tidak ada dasar data (perlu data dari Dinas Penanaman Modal dan PTSP Kendal)" },
      ] },
    { id: "konsumsi", judul: "Konsumsi dan pendapatan rumah tangga", kelompok: "inti", status: gabungStatus("asumsi", MK.KECENDERUNGAN_KONSUMSI.status), tanpaAngka: false,
      ringkas: `Pendapatan pekerja tambahan ${rp(acuan.pendapatanPekerja)} pada ${tahunAcuan}; ${rp(acuan.konsumsiTambahan)} dibelanjakan di Kendal.`,
      hitung: [
        { label: "Pendapatan", teks: `pekerja langsung di Kendal × upah rata-rata = ${rp(acuan.pendapatanPekerja)}` },
        { label: "Dibelanjakan di Kendal", teks: `pendapatan × kecenderungan konsumsi ${pen(100 * MK.KECENDERUNGAN_KONSUMSI.nilai, 2)}% × bagian yang dibelanjakan di Kendal ${pen(100 * MK.BAGIAN_BELANJA_DI_KENDAL.nilai, 2)}% = ${rp(acuan.konsumsiTambahan)} (keduanya asumsi)` },
        { label: "Menjadi efek induced", teks: `${rp(acuan.konsumsiTambahan)} × bagian nilai tambah ritel ${pen(EKO.RASIO_NILAI_TAMBAH_OUTPUT_RITEL.nilai, 3)}% = ${rp(acuan.induced)} tambahan PDRB` },
      ] },
    { id: "harga", judul: "Harga dan inflasi lokal", kelompok: "inti", status: "asumsi", tanpaAngka: false,
      ringkas: `Tekanan pada harga ${tingkatTekanan}: belanja lokal proyek paling besar setara ${pen(tekananMaks, 2)}% dari PDRB Kendal setahun; angka inflasi sendiri belum dapat dihitung.`,
      hitung: [
        { label: "Ukuran tekanan", teks: `belanja lokal tambahan tahun terbesar ÷ PDRB tanpa proyek = ${pen(tekananMaks, 2)}%; ambang kecil < ${MK.AMBANG_TEKANAN_HARGA.sedang}%, sedang sampai ${MK.AMBANG_TEKANAN_HARGA.tinggi}%, besar di atasnya (ambang = asumsi penyusun)` },
        { label: "Inflasi lokal", teks: "tidak dihitung: perlu data inflasi Kendal atau Kota Semarang, pasokan material dan tanah, serta harga sewa; tidak ada data di paket data Kendal saat ini" },
      ] },
    { id: "fiskal", judul: "Fiskal daerah", kelompok: "inti", status: stPad, tanpaAngka: false,
      ringkas: `PAD bertambah ${rp(tahunPAD)} per tahun pada ${tahunAcuan}; bila seluruh biaya proyek dari APBD, tiap tahun pembangunan memakai setara ${pen(bebanApbd, 2)}% PAD tahun itu (risiko menyisihkan anggaran lain).`,
      hitung: [
        { label: "Tambahan PAD", teks: `${sumberPD ? `${rp(sumberPD.p50)} per tahun dari kartu dampak bagi Kendal` : "tambahan nilai tambah × (rasio pajak " + pen(EKO.RASIO_PAJAK_DAERAH_PDRB.nilai, 3) + "% + rasio retribusi " + pen(EKO.RASIO_RETRIBUSI_PDRB.nilai, 3) + "%)"}; efek induced menambah pajak dengan rasio yang sama; bukan pajak pusat` },
        { label: "Beban APBD (bila dibiayai daerah)", teks: `biaya per tahun ${rp(ini.biayaMiliar / lama)} ÷ PAD tahun itu; sumber pembiayaan proyek belum dipilih pada simulasi ini, jadi ini batas atas, bukan angka pasti` },
        { label: "Dengan − Tanpa", teks: `PAD ${rp(acuan.padDengan)} dengan proyek − ${rp(acuan.padTanpa)} tanpa proyek = ${rp(tahunPAD)} pada ${tahunAcuan}` },
      ] },
    { id: "kebocoran", judul: "Perdagangan dan kebocoran (leakage)", kelompok: "inti", status: gabungStatus("asumsi", kons?.a.status ?? "asumsi"), tanpaAngka: false,
      ringkas: kebocoran !== null ? `Dari biaya ${rp(ini.biayaMiliar)}, hanya ${rp(kons!.a.p50)} beredar di Kendal; sekitar ${rp(kebocoran)} (${pen((100 * kebocoran) / ini.biayaMiliar, 2)}%) mengalir ke luar daerah dan tidak menambah ekonomi Kendal.` : "Bagian belanja yang mengalir ke luar Kendal belum dapat dihitung untuk proyek ini.",
      hitung: [
        { label: "Beredar di Kendal", teks: kons ? `${rp(kons.a.p50)} (rentang ${rp(kons.a.p10)}–${rp(kons.a.p90)}) menurut kartu dampak bagi Kendal` : "belum dapat dihitung" },
        { label: "Mengalir ke luar", teks: kebocoran !== null ? `${rp(ini.biayaMiliar)} − ${rp(kons!.a.p50)} = ${rp(kebocoran)}: material, peralatan, kontraktor, dan pekerja dari luar kota` : "belum dapat dihitung" },
        { label: "Kebocoran lain", teks: `belanja rumah tangga: ${pen(100 * (1 - MK.BAGIAN_BELANJA_DI_KENDAL.nilai), 2)}% dibelanjakan di luar Kendal; keuntungan pemilik proyek yang bukan warga Kendal tidak dihitung (perlu data kepemilikan)` },
        { label: "Pindahan (displacement)", teks: "baris sumber dari kartu dampak bagi Kendal sudah memakai bagian yang benar-benar tambahan (bukan pindahan dari tempat lain di Kendal) bila modul jenis proyek ini mencatatnya; lihat catatan di kartu itu" },
      ] },
    { id: "distribusi", judul: "Distribusi dan kesejahteraan", kelompok: "pelengkap", status: "belum_tersedia", tanpaAngka: true,
      ringkas: "Siapa diuntungkan dan dirugikan (kemiskinan, ketimpangan, IPM) belum dapat diangkakan; hanya pengangguran yang dihitung di atas.",
      hitung: [
        { label: "Kondisi sekarang", teks: "kemiskinan Kendal 8,07% (Maret 2026), rasio Gini 0,335 (2025), IPM 75,6 (2026), kurasi BPS pada paket data Kendal" },
        { label: "Mengapa tidak dihitung", teks: "perlu tabel SAM atau data rumah tangga menurut kelompok pendapatan dan desa asal pekerja; belum ada. Proyek di lokasi tertentu dapat menguntungkan desa sekitar lebih besar dari desa lain: lihat peta perubahan desa pada kartu" },
      ] },
    { id: "spillover", judul: "Struktur ekonomi dan limpahan ke wilayah sekitar", kelompok: "pelengkap", status: "belum_tersedia", tanpaAngka: true,
      ringkas: "Pergeseran sektor dan dampak ke Kota Semarang, Batang, atau Kabupaten Semarang belum dapat dihitung.",
      hitung: [{ label: "Mengapa tidak dihitung", teks: "model ini tingkat Kendal saja; limpahan ke wilayah sekitar memerlukan tabel input-output antardaerah (tidak ada) dan data komuter pekerja" }] },
    { id: "jangka_panjang", judul: "Efek jangka panjang", kelompok: "pelengkap", status: "belum_tersedia", tanpaAngka: true,
      ringkas: "Produktivitas, aksesibilitas, nilai lahan, dan daya saing setelah beroperasi belum dihitung; dampaknya baru dilihat sebagai tambahan nilai tambah tahunan.",
      hitung: [{ label: "Mengapa tidak dihitung", teks: "perlu model dinamik atau data harga tanah sebelum dan sesudah proyek sejenis; belum ada. Hitungan di sini berhenti 5 tahun setelah operasi penuh dan tidak mengklaim efek jangka panjang" }] },
  ];

  // ----- poin eksekutif -----
  const eksekutif: DampakMakro["eksekutif"] = [
    { id: "pdrb-kumulatif", status: stVA, ringkas: `Ekonomi Kendal bertambah ${rp(sk.pdrbKumulatif)} (PDRB kumulatif) sampai ${tahunAkhir}; kisaran ${rp(skenario.pesimis.pdrbKumulatif)} sampai ${rp(skenario.optimis.pdrbKumulatif)}.`,
      hitung: [{ label: "Dengan − Tanpa", teks: `jumlah selisih PDRB dengan dan tanpa proyek tiap tahun ${tahunAwal}–${tahunAkhir}` }, { label: "Kisaran", teks: `pesimis ${rp(skenario.pesimis.pdrbKumulatif)}, dasar ${rp(sk.pdrbKumulatif)}, optimis ${rp(skenario.optimis.pdrbKumulatif)}` }] },
    { id: "kerja-sementara", status: stKerja, ringkas: `Pembangunan membuka sampai ${orang(sk.kerjaSementaraPuncak)} pekerjaan sementara (kisaran ${orang(skenario.pesimis.kerjaSementaraPuncak)}–${orang(skenario.optimis.kerjaSementaraPuncak)}).`,
      hitung: [{ label: "Cara menghitung", teks: "orang-tahun kerja pembangunan ÷ lama pembangunan, ditambah pekerjaan dari belanja rumah tangga; hilang setelah proyek selesai" }] },
    { id: "kerja-tetap", status: stKerja, ringkas: `Saat beroperasi penuh (${tahunAcuan}) ada sekitar ${orang(sk.kerjaTetapAcuan)} pekerjaan menetap (kisaran ${orang(skenario.pesimis.kerjaTetapAcuan)}–${orang(skenario.optimis.kerjaTetapAcuan)}).`,
      hitung: [{ label: "Cara menghitung", teks: "pekerja langsung menurut kartu dampak bagi Kendal + pekerjaan dari belanja rumah tangga (efek induced)" }] },
    { id: "pad", status: stPad, ringkas: `PAD Kendal naik sekitar ${rp(sk.padTahunAcuan)} per tahun pada ${tahunAcuan} (kisaran ${rp(skenario.pesimis.padTahunAcuan)}–${rp(skenario.optimis.padTahunAcuan)}).`,
      hitung: [{ label: "Cara menghitung", teks: "tambahan pajak dan retribusi daerah menurut kartu dampak bagi Kendal, ditambah pajak dari efek induced" }] },
    { id: "kebocoran", status: gabungStatus("asumsi", kons?.a.status ?? "asumsi"), ringkas: kebocoran !== null ? `Sekitar ${pen((100 * kebocoran) / ini.biayaMiliar, 2)}% biaya proyek mengalir ke luar Kendal, jadi pengganda nilai tambah yang terwujud hanya ${pen(sk.pengganda, 3)} kali.` : "Besar kebocoran ke luar Kendal belum dapat dihitung.",
      hitung: [{ label: "Pengganda terwujud", teks: `(efek langsung + tak langsung + induced) ÷ efek langsung selama pembangunan = ${pen(sk.pengganda, 3)} kali` }] },
  ];

  const asumsiGarisDasar: AsumsiMakro[] = [
    { label: "PDRB Kendal 2025 (titik awal)", teks: `${rp(EKO.PDRB_KENDAL.nilai)} harga berlaku; angka sangat sementara`, status: EKO.PDRB_KENDAL.status, sumber: "BPS Kab. Kendal, PDRB menurut Pengeluaran 2021–2025" },
    { label: "Pertumbuhan tanpa proyek", teks: `${pen(MK.PERTUMBUHAN_RIIL.nilai, 3)}% per tahun (kisaran ${MK.PERTUMBUHAN_RIIL.rendah}–${MK.PERTUMBUHAN_RIIL.tinggi}%); 2025 = 7,99% sangat sementara`, status: MK.PERTUMBUHAN_RIIL.status, sumber: "Kurasi BPS Kendal (2024 dan 2025)" },
    { label: "Penduduk bekerja", teks: `${orang(MK.PEKERJA_KENDAL.nilai)} orang (Agustus 2025), tumbuh ${MK.LAJU_PENDUDUK.nilai}% per tahun`, status: MK.PEKERJA_KENDAL.status, sumber: "BPS Kab. Kendal, Kendal Dalam Angka 2026" },
    { label: "Pengangguran", teks: `${MK.TPT_KENDAL.nilai}% angkatan kerja (2025), dianggap tetap tanpa proyek`, status: MK.TPT_KENDAL.status, sumber: "Kurasi BPS Kendal" },
    { label: "PAD", teks: `${rp(EKO.PAD_KENDAL.nilai)} (2025), tumbuh sebanding PDRB`, status: EKO.PAD_KENDAL.status, sumber: "BPS Kab. Kendal, Kendal Dalam Angka 2026, Tabel 2.4.1" },
    { label: "Proyek lain yang sudah pasti", teks: "tidak ada yang dipisahkan; garis dasar memakai pertumbuhan 2024 yang sudah memuat KEK dan proyek berjalan. Proyek yang dipasang lain pada simulasi ini tidak dikeluarkan dari garis dasar", status: "asumsi", sumber: "Penyusun" },
    { label: "Harga", teks: "semua angka harga 2025 (tanpa inflasi umum), jadi dengan dan tanpa proyek dibandingkan pada tahun dasar yang sama", status: "asumsi", sumber: "Penyusun" },
  ];
  const asumsiProyek: AsumsiMakro[] = [
    { label: "Jadwal", teks: `mulai ${mulai}, ${lama} tahun pembangunan, beroperasi ${operasi}, penuh ${penuh}`, status: "asumsi", sumber: "Pengaturan proyek dan templat" },
    { label: "Biaya dan belanja lokal", teks: `biaya ${rp(ini.biayaMiliar)}; beredar di Kendal ${kons ? rp(kons.a.p50) : "belum dapat dihitung"}`, status: kons?.a.status ?? "belum_tersedia", sumber: "Kartu dampak bagi Kendal (koefisien templat × bagian penyedia di Kendal)" },
    { label: "Pengganda", teks: `${pen(EKO.PENGGANDA_OUTPUT_RITEL.nilai, 3)} kali (kisaran ${pen(EKO.PENGGANDA_OUTPUT_RITEL.rendah, 3)}–${pen(EKO.PENGGANDA_OUTPUT_RITEL.tinggi, 3)}), proksi tabel I-O Jawa Tengah 2016, bukan Kendal`, status: EKO.PENGGANDA_OUTPUT_RITEL.status, sumber: "BPS Jawa Tengah, Tabel I-O 2016" },
    { label: "Aktivitas saat operasi", teks: `${sumberVA ? `tambahan nilai tambah ${rp(sumberVA.p50)} per tahun` : "belum dapat dihitung"}${bersyarat ? " (potensi bersyarat)" : ""}; naik bertahap selama masa naik ${ramp} tahun`, status: sumberVA?.status ?? "belum_tersedia", sumber: "Kartu dampak bagi Kendal" },
    { label: "Rumah tangga", teks: `upah ${pen(MK.KELIPATAN_UPAH_TERHADAP_UMK.nilai, 2)}× UMK, konsumsi ${pen(100 * MK.KECENDERUNGAN_KONSUMSI.nilai, 2)}%, dibelanjakan di Kendal ${pen(100 * MK.BAGIAN_BELANJA_DI_KENDAL.nilai, 2)}%, pekerja warga Kendal ${pen(100 * MK.BAGIAN_PEKERJA_KENDAL_KONSTRUKSI.nilai, 2)}%`, status: "asumsi", sumber: "Penyusun (perlu Susenas dan data kontraktor)" },
  ];

  const operasiNol = !(dVA(acuan) > 1e-9), bangunNol = !(jmlBangun > 1e-9);
  const bocorTeks = kebocoran !== null ? ` (sekitar ${pen((100 * kebocoran) / ini.biayaMiliar, 2)}% biaya)` : "";
  const kesimpulan = bangunNol && operasiNol
    ? "Proyek ini belum menambah ekonomi Kendal menurut simulasi, jadi tidak ada selisih dengan dan tanpa proyek yang dapat dilaporkan; lihat alasan pada kartu dampak bagi Kendal."
    : operasiNol
      ? `Menurut simulasi, proyek ini belum menambah kegiatan ekonomi saat beroperasi, jadi dampaknya hanya selama pembangunan: ${rp(jmlBangun)} PDRB dan sampai ${orang(sk.kerjaSementaraPuncak)} pekerjaan sementara${bocorTeks ? `, dan sebagian${bocorTeks} mengalir ke luar Kendal` : ""}. Tidak ada dampak menetap.`
      : bersyarat
        ? `Menurut simulasi, dampak dasar hanya dari masa pembangunan (${rp(jmlBangun)} PDRB, sampai ${orang(sk.kerjaSementaraPuncak)} pekerjaan sementara); dampak operasi baru muncul bila syarat pada kartu dampak terpenuhi (skenario optimis).`
        : `Dibanding Kendal tanpa proyek, proyek ini menambah PDRB ${rp(dVA(acuan))} per tahun saat beroperasi penuh (${tabel[0].teksPersen}), sekitar ${orang(acuan.kerjaTetap)} pekerjaan menetap, dan PAD ${rp(tahunPAD)} per tahun. Selama pembangunan manfaatnya sementara${bocorTeks ? ` dan sebagian${bocorTeks} mengalir ke luar Kendal` : ""}. Karena sumbernya asumsi, pakai kisaran ${rp(skenario.pesimis.pdrbTahunAcuan)}–${rp(skenario.optimis.pdrbTahunAcuan)} per tahun, bukan satu angka.`;

  const catatan = [
    "Dengan dan tanpa: hanya selisih yang diklaim sebagai dampak; pertumbuhan alami Kendal tidak dihitung sebagai jasa proyek.",
    "Tidak ada hitung ganda: efek langsung operasi diambil sekali dari kartu dampak bagi Kendal; efek induced ditambahkan terpisah.",
    "Pengganda memakai tabel I-O Jawa Tengah 2016 (proksi); pengganda tingkat kabupaten hampir pasti lebih kecil karena kebocoran keluar Kendal lebih besar.",
    "Kebijakan moneter, suku bunga, dan nilai tukar tidak dimodelkan (ditentukan nasional); hanya masuk sebagai asumsi tetap.",
    "Inflasi lokal, distribusi (Gini, kemiskinan), limpahan wilayah, dan efek jangka panjang belum dapat dihitung dan ditulis apa adanya.",
  ];
  const sumber = [...new Set([EKO.PDRB_KENDAL.sumber, EKO.PAD_KENDAL.sumber, EKO.PENGGANDA_OUTPUT_RITEL.sumber, MK.TPT_KENDAL.sumber, MK.UMK_KENDAL_BULAN.sumber, MK.PERTUMBUHAN_RIIL.sumber])].map(s => s.replace(/,?\s*berkas\s+\S+/g, "").replace(/\s*https?:\/\/\S+/g, "").trim());
  return { judul: "Dampak ekonomi makro: dengan dan tanpa proyek", tahunMulai: mulai, tahunOperasi: operasi, tahunPenuh: penuh, tahunAcuan, satuan: "Rp miliar, harga 2025", seri, skenario, tabel, perFase, eksekutif, aspek, asumsiGarisDasar, asumsiProyek, pembeda, kesimpulan, catatan, sumber, operasiBersyarat: bersyarat };
}
