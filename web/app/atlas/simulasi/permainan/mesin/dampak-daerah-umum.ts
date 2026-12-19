// Dampak bagi daerah untuk templat UMUM selain pelabuhan, pasar, dan mal (agen G): kawasan_industri, bandara, rumah_sakit (v1), lalu terminal_bus, jalan_jembatan, air_bersih.
// Murni, deterministik (benih tetap, n = 400), ringan. Kontrak tipe: saran-dampak-tipe.ts. Gaya, struktur baris, dan penanganan "belum_tersedia" mengikuti dampak-daerah-komersial.ts.
// Besaran makro dan fiskal (PDRB per pekerja, rasio pajak dan retribusi, pengganda, jumlah perusahaan KEK) dibaca dari parameter-ekonomi-daerah.ts dan TIDAK ditulis ulang di sini;
// koefisien rantai (belanja lokal dan pekerja konstruksi, pekerja per hektar, investasi per hektar, pekerja per biaya operasi) dibaca dari `dampakTurunan` templat yang sama dengan kartu
// agar angka di sini tidak bertentangan dengan angka "dampak turunan" pada kartu. Besaran lokal modul ini berstatus "asumsi" dengan rentang lebar dan alasan tertulis.
//
// RANTAI (semua per tahun setelah beroperasi penuh, harga berlaku, kecuali baris konstruksi yang sekali selama pembangunan):
//   tambahan layanan Δ = layanan tertangani dengan proyek − tanpa proyek (mesin simulasi proyek umum, sama dengan kartu; memperhitungkan titik sempit dan kepekaan biaya);
//   → ekonomi (belanja pembangunan di Kendal; lalu tambahan pekerja, belanja pengunjung, atau belanja operasi; nilai tambah = pekerja × nilai tambah per pekerja, atau belanja × pengganda × bagian nilai tambah)
//   → fiskal (nilai tambah × rasio pajak/retribusi daerah rata-rata; BUKAN pajak pusat) → sosial (pekerja, warga terlayani, penghematan biaya warga).
// Bila mesin menyatakan tak ada tambahan layanan, dampak operasi tidak dihitung dan alasannya dijelaskan jujur (titik sempit, kapasitas tak terpakai, atau biaya di atas alternatif).
import type { Scenario, Status } from "./jenis.ts";
import type { Konteks } from "./simulasi.ts";
import type { Ambil } from "./proyek-umum.ts";
import type { ProyekUmum, SkenarioPermintaan, TemplatProyek } from "./dampak-tipe.ts";
import type { AngkaPerkiraan, BarisDampakDaerah, DampakDaerah, KelompokDampak } from "./saran-dampak-tipe.ts";
import { keProyekUmum } from "./konversi.ts";
import { masukanProyek } from "./hasil-sistem.ts";
import { hash01, segitiga } from "./ketidakpastian.ts";
import { hitungEkonomi } from "./dampak-turunan.ts";
import { kelompokkanSistem, operasiMulai, panjangKoridorKm, pendudukDalamArea, simulasiSistem, statusTerlemah } from "./proyek-umum.ts";
import { templatDariUmum } from "./templat-proyek.ts";
import { ASSUMPTIONS } from "./parameter.ts";
import { dkGrup, dkOrang } from "./rumus.ts";
import * as EKO from "./parameter-ekonomi-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";

export const SAMPEL_DAMPAK_UMUM = 400;
export const BENIH_DAMPAK_UMUM = 20261213;
/** templat yang sudah punya model dampak di berkas ini; templat lain mengembalikan null (kartu menampilkan "belum tersedia") */
export const TEMPLAT_DAMPAK_UMUM: readonly string[] = ["kawasan_industri", "bandara", "rumah_sakit", "terminal_bus", "jalan_jembatan", "air_bersih"];
/** jangkauan penduduk digeser: waktu tempuh × 0,75 (rendah) dan × 1,3 (tinggi); kernel jarak adalah asumsi */
const FAKTOR_JANGKAUAN = { rendah: 0.75, tinggi: 1.3 } as const;
/** luas fase 1 KEK Kendal (ha): templat kawasan_industri (FS pelabuhan: data/DATA-MASTER.csv) menulis "fase 1 860 ha"; dipakai hanya untuk luas per perusahaan */
const LUAS_KEK_FASE1_HA = 860;
/** setengah dari penumpang yang dihitung bandara adalah kedatangan (tiap penumpang pulang-pergi dihitung dua kali) */
const BAGIAN_KEDATANGAN = 0.5;

// ───────────────────────── besaran lokal modul (asumsi berlabel) ─────────────────────────
interface Asumsi { rendah: number; dasar: number; tinggi: number; alasan: string }
const A = (rendah: number, dasar: number, tinggi: number, alasan: string): Asumsi => ({ rendah, dasar, tinggi, alasan });
const pc = (a: Asumsi) => `${dkGrup(100 * a.dasar, 0)}% (rentang ${dkGrup(100 * a.rendah, 0)}–${dkGrup(100 * a.tinggi, 0)}%)`;
/** nilai biasa (BUKAN persen) dari sebuah asumsi, pemisah ribuan titik dan desimal koma: "100 (rentang 60–150)" */
const rentangAsumsi = (a: Asumsi, d = 0) => `${dkGrup(a.dasar, d)} (rentang ${dkGrup(a.rendah, d)}–${dkGrup(a.tinggi, d)})`;

/** bagian belanja pembangunan (di Jawa Tengah menurut templat) yang jatuh ke penyedia dan pemasok di Kendal sendiri */
const BAGIAN_KENDAL_KONSTRUKSI = A(0.15, 0.30, 0.50, "Koefisien belanja lokal templat berlaku untuk Jawa Tengah, bukan Kendal; tanpa daftar pemasok, bagian yang jatuh ke penyedia di Kendal sendiri dianggap sekitar sepertiganya. Perlu data dari Dinas Pekerjaan Umum dan Penataan Ruang Kendal (daftar penyedia dan pemasok).");
const PAJAK_SATUAN_DATA = "Badan Pendapatan Daerah Kendal";

const P = {
  kawasan: {
    bagianBaru: A(0.5, 0.8, 1.0, "Bagian kavling yang terisi benar-benar menambah investasi di Kendal; sisanya hanya pindahan pabrik yang tadinya akan masuk kawasan industri lain di Kendal. Belum ada data peminat per kawasan; perlu data dari Dinas Penanaman Modal dan PTSP Kendal."),
  },
  bandara: {
    paxPerPesawat: A(60, 100, 150, "Penumpang per penerbangan: pesawat baling-baling 72 kursi sampai pesawat jet 180 kursi dengan keterisian 70–80%; belum ada data rute bandara ini."),
    bagianLuar: A(0.3, 0.5, 0.7, "Bagian penumpang datang yang pengunjung dari luar Kendal (bukan warga Kendal yang pulang); belum ada survei penumpang. Perlu data dari Dinas Perhubungan dan pengelola bandara."),
    bagianTambahan: A(0.2, 0.4, 0.7, "Bagian pengunjung yang benar-benar tambahan bagi Kendal (tanpa bandara ini mereka tidak datang); sisanya tetap datang lewat bandara lain atau jalan darat dan berbelanja di Kendal juga. Asumsi."),
    belanjaPerKunjungan: A(0.3, 0.8, 2.0, "Belanja satu pengunjung selama di Kendal per kunjungan (penginapan, makan, oleh-oleh, angkutan setempat), Rp juta; belum ada survei wisatawan. Perlu data dari Dinas Pariwisata Kendal dan BPS (survei wisatawan nusantara)."),
  },
  terminal: {
    paxPerBus: A(12, 18, 30, "Penumpang per bus yang naik atau turun (kursi 30 × keterisian 40–100%); acuan templat: 30 penumpang × 60% terisi."),
    belanjaPerPenumpang: A(0.005, 0.015, 0.04, "Belanja satu penumpang di warung, kios, dan jasa sekitar terminal per kali naik atau turun, Rp juta (Rp5–40 ribu); belum ada survei. Perlu data dari Dinas Perhubungan dan Dinas Koperasi, UKM, dan Perdagangan Kendal."),
    bagianBaru: A(0.2, 0.5, 0.8, "Bagian belanja itu yang benar-benar tambahan bagi Kendal; sisanya hanya berpindah dari warung dan jasa lain di Kendal."),
    retribusi: A(0.3, 1.0, 2.5, "Retribusi dan sewa yang masuk kas daerah per penumpang, Rp ribu (retribusi masuk atau peron, parkir bus, sewa kios) bila terminal dikelola daerah; tarif Kendal belum ada. Perlu data dari Dinas Perhubungan Kendal."),
  },
  jalan: {
    bagianUsaha: A(0.2, 0.4, 0.6, "Bagian penghematan biaya perjalanan yang dinikmati usaha (angkutan barang, kendaraan niaga) sehingga menaikkan nilai tambah; sisanya waktu dan biaya pribadi warga yang tidak masuk PDRB. Belum ada hitungan lalu lintas menurut jenis kendaraan; perlu data dari Dinas Perhubungan dan Dinas PUPR Kendal."),
  },
  air: {
    kesehatan: A(20, 80, 200, "Biaya kesehatan rumah tangga yang dicegah per sambungan baru per tahun, Rp ribu (diare dan penyakit terkait air, obat, hari kerja hilang); belum ada data kasus. Perlu data dari Dinas Kesehatan dan puskesmas Kendal."),
  },
  rs: {
    tarif: A(200, 400, 800, "Pendapatan layanan rumah sakit per kunjungan setara, Rp ribu (rawat jalan murah, rawat inap jauh lebih mahal; satu rawat inap dianggap ±10 kunjungan setara); belum ada data tarif dan klaim BPJS. Perlu data dari RSUD dan BPJS Kesehatan cabang Kendal."),
  },
} as const;

// ───────────────────────── pembantu angka dan teks ─────────────────────────
/** bulatkan ke `d` angka bermakna (bawaan 2: 144 → 140; 3,44 → 3,4) */
const bulat = (x: number, d = 2): number => { if (!(x > 0)) return 0; const e = Math.pow(10, Math.floor(Math.log10(x)) - (d - 1)); return Math.round(x / e) * e; };
const desimalUntuk = (x: number, d: number): number => Math.max(0, d - (Math.floor(Math.log10(x)) + 1));
const sig = (x: number, d = 2): string => { const v = bulat(x, d); return v > 0 ? dkGrup(v, desimalUntuk(v, d)) : "0"; };
function rpParts(miliar: number, d = 2): { angka: string; unit: "triliun" | "miliar" | "juta" | "" } {
  const x = bulat(Math.abs(miliar), d);
  if (x === 0) return { angka: "0", unit: "" };
  if (x >= 1000) return { angka: sig(x / 1000, d), unit: "triliun" };
  if (x >= 1) return { angka: sig(x, d), unit: "miliar" };
  return { angka: dkOrang(bulat(x * 1000, d)), unit: "juta" };
}
/** rupiah awam dari nilai dalam miliar: "Rp140 miliar", "Rp3,4 miliar", "Rp700 juta", "Rp1,2 triliun" */
export function rpAwamUmum(miliar: number, d = 2): string {
  if (Math.abs(miliar) > 0 && Math.abs(miliar) < 0.0005) return "kurang dari Rp1 juta";
  const r = rpParts(miliar, d); return r.unit ? `Rp${r.angka} ${r.unit}` : "Rp0";
}
function rentangRp(a: number, b: number, d = 2): string {
  const x = rpParts(a, d), y = rpParts(b, d);
  if (x.unit === y.unit && x.unit && a >= 0.0005) return `Rp${x.angka}–${y.angka} ${x.unit}`;
  return `${rpAwamUmum(a, d)} sampai ${rpAwamUmum(b, d)}`;
}
const bulatAwam = (x: number, d = 2) => dkOrang(bulat(x, d));
/** rujukan untuk pembaca awam: tanpa jalur berkas, alamat web, nomor katalog, dan rujukan berkas lokal (rujukan lengkapnya tetap di parameter-ekonomi-daerah.ts) */
const sumberAwam = (x: string): string => x
  .replace(/\s*\((?:https?:\/\/[^)]*)\)/g, "")
  .replace(/\s*https?:\/\/\S+/g, "")
  .replace(/;\s*cocok dengan\s+[A-Z]:[\s\S]*$/, "")
  .replace(/;\s*Katalog\s+[\d.]+/g, "")
  .replace(/,?\s*(?:dibaca dari )?berkas\s+[^\s,;)]+/g, "")
  .replace(/\s*\(id [^)]*\)/g, "")
  .replace(/\s{2,}/g, " ").replace(/\s+([,;)])/g, "$1").trim();
const persenAwam = (x: number, d = 2) => (x > 0 ? sig(x, d) : "0");

type JenisAngka = "rp" | "orang" | "persen" | "unit" | "desimal";
/** angka bermakna dengan koma Indonesia tanpa nol di belakang koma: 0,83; 1,5; 12 */
const sigRapi = (x: number, d = 2): string => { const t = sig(x, d); return t.includes(",") ? t.replace(/,?0+$/, "") : t; };
function persentil(arr: Float64Array, q: number): number {
  const a = Array.from(arr).sort((x, y) => x - y), n = a.length;
  if (n === 0) return 0;
  const pos = q * (n - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
/** Angka berentang (kemungkinan rendah, tengah, tinggi) dan teks awamnya; angka bermakna ditambah bila pembulatan menyatukan batas rentang. `sufiks`: kata sesudah angka rupiah ("per tahun", "selama pembangunan"). */
function angkaDari(arr: Float64Array, jenis: JenisAngka, satuan: string, status: Status, cara: string, akhiranUnit = "", sufiks = " per tahun"): AngkaPerkiraan {
  let p10 = persentil(arr, 0.1); const p50 = persentil(arr, 0.5); let p90 = persentil(arr, 0.9);
  const tunggal = p90 - p10 <= 1e-9 * Math.max(1, Math.abs(p50));
  if (tunggal) { p10 = p50; p90 = p50; }
  let d = 2;
  while (!tunggal && bulat(p10, d) === bulat(p90, d) && d < 9) d++;
  let teks: string;
  if (jenis === "rp") teks = p90 < 0.0005 ? `kurang dari Rp1 juta${sufiks}` : `${p50 < 0.0005 ? "kurang dari Rp1 juta" : `sekitar ${rpAwamUmum(p50, d)}`}${sufiks}${tunggal ? "" : ` (kemungkinan ${rentangRp(p10, p90, d)})`}`;
  else if (jenis === "persen") {
    // persentase yang sangat kecil ditulis "kurang dari 0,001%" (angka bulat dan rentangnya tetap tersimpan pada p10, p50, p90)
    const KECIL = 0.001, tulis = (x: number) => (x < KECIL ? "kurang dari 0,001" : persenAwam(x, d));
    teks = p90 < KECIL ? "kurang dari 0,001%" : `${p50 < KECIL ? "kurang dari 0,001" : `sekitar ${persenAwam(p50, d)}`}%${tunggal ? "" : ` (kemungkinan ${p10 < KECIL ? `${tulis(p10)} sampai ${persenAwam(p90, d)}` : `${persenAwam(p10, d)}–${persenAwam(p90, d)}`}%)`}`;
  }
  else if (jenis === "desimal") teks = `sekitar ${sigRapi(p50, d)}${akhiranUnit}${tunggal ? "" : ` (kemungkinan ${sigRapi(p10, d)}–${sigRapi(p90, d)})`}`;
  else teks = `sekitar ${bulatAwam(p50, d)}${akhiranUnit || (jenis === "orang" ? " orang" : "")}${tunggal ? "" : ` (kemungkinan ${bulatAwam(p10, d)}–${bulatAwam(p90, d)})`}`;
  return { p10, p50, p90, satuan, teks, status, cara };
}

// ───────────────────────── parameter ekonomi daerah (aman terhadap "belum_tersedia") ─────────────────────────
interface PemakaianParam { kunci: string; param: ParamDaerah; nama: string; instansi: string; wajibPositif: boolean }
const DAFTAR_PARAM: PemakaianParam[] = [
  { kunci: "prod", param: EKO.PDRB_PER_PEKERJA, nama: "nilai tambah per pekerja", instansi: "BPS Kabupaten Kendal (PDRB dan Sakernas)", wajibPositif: true },
  { kunci: "pajak", param: EKO.RASIO_PAJAK_DAERAH_PDRB, nama: "rasio pajak daerah terhadap PDRB", instansi: `${PAJAK_SATUAN_DATA} (realisasi pajak) dan BPS (PDRB)`, wajibPositif: false },
  { kunci: "retribusi", param: EKO.RASIO_RETRIBUSI_PDRB, nama: "rasio retribusi daerah terhadap PDRB", instansi: "Badan Pengelolaan Keuangan dan Aset Daerah Kendal (realisasi retribusi) dan BPS (PDRB)", wajibPositif: false },
  { kunci: "pg", param: EKO.PENGGANDA_OUTPUT_RITEL, nama: "pengganda ekonomi lokal sektor jasa dan perdagangan", instansi: "BPS (tabel input-output Jawa Tengah)", wajibPositif: true },
  { kunci: "va", param: EKO.RASIO_NILAI_TAMBAH_OUTPUT_RITEL, nama: "bagian output jasa dan perdagangan yang menjadi nilai tambah", instansi: "BPS (tabel input-output Jawa Tengah)", wajibPositif: true },
  { kunci: "tenant", param: EKO.JUMLAH_PERUSAHAAN_KEK_KENDAL, nama: "jumlah perusahaan di KEK Kendal", instansi: "pengelola KEK Kendal (BUPP) dan Dewan Nasional KEK", wajibPositif: true },
  { kunci: "vaUmum", param: EKO.RASIO_NILAI_TAMBAH_OUTPUT, nama: "bagian output yang menjadi nilai tambah (seluruh sektor)", instansi: "BPS (tabel input-output Jawa Tengah)", wajibPositif: true },
];
const adaParam = (u: PemakaianParam): boolean => u.param.status !== "belum_tersedia" && Number.isFinite(u.param.nilai) && (u.param.nilai > 0 || (!u.wajibPositif && u.param.nilai >= 0));
const sebagaiPecahan = (p: ParamDaerah, v: number) => (/%/.test(p.satuan) ? v / 100 : v);
function rentangParam(u: PemakaianParam): [number, number, number] {
  const p = u.param, f = (v: number) => sebagaiPecahan(p, v);
  const titik = !(Number.isFinite(p.rendah) && Number.isFinite(p.tinggi)) || (p.rendah === 0 && p.tinggi === 0);
  const lo = titik ? p.nilai : Math.min(p.rendah, p.nilai), hi = titik ? p.nilai : Math.max(p.tinggi, p.nilai);
  return [f(lo), f(p.nilai), f(hi)];
}
function sebabParam(perlu: PemakaianParam[], hal: string): string | null {
  const hilang = perlu.filter(u => !adaParam(u));
  if (!hilang.length) return null;
  const nama = [...new Set(hilang.map(u => u.nama))].join(", "), instansi = [...new Set(hilang.map(u => u.instansi))].join("; ");
  return `Belum dapat dihitung: ${hal} memerlukan ${nama}; perlu data dari ${instansi}.`;
}

// ───────────────────────── mesin kapasitas (dengan − tanpa proyek) ─────────────────────────
type T3 = [number, number, number];
interface HasilMesin {
  tahunPenuh: number; idx: number;
  /** penduduk dalam jangkauan (rendah, dasar, tinggi); null bila templat tak berbasis penduduk */ penduduk: T3 | null;
  D: T3; Cd: T3; Ct: number;
  /** bagian yang tetap memakai sistem (kepekaan biaya), dengan dan tanpa proyek */ sD: number; sX: number;
  /** kapasitas bagian paling sempit kedua (bila hambatan pertama teratasi) pada keadaan dengan proyek */ Cpot: number;
  /** tambahan biaya operasi tahunan (Rp miliar) dengan − tanpa */ opexTambahan: number;
  /** manfaat pengguna (Rp miliar/tahun), rendah-dasar-tinggi */ hemat: T3;
  tsTanpa: string; tsDengan: string; labelTanpa: string; labelDengan: string; labelSasaran: string;
  /** hanya ruas jaringan: menit yang dihemat satu kendaraan di sepanjang koridor (rendah, dasar, tinggi) dan panjang koridor (km); null untuk templat lain */ menitHemat: T3 | null; panjangKm: number;
}
const ambilBingkai = (s: SkenarioPermintaan): Ambil => (k, nb) => (k.startsWith("permintaan:") || k.includes(":efek:") ? nb.rentang[s] : nb.rentang.dasar);
const urut3 = (a: number, b: number, c: number): T3 => { const lo = Math.min(a, b, c), hi = Math.max(a, b, c); return [lo, Math.min(hi, Math.max(lo, b)), hi]; };

function jalankanMesin(ctx: Konteks, scn: Pick<Scenario, "tahunAwal" | "horizon">, t: TemplatProyek, grup: ProyekUmum[], ini: ProyekUmum): HasilMesin {
  const tahunPenuh = operasiMulai(ini) + Math.max(0, t.waktu.rampaTahun);
  const idx = Math.max(0, Math.min(60, tahunPenuh - scn.tahunAwal));
  const susunan = [ini, ...grup.filter(x => x.id !== ini.id)], tanpaIni = susunan.slice(1);
  const m = masukanProyek(ctx.world, t, susunan, { tahunAwal: scn.tahunAwal, horizon: idx + 1, skenario: "dasar" as const }, ctx.asumsi);
  const sim = (kel: ProyekUmum[], s: SkenarioPermintaan) => simulasiSistem(t, kel, m, ambilBingkai(s));
  const dR = sim(susunan, "rendah"), dB = sim(susunan, "dasar"), dT = sim(susunan, "tinggi");
  const xR = sim(tanpaIni, "rendah"), xB = sim(tanpaIni, "dasar"), xT = sim(tanpaIni, "tinggi");
  const e = (d: typeof dB, x: typeof xB, s: SkenarioPermintaan) => hitungEkonomi(t, d, x, ambilBingkai(s));
  const eR = e(dR, xR, "rendah"), eB = e(dB, xB, "dasar"), eT = e(dT, xT, "tinggi");
  const ba = dB[idx], tanpa = xB[idx];
  let penduduk: T3 | null = null;
  const a = t.permintaan.areaLayanan;
  if (a && t.permintaan.layananPerOrang && m.pendudukArea !== undefined) {
    const f = m.faktorPendudukArea?.[idx] ?? 1;
    const v = ASSUMPTIONS.kecepatanKmJam[a.moda], w = ASSUMPTIONS.waktuAksesMenit[a.moda], k = ASSUMPTIONS.kelokan;
    const pada = (menit: number) => pendudukDalamArea(ctx.world.zones, ini.lon, ini.lat, menit, v, k, w) * f;
    penduduk = urut3(pada(a.menit * FAKTOR_JANGKAUAN.rendah), m.pendudukArea * f, pada(a.menit * FAKTOR_JANGKAUAN.tinggi));
  }
  const menitDari = (d: typeof dB): number => { const vd = d[idx]?.kecepatanKmJam, vx = tanpa.kecepatanKmJam; return vd && vx && vd > 0 && vx > 0 ? Math.max(0, panjangKoridorKm(ini) * (1 / vx - 1 / vd) * 60) : 0; };
  const menitHemat: T3 | null = t.arketipe === "ruas_jaringan" ? urut3(menitDari(dR), menitDari(dB), menitDari(dT)) : null;
  const label = (id: string) => { const l = t.tahap.find(h => h.id === id)?.label ?? id; return /^[A-Z][a-z]/.test(l) ? l[0].toLowerCase() + l.slice(1) : l; };
  const aksi = t.aksi.find(x => x.id === ini.aksiId);
  return {
    tahunPenuh, idx, penduduk,
    D: urut3(dR[idx].permintaan, ba.permintaan, dT[idx].permintaan), Cd: urut3(dR[idx].kapasitasSistem, ba.kapasitasSistem, dT[idx].kapasitasSistem), Ct: tanpa.kapasitasSistem,
    sD: eB.bagianDengan[idx] ?? 1, sX: eB.bagianTanpa[idx] ?? 1, Cpot: ba.kapasitasTahap[ba.titikSempitBerikut] ?? ba.kapasitasSistem,
    opexTambahan: Math.max(0, ba.biayaOperasiMiliar - tanpa.biayaOperasiMiliar),
    hemat: urut3(Math.max(0, eR.penghematanMiliar[idx] ?? 0), Math.max(0, eB.penghematanMiliar[idx] ?? 0), Math.max(0, eT.penghematanMiliar[idx] ?? 0)),
    tsTanpa: tanpa.titikSempit, tsDengan: ba.titikSempit, labelTanpa: label(tanpa.titikSempit), labelDengan: label(ba.titikSempit), labelSasaran: label(aksi?.tahapSasaran ?? tanpa.titikSempit),
    menitHemat, panjangKm: panjangKoridorKm(ini),
  };
}

// ───────────────────────── profil teks per templat ─────────────────────────
interface Profil {
  templatId: string; nama: string;
  /** satuan angka tambahan layanan (untuk AngkaPerkiraan.satuan) dan akhiran teks */ satuan: string; akhiran: string;
  labelTambahan: string; labelKebutuhan: string;
}
const PROFIL: Record<string, Profil> = {
  kawasan_industri: { templatId: "kawasan_industri", nama: "kawasan industri", satuan: "hektar", akhiran: " hektar", labelTambahan: "Tambahan lahan kawasan yang benar-benar terisi pabrik", labelKebutuhan: "minat pabrik atas lahan" },
  bandara: { templatId: "bandara", nama: "bandara", satuan: "penumpang/tahun", akhiran: " penumpang per tahun", labelTambahan: "Tambahan penumpang yang benar-benar terlayani", labelKebutuhan: "penumpang yang ingin terbang dari sini" },
  rumah_sakit: { templatId: "rumah_sakit", nama: "rumah sakit", satuan: "kunjungan/tahun", akhiran: " kunjungan pasien per tahun", labelTambahan: "Tambahan kunjungan pasien yang benar-benar terlayani", labelKebutuhan: "kebutuhan warga di jangkauan" },
  terminal_bus: { templatId: "terminal_bus", nama: "terminal", satuan: "penumpang/tahun", akhiran: " penumpang per tahun", labelTambahan: "Tambahan penumpang yang benar-benar terlayani", labelKebutuhan: "penumpang yang ingin naik dari sini" },
  jalan_jembatan: { templatId: "jalan_jembatan", nama: "ruas jalan", satuan: "kendaraan/tahun", akhiran: " kendaraan per tahun", labelTambahan: "Tambahan kendaraan yang kini bisa melintas lancar", labelKebutuhan: "lalu lintas di ruas ini" },
  air_bersih: { templatId: "air_bersih", nama: "layanan air bersih", satuan: "sambungan", akhiran: " sambungan rumah", labelTambahan: "Tambahan sambungan rumah yang benar-benar terlayani", labelKebutuhan: "kebutuhan sambungan rumah warga di jangkauan" },
};

/** rentang koefisien kanal dampak turunan templat (rendah, dasar, tinggi) atau null bila kanal tak ada; status kanal ikut dikembalikan */
function kanal(t: TemplatProyek, id: string): { r: T3; status: Status } | null {
  const k = t.dampakTurunan.find(x => x.id === id);
  return k ? { r: [k.koefisien.rentang.rendah, k.koefisien.rentang.dasar, k.koefisien.rentang.tinggi], status: k.koefisien.status } : null;
}

// ───────────────────────── fungsi utama ─────────────────────────
export function dampakDaerahUmum(ctx: Konteks, scn: Scenario, proyekId: string): DampakDaerah | null {
  const p = scn.proyek.find(x => x.id === proyekId);
  if (!p || p.jenis !== "logistik" || !p.umum) return null;
  const profil = PROFIL[p.umum.templatId];
  const t = templatDariUmum(p.umum);
  const ini = keProyekUmum(p);
  if (!profil || !t || !ini || t.id !== profil.templatId || !TEMPLAT_DAMPAK_UMUM.includes(t.id)) return null;
  const semua = scn.proyek.map(keProyekUmum).filter((x): x is ProyekUmum => x !== null);
  const grup = kelompokkanSistem(semua).find(g => g.proyek.some(x => x.id === ini.id))?.proyek ?? [ini];
  const mesin = jalankanMesin(ctx, scn, t, grup, ini);
  const prm = Object.fromEntries(DAFTAR_PARAM.map(u => [u.kunci, u])) as Record<string, PemakaianParam>;
  const R = (k: string): T3 => rentangParam(prm[k]);
  const siap = (...kunci: string[]) => kunci.every(k => adaParam(prm[k]));

  // ---- dasar: tambahan layanan per sampel (n = 400, benih tetap) ----
  const n = SAMPEL_DAMPAK_UMUM;
  const arr = (): Float64Array => new Float64Array(n);
  const tri = (i: number, kunci: string, a: number, c: number, b: number): number => (b > a ? segitiga(hash01(BENIH_DAMPAK_UMUM, i, kunci), a, Math.min(b, Math.max(a, c)), b) : a);
  const triA = (i: number, kunci: string, x: Asumsi): number => tri(i, kunci, x.rendah, x.dasar, x.tinggi);
  const adaPenduduk = mesin.penduduk !== null && mesin.penduduk[1] > 0;
  const berbasisPenduduk = mesin.penduduk !== null;
  const [Plo, Pba, Phi] = mesin.penduduk ?? [0, 0, 0];
  const [Dlo, Dba, Dhi] = mesin.D, [Cl, Cb, Ch] = mesin.Cd;
  const Ps = arr(), Dd = arr(), delta = arr(), potensi = arr();
  for (let i = 0; i < n; i++) {
    Ps[i] = adaPenduduk ? tri(i, "jangkauan", Plo, Pba, Phi) : 0;
    const f = berbasisPenduduk ? (Pba > 0 ? Ps[i] / Pba : 1) : 1;
    Dd[i] = tri(i, "permintaan", Dlo, Dba, Dhi) * f;
    const Cs = tri(i, "kapasitas", Cl, Cb, Ch);
    delta[i] = Math.max(0, Math.min(Dd[i], Cs) * mesin.sD - Math.min(Dd[i], mesin.Ct) * mesin.sX);
    potensi[i] = Math.max(0, Math.min(Dd[i], mesin.Cpot) * mesin.sD - Math.min(Dd[i], mesin.Ct) * mesin.sX);
  }
  const deltaP50 = persentil(delta, 0.5), deltaP90 = persentil(delta, 0.9), adaManfaatRuas = t.arketipe === "ruas_jaringan" && (mesin.hemat[1] > 1e-9 || (mesin.menitHemat?.[1] ?? 0) > 1e-9), tanpaTambahan = !(deltaP50 > 1e-9 || adaManfaatRuas);
  const tanpaLokasi = berbasisPenduduk && !adaPenduduk;

  const baris: BarisDampakDaerah[] = [];
  const tambah = (id: string, kelompok: KelompokDampak, label: string, angka: AngkaPerkiraan | null, sebabKosong: string | null) => baris.push({ id, kelompok, label, angka, sebabKosong: angka ? null : (sebabKosong ?? "Belum dapat dihitung.") });
  const stP = (...k: string[]): Status => statusTerlemah(...k.map(x => prm[x].param.status));
  const sebabTanpaLokasi = "Tidak ada penduduk Kendal dalam jangkauan lokasi proyek ini (di luar wilayah data), jadi kebutuhan layanan dan dampak turunannya tidak dapat dihitung.";

  // sebab bila mesin tak menambah layanan (jujur, bukan galat); `ringkas` untuk kesimpulan
  const sebabNolMesin = (ringkas = false): string => {
    const akhir = ringkas ? "" : " dan belum ada tambahan kegiatan ekonomi";
    if (t.arketipe === "ruas_jaringan") return ringkas
      ? `Proyek ini tidak mengubah kecepatan maupun kapasitas ${profil.nama}, jadi belum ada waktu atau biaya yang dihemat.`
      : `Proyek ini tidak mengubah kecepatan rata-rata maupun kapasitas ${profil.nama} (perbaikan terlalu pendek dibanding koridor, atau jalan belum padat), jadi belum ada waktu atau biaya yang dihemat dan belum ada tambahan kegiatan ekonomi.`;
    if (Cb <= mesin.Ct * (1 + 1e-9)) {
      return mesin.tsTanpa === mesin.tsDengan && mesin.labelSasaran !== mesin.labelTanpa
        ? `Proyek ini menambah ${mesin.labelSasaran}, tetapi yang membatasi ${profil.nama} adalah ${mesin.labelTanpa}; selama itu belum dinaikkan, tambahan ini belum terpakai${akhir}.`
        : `Proyek ini tidak menaikkan kapasitas efektif ${profil.nama}; yang membatasi tetap ${mesin.labelTanpa}.`;
    }
    if (mesin.sD < 0.999 && mesin.sD <= mesin.sX + 1e-9) return ringkas ? `Biaya memakai ${profil.nama} ini tetap di atas biaya alternatif, jadi pengguna tetap memilih alternatif.` : `Biaya memakai ${profil.nama} ini tetap di atas biaya alternatif bagi pengguna, sehingga sebagian besar pengguna tetap memilih alternatif dan layanan yang terpakai tidak bertambah.`;
    return ringkas ? `Kapasitas ${profil.nama} sudah cukup untuk ${profil.labelKebutuhan}, jadi tambahan ini belum terisi.`
      : `Kapasitas ${profil.nama} di jangkauan ini sudah cukup menampung ${profil.labelKebutuhan} (sekitar ${bulatAwam(Dba)}${profil.akhiran}), sehingga tambahan dari proyek ini umumnya belum terisi${deltaP90 > 1e-9 ? " (hanya pada sebagian kecil kemungkinan ada yang terisi)" : ""} dan tidak menambah kegiatan ekonomi.`;
  };
  const caraTambahan = `lebih banyak layanan yang terpakai dengan proyek dibanding tanpa proyek (mesin simulasi proyek: yang terpakai paling banyak sebesar kebutuhan dan kapasitas bagian yang paling sempit${berbasisPenduduk ? "; kebutuhan dari penduduk di jangkauan" : ""})`;
  const kosongNol = tanpaTambahan ? sebabNolMesin() : null;
  const kosongNolPendek = tanpaTambahan ? "Belum ada tambahan kegiatan ekonomi dari proyek ini (lihat alasan pada baris tambahan di atas), jadi tidak ada angka untuk dihitung." : null;
  const gagal = (perlu: PemakaianParam[], hal: string): string | null => kosongNolPendek ?? (tanpaLokasi ? sebabTanpaLokasi : sebabParam(perlu, hal));

  // ---- (a) PERMINTAAN / LAYANAN ----
  if (berbasisPenduduk) {
    const a = t.permintaan.areaLayanan!, caraPenduduk = `jumlah penduduk tiap desa (data BPS) × bobot jarak tempuh dari lokasi proyek (makin jauh makin kecil, nol di luar ±${dkGrup(a.menit, 0)} menit naik ${a.moda}); rentang dari jangkauan yang ±25–30% lebih sempit atau lebih luas`;
    tambah("penduduk_jangkauan", "permintaan", `Penduduk dalam jangkauan ${profil.nama} (±${dkGrup(a.menit, 0)} menit naik ${a.moda})`, adaPenduduk ? angkaDari(Ps, "orang", "orang", "diestimasi", caraPenduduk) : null, sebabTanpaLokasi);
  }
  const angkaTambahan = angkaDari(delta, "unit", profil.satuan, "asumsi", caraTambahan, profil.akhiran, "");
  if (tanpaTambahan) angkaTambahan.teks = `belum ada tambahan yang terpakai (0${profil.akhiran.replace(/ per tahun$/, "")}${angkaTambahan.p90 > 1e-9 ? `; paling banyak sekitar ${bulatAwam(angkaTambahan.p90)}${profil.akhiran.replace(/ per tahun$/, "")} pada sebagian kecil kemungkinan` : ""})`;
  if (!tanpaTambahan && t.arketipe === "ruas_jaringan" && !(deltaP50 > 1e-9)) angkaTambahan.teks = "tidak ada tambahan kendaraan (ruas sudah menampung lalu lintas; manfaatnya berupa waktu dan biaya yang dihemat)";
  tambah("tambahan_terpakai", "permintaan", profil.labelTambahan, tanpaLokasi ? null : angkaTambahan, sebabTanpaLokasi);
  // potensi bila syaratnya terpenuhi: hanya bila dasarnya jelas (proyek menambah bagian yang bukan titik sempit; bagian paling sempit kedua lebih lapang)
  if (tanpaTambahan && !tanpaLokasi && Cb <= mesin.Ct * (1 + 1e-9) && mesin.labelSasaran !== mesin.labelTanpa && mesin.Cpot > mesin.Ct * (1 + 1e-9) && persentil(potensi, 0.5) > 1e-9) {
    const pot = angkaDari(potensi, "unit", profil.satuan, "asumsi", `bila ${mesin.labelTanpa} juga dinaikkan (oleh proyek lain) sampai sama lapang dengan bagian paling sempit berikutnya (${mesin.labelDengan}), layanan yang terpakai naik dibanding sekarang; belum terjadi sebelum itu`, profil.akhiran, "");
    pot.teks = `${pot.teks} hanya bila ${mesin.labelTanpa} ikut dinaikkan`;
    tambah("potensi_bila_syarat", "permintaan", `Potensi tambahan bila ${mesin.labelTanpa} juga dinaikkan (belum terjadi)`, pot, null);
  }

  // ---- (b) EKONOMI: pembangunan (sekali) ----
  const kLokal = kanal(t, "belanja_lokal_konstruksi"), kKerja = kanal(t, "tenaga_kerja_konstruksi");
  const konsLokal = arr(), konsKerja = arr();
  for (let i = 0; i < n; i++) {
    if (kLokal) konsLokal[i] = ini.biayaMiliar * tri(i, "kLokal", ...kLokal.r) * triA(i, "kendalKons", BAGIAN_KENDAL_KONSTRUKSI);
    if (kKerja) konsKerja[i] = ini.biayaMiliar * tri(i, "kKerja", ...kKerja.r);
  }
  const lamaBangun = Math.max(1, ini.durasiTahun);
  tambah("konstruksi_belanja_lokal", "ekonomi", "Belanja pembangunan yang jatuh ke penyedia dan pekerja di Kendal (sekali, selama pembangunan)",
    kLokal && ini.biayaMiliar > 0 ? angkaDari(konsLokal, "rp", "Rp miliar (sekali)", "asumsi", `biaya pembangunan proyek × bagian belanja yang beredar di ekonomi lokal menurut templat (Jawa Tengah) × bagian yang jatuh ke penyedia di Kendal sendiri (${pc(BAGIAN_KENDAL_KONSTRUKSI)}, asumsi)`, "", " selama pembangunan") : null,
    "Belum dapat dihitung: templat ini tidak memuat koefisien belanja lokal pembangunan atau biaya proyek nol.");
  if (kKerja && ini.biayaMiliar > 0) {
    const kk = angkaDari(konsKerja, "unit", "orang-tahun", "asumsi", "biaya pembangunan proyek × orang-tahun kerja per Rp miliar belanja menurut templat (pekerja bisa dari dalam maupun luar Kendal)", " orang-tahun", "");
    kk.teks = `${kk.teks}, kira-kira ${bulatAwam(kk.p50 / lamaBangun)} orang bekerja tiap tahun selama ${dkGrup(lamaBangun, 0)} tahun pembangunan (tidak semua warga Kendal)`;
    tambah("konstruksi_kerja", "ekonomi", "Lapangan kerja sementara selama pembangunan (di lokasi proyek)", kk, null);
  } else tambah("konstruksi_kerja", "ekonomi", "Lapangan kerja sementara selama pembangunan (di lokasi proyek)", null, "Belum dapat dihitung: templat ini tidak memuat koefisien pekerja konstruksi atau biaya proyek nol.");

  // ---- (b) EKONOMI saat operasi, (c) FISKAL, (d) SOSIAL: khusus templat ----
  const va = arr(), kerja = arr();
  let sebabVA: string | null = null, sebabKerja: string | null = null;
  const tahunTeks = `kira-kira ${mesin.tahunPenuh}`;
  let stVA: Status = "asumsi";

  if (t.id === "kawasan_industri") {
    const kPerHa = kanal(t, "tenaga_kerja"), kInv = kanal(t, "investasi_tertanam");
    const [Nlo, Nba, Nhi] = siap("tenant") ? R("tenant") : [0, 0, 0];
    const haNet = arr(), perusahaan = arr(), inv = arr();
    sebabVA = gagal([prm.prod], "tambahan nilai tambah (PDRB)") ?? (kPerHa ? null : "Belum dapat dihitung: templat ini tidak memuat jumlah pekerja per hektar.");
    sebabKerja = gagal([], "lapangan kerja") ?? (kPerHa ? null : "Belum dapat dihitung: templat ini tidak memuat jumlah pekerja per hektar.");
    for (let i = 0; i < n; i++) {
      haNet[i] = delta[i] * triA(i, "bagianBaru", P.kawasan.bagianBaru);
      if (kPerHa) kerja[i] = haNet[i] * tri(i, "kerjaPerHa", ...kPerHa.r);
      if (kInv) inv[i] = haNet[i] * tri(i, "invPerHa", ...kInv.r);
      if (siap("tenant")) perusahaan[i] = delta[i] / (LUAS_KEK_FASE1_HA / Math.max(1, tri(i, "tenant", Nlo, Nba, Nhi)));
      if (siap("prod")) va[i] = (kerja[i] * tri(i, "prod", ...R("prod"))) / 1000;
    }
    stVA = statusTerlemah("asumsi", kPerHa?.status ?? "asumsi", prm.prod.param.status);
    const sebabP = kosongNolPendek ?? (siap("tenant") ? null : sebabParam([prm.tenant], "jumlah perusahaan yang masuk"));
    tambah("perusahaan_masuk", "permintaan", "Perkiraan jumlah perusahaan yang masuk ke lahan tambahan itu",
      sebabP ? null : angkaDari(perusahaan, "unit", "perusahaan", statusTerlemah("asumsi", prm.tenant.param.status), `tambahan lahan terisi ÷ luas rata-rata per perusahaan (luas fase 1 KEK Kendal ${dkOrang(LUAS_KEK_FASE1_HA)} ha ÷ jumlah perusahaan di KEK Kendal, ${dkOrang(prm.tenant.param.rendah)} yang beroperasi sampai ${dkOrang(prm.tenant.param.tinggi)} yang terdaftar)`, " perusahaan", ""), sebabP);
    tambah("kavling_tambahan_bersih", "ekonomi", "Bagian lahan terisi yang benar-benar tambahan bagi Kendal (bukan pindahan dari kawasan lain di Kendal)",
      kosongNol ? null : angkaDari(haNet, "unit", "hektar", "asumsi", `lahan terisi × bagian yang benar-benar tambahan (${pc(P.kawasan.bagianBaru)}, asumsi)`, " hektar", ""), kosongNol);
    tambah("investasi_tertanam", "ekonomi", "Investasi pabrik yang tertanam di lahan itu (sekali, saat pabrik berdiri)",
      !kInv ? null : kosongNol ? null : angkaDari(inv, "rp", "Rp miliar (sekali)", statusTerlemah("asumsi", kInv.status), "lahan tambahan yang benar-benar tambahan × investasi per hektar (perbandingan nyata investasi dan luas KEK Kendal, rentang menurut templat)", "", " dari seluruh pabrik, bukan dana daerah"),
      kosongNol ?? "Belum dapat dihitung: templat ini tidak memuat investasi per hektar.");
    tambah("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi ekonomi Kendal setiap tahun (PDRB)", sebabVA ? null : angkaDari(va, "rp", "Rp miliar/tahun", stVA, "pekerja tambahan × nilai tambah per pekerja rata-rata Kendal (belum memakai efek berantai ke pemasok karena pengganda industri pengolahan Kendal belum tersedia)"), sebabVA);
    tambah("tenaga_kerja", "sosial", "Lapangan kerja tetap yang ditopang di pabrik-pabrik itu", sebabKerja ? null : angkaDari(kerja, "orang", "orang", statusTerlemah("asumsi", kPerHa?.status ?? "asumsi"), "lahan tambahan yang benar-benar tambahan × pekerja per hektar (perbandingan nyata pekerja dan luas KEK Kendal; tidak semuanya warga Kendal)"), sebabKerja);
  }

  if (t.id === "bandara") {
    const harian = arr(), gerak = arr(), pengunjung = arr(), belanja = arr();
    const sebabBelanja = gagal([], "belanja pengunjung");
    sebabVA = gagal([prm.pg, prm.va], "tambahan nilai tambah (PDRB)");
    sebabKerja = gagal([prm.pg, prm.va, prm.prod], "lapangan kerja");
    const [pgL, pgB, pgH] = siap("pg") ? R("pg") : [0, 0, 0], [vaL, vaB, vaH] = siap("va") ? R("va") : [0, 0, 0], [prL, prB, prH] = siap("prod") ? R("prod") : [1, 1, 1];
    for (let i = 0; i < n; i++) {
      harian[i] = delta[i] / 365;
      gerak[i] = delta[i] / Math.max(1, triA(i, "paxPesawat", P.bandara.paxPerPesawat)) / 365;
      pengunjung[i] = delta[i] * BAGIAN_KEDATANGAN * triA(i, "bagianLuar", P.bandara.bagianLuar) * triA(i, "bagianTambahan", P.bandara.bagianTambahan);
      belanja[i] = (pengunjung[i] * triA(i, "belanjaKunjungan", P.bandara.belanjaPerKunjungan)) / 1000; // orang × Rp juta ÷ 1000 → Rp miliar
      va[i] = belanja[i] * tri(i, "pg", pgL, pgB, pgH) * tri(i, "va", vaL, vaB, vaH);
      kerja[i] = (va[i] * 1000) / Math.max(1e-9, tri(i, "prod", prL, prB, prH));
    }
    stVA = statusTerlemah("asumsi", prm.pg.param.status, prm.va.param.status);
    tambah("penumpang_per_hari", "permintaan", "Padanan per hari: tambahan penumpang yang terlayani", kosongNol ? null : angkaDari(harian, "unit", "penumpang/hari", "asumsi", "tambahan penumpang per tahun ÷ 365 hari", " penumpang per hari", ""), kosongNol);
    tambah("pergerakan_pesawat", "permintaan", "Padanan: tambahan pesawat mendarat atau lepas landas per hari", kosongNol ? null : angkaDari(gerak, "unit", "pergerakan/hari", "asumsi", `tambahan penumpang per hari ÷ penumpang per penerbangan (${rentangAsumsi(P.bandara.paxPerPesawat)} penumpang, asumsi)`, " pergerakan pesawat per hari", ""), kosongNol);
    tambah("pengunjung_tambahan", "ekonomi", "Pengunjung dari luar yang datang karena bandara ini (benar-benar tambahan bagi Kendal)", kosongNol ? null : angkaDari(pengunjung, "orang", "orang/tahun", "asumsi", `tambahan penumpang × bagian kedatangan (setengahnya) × bagian pengunjung luar Kendal (${pc(P.bandara.bagianLuar)}) × bagian yang benar-benar tambahan (${pc(P.bandara.bagianTambahan)}), semua asumsi`, " orang per tahun", ""), kosongNol);
    tambah("belanja_pengunjung", "ekonomi", "Belanja pengunjung itu di Kendal (penginapan, makan, oleh-oleh, angkutan setempat)", sebabBelanja ? null : angkaDari(belanja, "rp", "Rp miliar/tahun", "asumsi", `pengunjung tambahan × belanja per kunjungan di Kendal (rentang Rp${dkGrup(P.bandara.belanjaPerKunjungan.rendah, 1)}–${dkGrup(P.bandara.belanjaPerKunjungan.tinggi, 1)} juta, asumsi tanpa survei wisatawan)`), sebabBelanja);
    tambah("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi ekonomi Kendal setiap tahun (PDRB)", sebabVA ? null : angkaDari(va, "rp", "Rp miliar/tahun", stVA, "belanja pengunjung × pengganda ekonomi lokal sektor jasa × bagian output yang menjadi nilai tambah (pendapatan tarif bandara sendiri tidak dihitung)"), sebabVA);
    tambah("tenaga_kerja", "sosial", "Lapangan kerja yang ditopang (hotel, kuliner, oleh-oleh, angkutan setempat)", sebabKerja ? null : angkaDari(kerja, "orang", "orang", stVA, "tambahan nilai tambah ÷ nilai tambah per pekerja rata-rata Kendal (pekerja di bandara sendiri tidak dihitung; perlu data dari pengelola bandara)"), sebabKerja);
    const hemat = arr(); for (let i = 0; i < n; i++) hemat[i] = tri(i, "permintaan", ...mesin.hemat);
    tambah("hemat_perjalanan", "sosial", "Penghematan biaya perjalanan penumpang (tidak dijumlahkan dengan nilai tambah di atas)", kosongNol ? null : angkaDari(hemat, "rp", "Rp miliar/tahun", "asumsi", "selisih biaya perjalanan penumpang tanpa dan dengan proyek menurut templat (biaya ke bandara lain, waktu tunggu); sudah dinilai pada kartu kelayakan"), kosongNol);
  }

  if (t.id === "rumah_sakit") {
    const kKerjaOp = kanal(t, "tenaga_kerja_langsung"), kLokalOp = kanal(t, "belanja_lokal_operasi");
    const harian = arr(), warga = arr(), opexS = arr(), belanjaOp = arr(), pendapatan = arr(), hemat = arr();
    const lpo = t.permintaan.layananPerOrang?.rentang, opexR = t.opexRasio.rentang;
    sebabVA = gagal([prm.prod], "tambahan nilai tambah (PDRB)") ?? (kKerjaOp ? null : "Belum dapat dihitung: templat ini tidak memuat pegawai per biaya operasi.");
    sebabKerja = gagal([], "lapangan kerja") ?? (kKerjaOp ? null : "Belum dapat dihitung: templat ini tidak memuat pegawai per biaya operasi.");
    for (let i = 0; i < n; i++) {
      harian[i] = delta[i] / 365;
      warga[i] = lpo ? delta[i] / Math.max(1e-9, tri(i, "permintaan", lpo.rendah, lpo.dasar, lpo.tinggi)) : 0;
      opexS[i] = opexR.dasar > 0 ? mesin.opexTambahan * (tri(i, "opexRasio", opexR.rendah, opexR.dasar, opexR.tinggi) / opexR.dasar) : mesin.opexTambahan;
      if (kKerjaOp) kerja[i] = opexS[i] * tri(i, "kKerjaOp", ...kKerjaOp.r);
      if (kLokalOp) belanjaOp[i] = opexS[i] * tri(i, "kLokalOp", ...kLokalOp.r);
      pendapatan[i] = (delta[i] * triA(i, "tarif", P.rs.tarif)) / 1e6; // satuan × Rp ribu ÷ 10^6 → Rp miliar
      hemat[i] = tri(i, "permintaan", ...mesin.hemat);
      if (siap("prod")) va[i] = (kerja[i] * tri(i, "prod", ...R("prod"))) / 1000;
    }
    stVA = statusTerlemah("asumsi", kKerjaOp?.status ?? "asumsi", prm.prod.param.status);
    tambah("kunjungan_per_hari", "permintaan", "Padanan per hari: tambahan kunjungan pasien yang terlayani", kosongNol ? null : angkaDari(harian, "unit", "kunjungan/hari", "asumsi", "tambahan kunjungan per tahun ÷ 365 hari (rawat jalan dan rawat inap sudah diubah menjadi kunjungan setara)", " kunjungan pasien per hari", ""), kosongNol);
    tambah("belanja_operasi_lokal", "ekonomi", "Belanja operasi rumah sakit yang beredar di Kendal (gaji dan pembelian setempat)", !kLokalOp ? null : kosongNol ? null : angkaDari(belanjaOp, "rp", "Rp miliar/tahun", statusTerlemah("asumsi", kLokalOp.status), "biaya operasi tahunan tambahan (bagian dari biaya pembangunan menurut templat) × bagian yang dibelanjakan di daerah menurut templat"), kosongNol ?? "Belum dapat dihitung: templat ini tidak memuat belanja lokal operasi.");
    tambah("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi ekonomi Kendal setiap tahun (PDRB)", sebabVA ? null : angkaDari(va, "rp", "Rp miliar/tahun", stVA, "pegawai rumah sakit tambahan × nilai tambah per pekerja rata-rata Kendal (belum memakai efek berantai karena pengganda sektor kesehatan Kendal belum tersedia)"), sebabVA);
    tambah("tenaga_kerja", "sosial", "Lapangan kerja tetap di rumah sakit (dokter, perawat, penunjang)", sebabKerja ? null : angkaDari(kerja, "orang", "orang", statusTerlemah("asumsi", kKerjaOp?.status ?? "asumsi"), "biaya operasi tahunan tambahan × pegawai per Rp miliar biaya operasi menurut templat"), sebabKerja);
    tambah("warga_terlayani", "sosial", "Setara berapa warga yang kebutuhan rawat rumah sakitnya kini tercukupi", kosongNol ? null : angkaDari(warga, "orang", "orang", "asumsi", "tambahan kunjungan per tahun ÷ rata-rata kunjungan rumah sakit per warga per tahun menurut templat (asumsi)", " orang", ""), kosongNol);
    tambah("biaya_berobat_dicegah", "sosial", "Biaya berobat warga yang dicegah (rujukan jauh, ongkos, menunda berobat; tidak dijumlahkan dengan baris lain)", kosongNol ? null : angkaDari(hemat, "rp", "Rp miliar/tahun", "asumsi", "selisih biaya warga tanpa dan dengan proyek menurut templat; sudah dinilai pada kartu kelayakan dan bukan penerimaan daerah"), kosongNol);
    tambah("pendapatan_layanan_rs", "fiskal", "Pendapatan layanan rumah sakit bila dikelola daerah (RSUD, dipakai langsung untuk operasi RS, bukan uang bebas)", kosongNol ? null : angkaDari(pendapatan, "rp", "Rp miliar/tahun", "asumsi", `tambahan kunjungan × pendapatan per kunjungan setara (Rp${dkOrang(P.rs.tarif.rendah)}–${dkOrang(P.rs.tarif.tinggi)} ribu, asumsi)`), kosongNol);
  }

  if (t.id === "terminal_bus") {
    const harian = arr(), bus = arr(), belanja = arr(), hemat = arr(), retribusiT = arr();
    const sebabBelanja = gagal([], "belanja penumpang di sekitar terminal");
    sebabVA = gagal([prm.pg, prm.va], "tambahan nilai tambah (PDRB)");
    sebabKerja = gagal([prm.pg, prm.va, prm.prod], "lapangan kerja");
    const [pgL, pgB, pgH] = siap("pg") ? R("pg") : [0, 0, 0], [vaL, vaB, vaH] = siap("va") ? R("va") : [0, 0, 0], [prL, prB, prH] = siap("prod") ? R("prod") : [1, 1, 1];
    for (let i = 0; i < n; i++) {
      harian[i] = delta[i] / 365;
      bus[i] = delta[i] / Math.max(1, triA(i, "paxBus", P.terminal.paxPerBus)) / 365;
      belanja[i] = (delta[i] * triA(i, "belanjaPax", P.terminal.belanjaPerPenumpang) * triA(i, "bagianBaruT", P.terminal.bagianBaru)) / 1000; // penumpang × Rp juta ÷ 1000 → Rp miliar
      va[i] = belanja[i] * tri(i, "pg", pgL, pgB, pgH) * tri(i, "va", vaL, vaB, vaH);
      kerja[i] = (va[i] * 1000) / Math.max(1e-9, tri(i, "prod", prL, prB, prH));
      hemat[i] = tri(i, "permintaan", ...mesin.hemat);
      retribusiT[i] = (delta[i] * triA(i, "retribusiT", P.terminal.retribusi)) / 1e6; // penumpang × Rp ribu ÷ 10^6 → Rp miliar
    }
    stVA = statusTerlemah("asumsi", prm.pg.param.status, prm.va.param.status);
    tambah("penumpang_per_hari", "permintaan", "Padanan per hari: tambahan penumpang yang terlayani", kosongNol ? null : angkaDari(harian, "unit", "penumpang/hari", "asumsi", "tambahan penumpang per tahun ÷ 365 hari", " penumpang per hari", ""), kosongNol);
    tambah("bus_per_hari", "permintaan", "Padanan: tambahan bus yang berangkat per hari", kosongNol ? null : angkaDari(bus, "unit", "bus/hari", "asumsi", `tambahan penumpang per hari ÷ penumpang per bus (${rentangAsumsi(P.terminal.paxPerBus)} penumpang, asumsi)`, " bus per hari", ""), kosongNol);
    tambah("belanja_sekitar_terminal", "ekonomi", "Belanja penumpang tambahan di warung, kios, dan jasa sekitar terminal (yang benar-benar tambahan bagi Kendal)", sebabBelanja ? null : angkaDari(belanja, "rp", "Rp miliar/tahun", "asumsi", `tambahan penumpang × belanja per penumpang (Rp${dkOrang(1000 * P.terminal.belanjaPerPenumpang.rendah)}–${dkOrang(1000 * P.terminal.belanjaPerPenumpang.tinggi)} ribu) × bagian yang benar-benar tambahan (${pc(P.terminal.bagianBaru)}), semua asumsi tanpa survei`), sebabBelanja);
    tambah("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi ekonomi Kendal setiap tahun (PDRB)", sebabVA ? null : angkaDari(va, "rp", "Rp miliar/tahun", stVA, "belanja penumpang di sekitar terminal × pengganda ekonomi lokal sektor jasa × bagian output yang menjadi nilai tambah (pegawai terminal sendiri belum dihitung)"), sebabVA);
    tambah("tenaga_kerja", "sosial", "Lapangan kerja yang ditopang (warung, kios, parkir, ojek di sekitar terminal)", sebabKerja ? null : angkaDari(kerja, "orang", "orang", stVA, "tambahan nilai tambah ÷ nilai tambah per pekerja rata-rata Kendal"), sebabKerja);
    tambah("hemat_perjalanan", "sosial", "Penghematan waktu dan biaya perjalanan penumpang (tidak dijumlahkan dengan nilai tambah di atas)", kosongNol ? null : angkaDari(hemat, "rp", "Rp miliar/tahun", "asumsi", "selisih biaya perjalanan penumpang tanpa dan dengan proyek menurut templat (antre, waktu, terminal lain); sudah dinilai pada kartu kelayakan"), kosongNol);
    tambah("retribusi_terminal", "fiskal", "Retribusi terminal bila dikelola daerah (terpisah dari baris pajak dan retribusi rata-rata, tidak dijumlahkan)", kosongNol ? null : angkaDari(retribusiT, "rp", "Rp miliar/tahun", "asumsi", `tambahan penumpang × retribusi dan sewa per penumpang (Rp${dkGrup(P.terminal.retribusi.rendah, 1)}–${dkGrup(P.terminal.retribusi.tinggi, 1)} ribu, asumsi)`), kosongNol);
  }

  if (t.id === "jalan_jembatan") {
    const lalin = arr(), menitS = arr(), hemat = arr();
    sebabVA = gagal([], "tambahan nilai tambah (PDRB)");
    const mh: T3 = mesin.menitHemat ?? [0, 0, 0];
    for (let i = 0; i < n; i++) {
      lalin[i] = Dd[i] / 365;
      menitS[i] = tri(i, "permintaan", ...mh);
      hemat[i] = tri(i, "permintaan", ...mesin.hemat);
      va[i] = hemat[i] * triA(i, "bagianUsaha", P.jalan.bagianUsaha);
    }
    stVA = "asumsi";
    tambah("lalu_lintas_per_hari", "permintaan", "Lalu lintas yang melintas ruas ini per hari", angkaDari(lalin, "unit", "kendaraan/hari", "asumsi", "lalu lintas per tahun menurut templat (sama dengan kartu) ÷ 365 hari", " kendaraan per hari", ""), null);
    tambah("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi usaha di Kendal setiap tahun (PDRB), dari penghematan biaya angkut", sebabVA ? null : angkaDari(va, "rp", "Rp miliar/tahun", stVA, `penghematan waktu dan biaya perjalanan seluruh pengguna × bagian yang dinikmati usaha (${pc(P.jalan.bagianUsaha)}, asumsi); sisanya waktu dan biaya pribadi warga yang tidak masuk PDRB`), sebabVA);
    tambah("tenaga_kerja", "sosial", "Lapangan kerja tetap dari jalan ini", null, "Tidak dihitung: jalan tidak langsung menciptakan pekerjaan tetap, manfaatnya berupa penghematan waktu dan biaya. Dampak pada usaha dan pekerjaan di sekitar ruas perlu studi wilayah (data dari Bappeda, Dinas PUPR, dan Dinas Perhubungan Kendal).");
    const angkaMenit = kosongNol ? null : angkaDari(menitS, "desimal", "menit/perjalanan", "asumsi", `panjang koridor (${dkGrup(mesin.panjangKm, 1)} km) × (1 ÷ kecepatan tanpa proyek − 1 ÷ kecepatan dengan proyek); kecepatan menurut templat (asumsi)`, " menit", "");
    if (angkaMenit && angkaMenit.p90 < 0.05) angkaMenit.teks = "kecepatan rata-rata nyaris tidak berubah (kurang dari 0,1 menit per perjalanan)";
    tambah("waktu_hemat_per_kendaraan", "sosial", "Waktu yang dihemat tiap kendaraan di sepanjang ruas (menit per perjalanan)", angkaMenit, kosongNol);
    tambah("hemat_perjalanan", "sosial", "Penghematan waktu dan biaya perjalanan seluruh pengguna jalan (tidak dijumlahkan dengan nilai tambah di atas)", kosongNol ? null : angkaDari(hemat, "rp", "Rp miliar/tahun", "asumsi", "selisih biaya perjalanan (waktu dan kendaraan) tanpa dan dengan proyek menurut templat; sudah dinilai pada kartu kelayakan"), kosongNol);
  }

  if (t.id === "air_bersih") {
    const lpo = t.permintaan.layananPerOrang?.rentang, kD = t.biaya.dasarPerSatuanRpRibu.rentang;
    const warga = arr(), tagihan = arr(), hemat = arr(), kesehatan = arr();
    sebabVA = gagal([prm.vaUmum], "tambahan nilai tambah (PDRB)");
    sebabKerja = gagal([prm.vaUmum, prm.prod], "lapangan kerja");
    const [vuL, vuB, vuH] = siap("vaUmum") ? R("vaUmum") : [0, 0, 0], [prL, prB, prH] = siap("prod") ? R("prod") : [1, 1, 1];
    for (let i = 0; i < n; i++) {
      warga[i] = lpo ? delta[i] / Math.max(1e-9, tri(i, "permintaan", lpo.rendah, lpo.dasar, lpo.tinggi)) : 0;
      tagihan[i] = (delta[i] * tri(i, "tagihan", kD.rendah, kD.dasar, kD.tinggi)) / 1e6; // sambungan × Rp ribu ÷ 10^6 → Rp miliar
      hemat[i] = tri(i, "permintaan", ...mesin.hemat);
      kesehatan[i] = (delta[i] * triA(i, "kesehatan", P.air.kesehatan)) / 1e6;
      va[i] = tagihan[i] * tri(i, "vaUmum", vuL, vuB, vuH);
      kerja[i] = (va[i] * 1000) / Math.max(1e-9, tri(i, "prod", prL, prB, prH));
    }
    stVA = statusTerlemah("asumsi", prm.vaUmum.param.status);
    tambah("pendapatan_pdam", "ekonomi", "Tambahan tagihan air yang diterima PDAM (pendapatan perusahaan daerah, bukan kas daerah)", kosongNol ? null : angkaDari(tagihan, "rp", "Rp miliar/tahun", "asumsi", "tambahan sambungan × tagihan air per sambungan per tahun menurut templat (asumsi)"), kosongNol);
    tambah("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi ekonomi Kendal setiap tahun (PDRB)", sebabVA ? null : angkaDari(va, "rp", "Rp miliar/tahun", stVA, "tagihan air × bagian output yang menjadi nilai tambah (rata-rata seluruh sektor; belum memakai efek berantai)"), sebabVA);
    tambah("tenaga_kerja", "sosial", "Lapangan kerja tetap di pengelolaan air (PDAM dan pemasok)", sebabKerja ? null : angkaDari(kerja, "orang", "orang", stVA, "tambahan nilai tambah ÷ nilai tambah per pekerja rata-rata Kendal"), sebabKerja);
    tambah("warga_terlayani", "sosial", "Setara berapa warga yang kini mendapat air bersih perpipaan", kosongNol ? null : angkaDari(warga, "orang", "orang", "asumsi", "tambahan sambungan ÷ sambungan per orang menurut templat (asumsi)", " warga", ""), kosongNol);
    tambah("hemat_air_rumah_tangga", "sosial", "Penghematan biaya air rumah tangga (tak lagi membeli air kemasan atau menimba sendiri; tidak dijumlahkan dengan baris lain)", kosongNol ? null : angkaDari(hemat, "rp", "Rp miliar/tahun", "asumsi", "selisih biaya air alternatif dan tagihan air menurut templat; sudah dinilai pada kartu kelayakan dan bukan penerimaan daerah"), kosongNol);
    tambah("biaya_kesehatan_dicegah", "sosial", "Biaya kesehatan keluarga yang dicegah (diare dan penyakit terkait air; perkiraan sangat kasar)", kosongNol ? null : angkaDari(kesehatan, "rp", "Rp miliar/tahun", "asumsi", `tambahan sambungan × biaya kesehatan yang dicegah per sambungan (Rp${dkOrang(P.air.kesehatan.rendah)}–${dkOrang(P.air.kesehatan.tinggi)} ribu per tahun, asumsi tanpa data kasus)`), kosongNol);
    tambah("dividen_pdam", "fiskal", "Setoran laba (dividen) PDAM kepada daerah (bukan pajak)", null, "Tidak dihitung: setoran laba perusahaan daerah bukan pajak dan tidak dapat diperkirakan tanpa laporan keuangan PDAM; perlu data dari PDAM Kendal dan Badan Pengelolaan Keuangan dan Aset Daerah.");
  }

  // ---- (c) FISKAL: pajak dan retribusi DAERAH (rata-rata daerah, bukan tarif per objek) ----
  const pajak = arr(), retribusi = arr(), pad = arr();
  const [pjL, pjB, pjH] = siap("pajak") ? R("pajak") : [0, 0, 0], [rtL, rtB, rtH] = siap("retribusi") ? R("retribusi") : [0, 0, 0];
  for (let i = 0; i < n; i++) { pajak[i] = va[i] * tri(i, "pajak", pjL, pjB, pjH); retribusi[i] = va[i] * tri(i, "retribusi", rtL, rtB, rtH); pad[i] = pajak[i] + retribusi[i]; }
  const sebabPajak = sebabVA ?? sebabParam([prm.pajak], "tambahan pajak daerah");
  const labelPajak = t.id === "bandara" ? "Tambahan pajak daerah (pajak hotel, makanan-minuman, parkir, reklame, PBB, dan sejenisnya)"
    : t.id === "kawasan_industri" ? "Tambahan pajak daerah (PBB, pajak atas listrik dan jasa tertentu, reklame, dan sejenisnya)" : "Tambahan pajak daerah dari kegiatan ekonomi baru (PBB, parkir, makanan-minuman di sekitar, dan sejenisnya)";
  tambah("pajak_daerah", "fiskal", labelPajak, sebabPajak ? null : angkaDari(pajak, "rp", "Rp miliar/tahun", statusTerlemah(stVA, prm.pajak.param.status), "tambahan nilai tambah × rasio pajak daerah terhadap PDRB Kendal (rata-rata daerah, bukan tarif per objek pajak)"), sebabPajak);
  const sebabRetribusi = sebabVA ?? sebabParam([prm.retribusi], "tambahan retribusi daerah");
  tambah("retribusi_daerah", "fiskal", "Tambahan retribusi daerah", sebabRetribusi ? null : angkaDari(retribusi, "rp", "Rp miliar/tahun", statusTerlemah(stVA, prm.retribusi.param.status), "tambahan nilai tambah × rasio retribusi daerah terhadap PDRB Kendal"), sebabRetribusi);
  const sebabPad = sebabVA ?? sebabParam([prm.pajak, prm.retribusi], "tambahan penerimaan daerah");
  tambah("penerimaan_daerah", "fiskal", "Tambahan penerimaan daerah (pajak + retribusi)", sebabPad ? null : angkaDari(pad, "rp", "Rp miliar/tahun", statusTerlemah(stVA, prm.pajak.param.status, prm.retribusi.param.status), "pajak daerah + retribusi daerah (bukan pajak pusat seperti PPh atau PPN)"), sebabPad);
  if (!sebabVA && EKO.PDRB_KENDAL.status !== "belum_tersedia" && EKO.PDRB_KENDAL.nilai > 0) {
    const s = arr(); for (let i = 0; i < n; i++) s[i] = (100 * va[i]) / EKO.PDRB_KENDAL.nilai;
    tambah("setara_pdrb", "ekonomi", "Setara berapa persen PDRB Kendal", angkaDari(s, "persen", "%", statusTerlemah(stVA, EKO.PDRB_KENDAL.status), "tambahan nilai tambah ÷ PDRB Kendal tahun terbaru"), null);
  }
  if (!sebabPad && EKO.PAD_KENDAL.status !== "belum_tersedia" && EKO.PAD_KENDAL.nilai > 0) {
    const s = arr(); for (let i = 0; i < n; i++) s[i] = (100 * pad[i]) / EKO.PAD_KENDAL.nilai;
    tambah("setara_pad", "fiskal", "Setara berapa persen Pendapatan Asli Daerah Kendal", angkaDari(s, "persen", "%", statusTerlemah(stVA, EKO.PAD_KENDAL.status), "tambahan pajak dan retribusi ÷ Pendapatan Asli Daerah Kendal tahun terbaru"), null);
  }

  // urut permintaan → ekonomi → fiskal → sosial (stabil terhadap urutan penambahan)
  const URUT: Record<KelompokDampak, number> = { permintaan: 0, ekonomi: 1, fiskal: 2, sosial: 3 };
  const barisUrut = baris.map((b, i) => ({ b, i })).sort((x, y) => URUT[x.b.kelompok] - URUT[y.b.kelompok] || x.i - y.i).map(x => x.b);
  const b = (id: string) => barisUrut.find(x => x.id === id)?.angka ?? null;
  const rp50 = (id: string) => { const a = b(id); return a ? rpAwamUmum(a.p50) : null; };
  const hilangData = DAFTAR_PARAM.filter(u => !adaParam(u));
  const kons = b("konstruksi_belanja_lokal"), konsK = b("konstruksi_kerja");

  // ---- kesimpulan awam (maksimum 3 kalimat dan 60 kata; angka berasal dari baris) ----
  const kata = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;
  /** kandidat pertama yang tidak lebih dari 60 kata; bila tak ada, yang terpendek */
  const pilihPendek = (...kandidat: string[]): string => { const bersih = kandidat.map(s => s.replace(/\s+/g, " ").trim()).filter(s => s !== ""); return bersih.find(s => kata(s) <= 60) ?? [...bersih].sort((x, y) => kata(x) - kata(y))[0]; };
  const kurang = "Nilai tambah, lapangan kerja, dan pajak daerah belum dapat dihitung karena data daerah belum lengkap (lihat catatan).";
  const bagianNol = (ringkas: boolean): string => sebabNolMesin(ringkas);
  let kesimpulan: string;
  if (tanpaLokasi) kesimpulan = `Lokasi proyek ini berada di luar jangkauan penduduk Kendal yang tercatat, sehingga tidak ada dampak bagi daerah yang bisa dihitung. Pindahkan proyek mendekati permukiman agar ada warga yang terlayani.`;
  else if (tanpaTambahan) {
    const pot = b("potensi_bila_syarat");
    const s2 = bagianNol(true), s2Pot = pot ? `${s2.replace(/\.$/, "")}; bila syaratnya terpenuhi, potensinya ${pot.teks.replace(/ hanya bila.*$/, "")}.` : s2;
    const s3 = kons && konsK ? `Yang pasti didapat hanya manfaat pembangunan: sekitar ${rpAwamUmum(kons.p50)} belanja di Kendal dan kira-kira ${bulatAwam(konsK.p50)} orang-tahun kerja sementara.` : "";
    kesimpulan = pilihPendek(`Belum ada tambahan kegiatan ekonomi dari proyek ini. ${s2Pot} ${s3}`, `Belum ada tambahan kegiatan ekonomi dari proyek ini. ${s2} ${s3}`, `Belum ada tambahan kegiatan ekonomi dari proyek ini. ${s2}`);
  } else if (t.id === "kawasan_industri") {
    const ha = b("kavling_tambahan_bersih") ?? b("tambahan_terpakai")!, kerjaA = b("tenaga_kerja"), vaA = rp50("nilai_tambah"), padA = rp50("penerimaan_daerah");
    const k1 = `Bila terwujud, lahan kawasan yang terisi pabrik bertambah ${ha.teks}.`;
    const k2 = vaA && kerjaA ? `Ini menopang kira-kira ${bulatAwam(kerjaA.p50)} orang bekerja dan menambah ekonomi Kendal sekitar ${vaA} per tahun${padA ? `, serta pajak dan retribusi daerah sekitar ${padA} per tahun` : ""}.` : kurang;
    kesimpulan = pilihPendek(`${k1} ${k2} Angka ini perkiraan kasar dengan rata-rata daerah.`, `${k1} ${k2}`);
  } else if (t.id === "bandara") {
    const pax = b("tambahan_terpakai")!, bel = rp50("belanja_pengunjung"), vaA = rp50("nilai_tambah"), kerjaA = b("tenaga_kerja"), padA = rp50("penerimaan_daerah");
    const k1 = `Bila terwujud, bandara melayani tambahan ${pax.teks}.`;
    const k2 = bel && vaA && kerjaA ? `Pengunjung dari luar berbelanja sekitar ${bel} per tahun di Kendal, menambah ekonomi sekitar ${vaA} per tahun dan menopang kira-kira ${bulatAwam(kerjaA.p50)} orang bekerja${padA ? `; pajak dan retribusi daerah bertambah sekitar ${padA}` : ""}.` : kurang;
    kesimpulan = pilihPendek(`${k1} ${k2} Angka ini bergantung pada asumsi belanja pengunjung yang belum disurvei.`, `${k1} ${k2} Angka ini bergantung pada asumsi belanja pengunjung.`, `${k1} ${k2}`);
  } else if (t.id === "rumah_sakit") {
    const kun = b("tambahan_terpakai")!, warga = b("warga_terlayani"), kerjaA = b("tenaga_kerja"), vaA = rp50("nilai_tambah"), hem = rp50("biaya_berobat_dicegah");
    const k1 = `Bila terwujud, rumah sakit melayani tambahan ${kun.teks}${warga ? `, setara kebutuhan sekitar ${bulatAwam(warga.p50)} warga` : ""}.`;
    const k2 = kerjaA && vaA ? `Dibutuhkan kira-kira ${bulatAwam(kerjaA.p50)} pegawai tambahan dan ekonomi Kendal bertambah sekitar ${vaA} per tahun${hem ? `; warga menghemat biaya berobat sekitar ${hem} per tahun` : ""}.` : kurang;
    kesimpulan = pilihPendek(`${k1} ${k2} Dampak fiskalnya kecil dan sebagian besar dipakai kembali untuk operasi rumah sakit.`, `${k1} ${k2}`);
  } else if (t.id === "terminal_bus") {
    const pax = b("tambahan_terpakai")!, bus = b("bus_per_hari"), vaA = rp50("nilai_tambah"), kerjaA = b("tenaga_kerja"), padA = rp50("penerimaan_daerah"), hem = rp50("hemat_perjalanan");
    const k1 = `Bila terwujud, terminal melayani tambahan ${pax.teks}${bus ? `, setara sekitar ${bulatAwam(bus.p50)} bus per hari` : ""}.`;
    const k2 = vaA && kerjaA ? `Belanja penumpang di sekitar terminal menambah ekonomi Kendal sekitar ${vaA} per tahun dan menopang kira-kira ${bulatAwam(kerjaA.p50)} orang bekerja${padA ? `, dengan pajak dan retribusi daerah sekitar ${padA}` : ""}.` : kurang;
    const k3 = hem ? `Penumpang juga menghemat waktu dan biaya sekitar ${hem} per tahun.` : "";
    kesimpulan = pilihPendek(`${k1} ${k2} ${k3}`, `${k1} ${k2}`);
  } else if (t.id === "jalan_jembatan") {
    const mnt = b("waktu_hemat_per_kendaraan"), hem = rp50("hemat_perjalanan"), vaA = rp50("nilai_tambah"), padA = rp50("penerimaan_daerah");
    const adaMenit = !!mnt && mnt.p50 >= 0.3;
    const k1 = adaMenit ? `Bila terwujud, tiap kendaraan menghemat ${mnt!.teks} per perjalanan${hem ? `, dan seluruh pengguna menghemat waktu dan biaya sekitar ${hem} per tahun` : ""}.` : `Bila terwujud, seluruh pengguna jalan menghemat waktu dan biaya${hem ? ` sekitar ${hem} per tahun` : ""}, walau kecepatan rata-rata nyaris tidak berubah.`;
    const k2 = vaA ? `Penghematan yang dinikmati usaha menambah ekonomi Kendal sekitar ${vaA} per tahun${padA ? ` dan pajak serta retribusi daerah sekitar ${padA}` : ""}.` : kurang;
    kesimpulan = pilihPendek(`${k1} ${k2} Jalan tidak langsung menciptakan pekerjaan tetap; angka ini perkiraan kasar.`, `${k1} ${k2}`);
  } else {
    const sr = b("tambahan_terpakai")!, warga = b("warga_terlayani"), hem = rp50("hemat_air_rumah_tangga"), pdam = rp50("pendapatan_pdam"), padA = rp50("penerimaan_daerah");
    const k1 = `Bila terwujud, tambahan ${sr.teks} mendapat air bersih perpipaan${warga ? `, setara sekitar ${bulatAwam(warga.p50)} warga` : ""}.`;
    const k2 = `${hem ? `Rumah tangga menghemat biaya air sekitar ${hem} per tahun` : "Rumah tangga menghemat biaya air"}${pdam ? `, dan PDAM menerima tagihan sekitar ${pdam} per tahun` : ""}.`;
    const k3 = `Tagihan itu pendapatan PDAM, bukan kas daerah${padA ? `; pajak dan retribusi daerah bertambah sekitar ${padA}` : ""}.`;
    kesimpulan = pilihPendek(`${k1} ${k2} ${k3}`, `${k1} ${k2}`, k1);
  }

  // ---- catatan jujur (3–5 butir) ----
  const catatan: string[] = [];
  if (t.id === "kawasan_industri") catatan.push(
    `Lahan yang terisi dan jumlah pekerja per hektar diambil dari perbandingan nyata KEK Kendal; bagian lahan yang benar-benar tambahan (${pc(P.kawasan.bagianBaru)}) adalah asumsi dan perlu data dari Dinas Penanaman Modal dan PTSP Kendal.`,
    "Nilai tambah memakai rata-rata seluruh ekonomi Kendal per pekerja; belum menghitung efek berantai ke pemasok dan jasa, sehingga bisa lebih rendah atau lebih tinggi dari kenyataan.",
    "Pajak dan retribusi memakai rata-rata daerah terhadap PDRB, bukan tarif per pabrik; PBB, BPHTB atas jual-beli lahan (sekali), dan insentif KEK belum dirinci, perlu data dari Badan Pendapatan Daerah Kendal.");
  if (t.id === "bandara") catatan.push(
    "Belanja pengunjung adalah perkiraan kasar: bagian penumpang yang pengunjung dari luar, bagian yang benar-benar tambahan, dan belanja per kunjungan semuanya asumsi tanpa survei; perlu data dari Dinas Pariwisata Kendal, Dinas Perhubungan, dan pengelola bandara.",
    "Pendapatan bandara sendiri (tarif jasa kebandarudaraan, PNBP) dan pajak pusat (PPN, PPh) bukan penerimaan daerah dan tidak dihitung; pekerja di bandara sendiri juga belum dihitung (perlu data dari pengelola bandara).",
    "Pajak dan retribusi memakai rata-rata daerah terhadap PDRB; pajak hotel dan makan-minuman sebenarnya bergantung tarif dan jumlah usaha penerima belanja, perlu data dari Badan Pendapatan Daerah Kendal.");
  if (t.id === "rumah_sakit") catatan.push(
    "Pegawai dan belanja operasi mengikuti rasio biaya operasi templat (asumsi); jumlah dokter dan perawat sebenarnya perlu data dari dinas kesehatan atau RSUD.",
    "Pendapatan layanan rumah sakit (bila dikelola daerah) masuk kas BLUD dan dipakai langsung untuk operasi; itu bukan tambahan dana bebas daerah. Tarif dan klaim BPJS perlu data dari RSUD dan BPJS Kesehatan.",
    "Pajak daerah dari kegiatan baru dihitung dengan rata-rata daerah dan kemungkinan terlalu tinggi, sebab layanan kesehatan umumnya tidak dikenai pajak daerah; manfaat terbesar bagi warga (biaya berobat dicegah) bukan penerimaan daerah.");
  if (t.id === "terminal_bus") catatan.push(
    `Belanja penumpang di sekitar terminal, bagian yang benar-benar tambahan (${pc(P.terminal.bagianBaru)}), dan retribusi per penumpang adalah asumsi tanpa survei; perlu data dari Dinas Perhubungan dan Dinas Koperasi, UKM, dan Perdagangan Kendal.`,
    "Retribusi terminal masuk kas daerah hanya bila terminal dikelola daerah (terminal tipe C); terminal tipe A dan B dikelola pusat atau provinsi (menurut penyusun; perlu konfirmasi Dinas Perhubungan). Baris itu terpisah dari baris pajak dan retribusi rata-rata.",
    "Pegawai terminal sendiri dan usaha angkutan (bus, ojek) belum dihitung; penghematan waktu dan biaya penumpang sudah dinilai pada kartu kelayakan dan tidak dijumlahkan.");
  if (t.id === "jalan_jembatan") catatan.push(
    `Penghematan waktu dan biaya mengikuti kecepatan koridor menurut templat (asumsi); bagian yang dinikmati usaha (${pc(P.jalan.bagianUsaha)}) dihitung sebagai nilai tambah, sisanya waktu dan biaya pribadi warga yang tidak masuk PDRB.`,
    "Jalan tidak langsung menciptakan pekerjaan tetap; dampak pada usaha, nilai lahan, dan pekerjaan di sekitar ruas perlu studi wilayah dengan data dari Bappeda, Dinas PUPR, dan Dinas Perhubungan Kendal.",
    "Pajak dan retribusi memakai rata-rata daerah terhadap PDRB, bukan pajak atas objek tertentu; PBB atas kenaikan nilai lahan di sekitar jalan belum dihitung (perlu data dari Badan Pendapatan Daerah Kendal).");
  if (t.id === "air_bersih") catatan.push(
    "Tagihan air adalah pendapatan PDAM (perusahaan daerah), bukan kas daerah; setoran laba (dividen) bukan pajak dan tidak dapat diperkirakan tanpa laporan keuangan PDAM (perlu data dari PDAM Kendal dan Badan Pengelolaan Keuangan dan Aset Daerah).",
    `Biaya kesehatan yang dicegah (Rp${dkOrang(P.air.kesehatan.rendah)}–${dkOrang(P.air.kesehatan.tinggi)} ribu per sambungan per tahun) adalah asumsi tanpa data kasus; perlu data dari Dinas Kesehatan dan puskesmas Kendal. Penghematan biaya air rumah tangga sudah dinilai pada kartu kelayakan dan tidak dijumlahkan.`,
    "Nilai tambah memakai rata-rata seluruh sektor (bukan khusus air minum) tanpa efek berantai; pajak dan retribusi memakai rata-rata daerah terhadap PDRB.");
  catatan.push(hilangData.length
    ? `Data berikut belum tersedia sehingga barisnya kosong: ${[...new Set(hilangData.map(u => u.nama))].join(", ")} (perlu data dari ${[...new Set(hilangData.map(u => u.instansi))].join("; ")}).`
    : "Angka berlaku untuk tahun operasi penuh pada harga berlaku (baris pembangunan sekali selama konstruksi); tidak dikurangi biaya proyek dan tidak dijumlahkan dengan manfaat pengguna pada kartu kelayakan (agar tidak terhitung ganda).");

  const sumber = [
    ...(berbasisPenduduk ? ["Penduduk per desa: data BPS terolah pada dunia permainan (web/public/data/permainan/dunia-kendal.v1.json)"] : []),
    ...DAFTAR_PARAM.filter(adaParam).map(u => `${u.nama}: ${sumberAwam(u.param.sumber)}`),
    `Kapasitas, kebutuhan, dan koefisien rantai ${profil.nama}: templat proyek (${sumberAwam(t.sumber)})`,
    "Bagian yang benar-benar tambahan, belanja pengunjung, bagian belanja pembangunan di Kendal, dan tarif layanan: asumsi penyusun (alasan pada catatan dan pada tiap baris)",
  ];
  return {
    jenis: "umum", judul: "Dampak bagi Kendal bila proyek ini terwujud", periode: `per tahun, setelah beroperasi penuh (${tahunTeks}), harga berlaku; baris pembangunan berlaku sekali selama konstruksi`,
    baris: barisUrut, kesimpulan, catatan: catatan.slice(0, 5), sumber: [...new Set(sumber)],
  };
}
