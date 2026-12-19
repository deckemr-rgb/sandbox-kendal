// Dampak bagi daerah untuk proyek KOMERSIAL: templat "pasar_rakyat" dan "pusat_perbelanjaan" (mal). Murni, deterministik (benih tetap), ringan (≈ beberapa milidetik).
// Kontrak tipe: saran-dampak-tipe.ts. Parameter ekonomi daerah (belanja per kapita, rasio pajak, dst.) dibaca dari parameter-ekonomi-daerah.ts; yang berstatus "belum_tersedia" TIDAK dikarang:
// barisnya berisi angka null dan sebabKosong ("perlu data dari <instansi>"). Besaran lokal modul ini (pangsa belanja di jenis tempat, bagian berpindah, limpahan, margin usaha) berstatus "asumsi" dengan rentang lebar.
//
// RANTAI (satu baris dampak per langkah; semua per tahun setelah beroperasi penuh, harga berlaku):
//   penduduk di jangkauan P  →  belanja ritel warga M = P × pengeluaran per orang × bagian belanja ritel
//   tambahan kapasitas yang benar-benar terpakai Δ (mesin simulasi proyek umum: min(permintaan, kapasitas) dengan − tanpa proyek)  →  bagian kebutuhan warga yang dipenuhi proyek c = Δ ÷ permintaan
//   perputaran transaksi di proyek = M × pangsa belanja yang berlangsung di jenis tempat ini (asumsi) × c
//   dikurangi bagian yang hanya berpindah dari toko/pasar lain (kanibalisasi, asumsi)  →  tambahan sungguhan bagi daerah
//   + limpahan ke usaha sekitar (UMKM, kuliner, parkir; asumsi)  →  nilai tambah (PDRB) = omzet tambahan × margin usaha × pengganda lokal × bagian nilai tambah
//   → tenaga kerja = nilai tambah ÷ nilai tambah per pekerja;  pajak dan retribusi daerah = nilai tambah × rasio terhadap PDRB.
// Tidak menghitung ganda: bagian yang hanya berpindah dipisahkan sebelum PDRB, pajak, dan tenaga kerja dihitung dari omzet TAMBAHAN saja.
import type { Scenario, Status } from "./jenis.ts";
import type { Konteks } from "./simulasi.ts";
import type { Ambil } from "./proyek-umum.ts";
import type { MasukanSistem, ProyekUmum, SkenarioPermintaan, TemplatProyek } from "./dampak-tipe.ts";
import type { AngkaPerkiraan, BarisDampakDaerah, DampakDaerah, KelompokDampak } from "./saran-dampak-tipe.ts";
import { keProyekUmum } from "./konversi.ts";
import { masukanProyek } from "./hasil-sistem.ts";
import { hash01, segitiga } from "./ketidakpastian.ts";
import { kelompokkanSistem, operasiMulai, pendudukDalamArea, simulasiSistem, statusTerlemah } from "./proyek-umum.ts";
import { templatDariUmum } from "./templat-proyek.ts";
import { ASSUMPTIONS } from "./parameter.ts";
import { dk, dkGrup, dkOrang } from "./rumus.ts";
import * as EKO from "./parameter-ekonomi-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";

export const SAMPEL_DAMPAK_KOMERSIAL = 400;
export const BENIH_DAMPAK_KOMERSIAL = 20261213;
/** jangkauan penduduk digeser menurut asumsi: waktu tempuh × 0,75 (rendah) dan × 1,3 (tinggi); kernel jarak adalah asumsi, bukan data komuter */
export const FAKTOR_JANGKAUAN = { rendah: 0.75, tinggi: 1.3 } as const;

// ───────────────────────── besaran lokal modul (asumsi berlabel) ─────────────────────────
interface Asumsi { rendah: number; dasar: number; tinggi: number; alasan: string }
const A = (rendah: number, dasar: number, tinggi: number, alasan: string): Asumsi => ({ rendah, dasar, tinggi, alasan });

interface Profil {
  templatId: string;
  /** "pasar rakyat" | "mal" */ nama: string;
  /** satuan angka tambahan terpakai */ satuan: string; satuanLabel: string; labelTambahan: string; labelKebutuhan: string;
  /** bagian belanja ritel warga di jangkauan yang berlangsung di jenis tempat ini */ pangsaJenis: Asumsi;
  /** bagian perputaran proyek yang hanya berpindah dari toko/pasar/pedagang lain di Kendal */ berpindah: Asumsi;
  /** perputaran tambahan di usaha sekitar (UMKM, kuliner, parkir) per rupiah perputaran tambahan di proyek */ limpahan: Asumsi;
  /** bagian omzet yang tinggal sebagai pendapatan kotor pelaku usaha setelah membeli barang dagangan */ margin: Asumsi;
  /** kalimat awam tentang usaha sekitar */ sekitarContoh: string;
}
export const PROFIL_KOMERSIAL: Record<string, Profil> = {
  pasar_rakyat: {
    templatId: "pasar_rakyat", nama: "pasar rakyat", satuan: "lapak", satuanLabel: "lapak", labelTambahan: "Tambahan lapak yang benar-benar terpakai", labelKebutuhan: "kebutuhan lapak warga di jangkauan",
    pangsaJenis: A(0.10, 0.22, 0.40, "Bagian belanja ritel warga yang berlangsung di pasar rakyat (sisanya warung, minimarket, supermarket, belanja daring); tidak ada survei belanja warga Kendal. Perlu data dari Dinas Perindustrian dan Perdagangan Kendal."),
    berpindah: A(0.40, 0.65, 0.85, "Lapak tambahan sebagian besar menarik pedagang dan pembeli dari pasar, warung, dan pedagang pinggir jalan di sekitar; tidak ada data perpindahan setempat."),
    limpahan: A(0.10, 0.25, 0.50, "Warung, jasa angkut, dan parkir di sekitar pasar ikut ramai; besarnya asumsi."),
    margin: A(0.10, 0.18, 0.30, "Bagian omzet yang tinggal sebagai pendapatan kotor pedagang setelah membeli barang dagangan (selisih harga jual dan harga beli); sisanya kembali ke pemasok barang yang sebagian besar di luar Kendal."),
    sekitarContoh: "warung, jasa angkut, dan parkir",
  },
  pusat_perbelanjaan: {
    templatId: "pusat_perbelanjaan", nama: "mal", satuan: "m²", satuanLabel: "m² luas sewa", labelTambahan: "Tambahan luas sewa yang benar-benar terisi", labelKebutuhan: "kebutuhan luas sewa warga di jangkauan",
    pangsaJenis: A(0.04, 0.10, 0.20, "Bagian belanja ritel warga yang berlangsung di pusat perbelanjaan modern (sisanya pasar, warung, minimarket, belanja daring); tidak ada survei belanja warga Kendal. Perlu data dari Dinas Perindustrian dan Perdagangan Kendal."),
    berpindah: A(0.30, 0.50, 0.75, "Mal baru menarik sebagian belanja dari toko dan pasar yang sudah ada di Kendal, dan sebagian dari belanja yang tadinya keluar daerah (Semarang) atau daring; pembagian ini asumsi, tanpa survei belanja warga."),
    limpahan: A(0.05, 0.15, 0.35, "Kuliner, UMKM, parkir, dan ojek di sekitar mal ikut ramai; mal cenderung menyerap belanja di dalamnya sendiri, jadi besarnya kecil dan asumsi."),
    margin: A(0.15, 0.25, 0.35, "Bagian omzet yang tinggal sebagai pendapatan kotor penyewa setelah membeli barang dagangan; restoran dan jasa memiliki bagian lebih besar, toko serba ada lebih kecil. Asumsi campuran."),
    sekitarContoh: "kuliner, UMKM, dan parkir",
  },
};

// ───────────────────────── pembantu angka dan teks ─────────────────────────
/** bulatkan ke `d` angka bermakna (bawaan 2: 144 → 140; 3,44 → 3,4) */
const bulat = (x: number, d = 2): number => { if (!(x > 0)) return 0; const e = Math.pow(10, Math.floor(Math.log10(x)) - (d - 1)); return Math.round(x / e) * e; };
/** jumlah desimal agar `d` angka bermakna tertampil untuk nilai x > 0 */
const desimalUntuk = (x: number, d: number): number => Math.max(0, d - (Math.floor(Math.log10(x)) + 1));
/** angka awam dengan `d` angka bermakna dan koma desimal Indonesia (pemisah ribuan titik) */
const sig = (x: number, d = 2): string => { const v = bulat(x, d); return v > 0 ? dkGrup(v, desimalUntuk(v, d)) : "0"; };
/** rupiah awam dari nilai dalam miliar: "Rp140 miliar", "Rp3,4 miliar", "Rp700 juta", "Rp400 ribu", "Rp1,2 triliun" */
function rpParts(miliar: number, d = 2): { angka: string; unit: "triliun" | "miliar" | "juta" | "ribu" | "" } {
  const x = bulat(Math.abs(miliar), d);
  if (x === 0) return { angka: "0", unit: "" };
  if (x >= 1000) return { angka: sig(x / 1000, d), unit: "triliun" };
  if (x >= 1) return { angka: sig(x, d), unit: "miliar" };
  if (x >= 0.001) return { angka: sig(x * 1000, d), unit: "juta" };
  return { angka: sig(x * 1_000_000, d), unit: "ribu" };
}
export function rpAwam(miliar: number, d = 2): string {
  if (Math.abs(miliar) > 0 && Math.abs(miliar) < 0.00001) return "kurang dari Rp10 ribu";
  const r = rpParts(miliar, d); return r.unit ? `Rp${r.angka} ${r.unit}` : "Rp0";
}
function rentangRp(a: number, b: number, d = 2): string {
  const x = rpParts(a, d), y = rpParts(b, d);
  if (x.unit === y.unit && x.unit && a >= 0.00001) return `Rp${x.angka}–${y.angka} ${x.unit}`;
  return `${rpAwam(a, d)} sampai ${rpAwam(b, d)}`;
}
const bulatAwam = (x: number, d = 2) => dkOrang(bulat(x, d));
const persenAwam = (x: number, d = 2) => (x > 0 ? sig(x, d) : "0");

type JenisAngka = "rp" | "orang" | "persen" | "unit";
function persentil(arr: Float64Array, q: number): number {
  const a = Array.from(arr).sort((x, y) => x - y), n = a.length;
  if (n === 0) return 0;
  const pos = q * (n - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
/** Angka berentang (kemungkinan rendah, tengah, tinggi) dan teks awamnya; angka bermakna ditambah bila pembulatan menyatukan batas rentang. */
function angkaDari(arr: Float64Array, jenis: JenisAngka, satuan: string, status: Status, cara: string, akhiranUnit = ""): AngkaPerkiraan {
  let p10 = persentil(arr, 0.1); const p50 = persentil(arr, 0.5); let p90 = persentil(arr, 0.9);
  const tunggal = p90 - p10 <= 1e-9 * Math.max(1, Math.abs(p50));
  if (tunggal) { p10 = p50; p90 = p50; }
  let d = 2;
  while (!tunggal && bulat(p10, d) === bulat(p90, d) && d < 9) d++;
  let teks: string;
  if (jenis === "rp") teks = `sekitar ${rpAwam(p50, d)} per tahun${tunggal ? "" : ` (kemungkinan ${rentangRp(p10, p90, d)})`}`;
  else if (jenis === "persen") teks = `sekitar ${persenAwam(p50, d)}%${tunggal ? "" : ` (kemungkinan ${persenAwam(p10, d)}–${persenAwam(p90, d)}%)`}`;
  else teks = `sekitar ${bulatAwam(p50, d)}${akhiranUnit || (jenis === "orang" ? " orang" : "")}${tunggal ? "" : ` (kemungkinan ${bulatAwam(p10, d)}–${bulatAwam(p90, d)})`}`;
  return { p10, p50, p90, satuan, teks, status, cara };
}

// ───────────────────────── parameter ekonomi daerah (aman terhadap "belum_tersedia") ─────────────────────────
interface PemakaianParam { kunci: string; param: ParamDaerah; nama: string; instansi: string; wajibPositif: boolean }
const DAFTAR_PARAM: PemakaianParam[] = [
  { kunci: "B", param: EKO.BELANJA_PER_KAPITA_TAHUN, nama: "pengeluaran per orang per tahun", instansi: "BPS Kabupaten Kendal (Susenas)", wajibPositif: true },
  { kunci: "r", param: EKO.PANGSA_BELANJA_RITEL, nama: "bagian pengeluaran yang dibelanjakan di toko dan pasar", instansi: "BPS Kabupaten Kendal (Susenas)", wajibPositif: true },
  { kunci: "pg", param: EKO.PENGGANDA_OUTPUT_RITEL, nama: "pengganda ekonomi lokal sektor perdagangan", instansi: "BPS (tabel input-output Jawa Tengah)", wajibPositif: true },
  { kunci: "va", param: EKO.RASIO_NILAI_TAMBAH_OUTPUT_RITEL, nama: "bagian output perdagangan yang menjadi nilai tambah", instansi: "BPS (tabel input-output Jawa Tengah)", wajibPositif: true },
  { kunci: "prod", param: EKO.PDRB_PER_PEKERJA_RITEL, nama: "nilai tambah per pekerja di perdagangan", instansi: "BPS Kabupaten Kendal (PDRB sektoral dan Sakernas)", wajibPositif: true },
  { kunci: "marjin", param: EKO.MARJIN_PERDAGANGAN_RITEL, nama: "margin kotor ritel (bagian penjualan yang menjadi pendapatan pedagang)", instansi: "BPS Kabupaten Kendal (Survei Tahunan Perdagangan)", wajibPositif: true },
  { kunci: "pajak", param: EKO.RASIO_PAJAK_DAERAH_PDRB, nama: "rasio pajak daerah terhadap PDRB", instansi: "Badan Pendapatan Daerah Kendal (realisasi pajak) dan BPS (PDRB)", wajibPositif: false },
  { kunci: "retribusi", param: EKO.RASIO_RETRIBUSI_PDRB, nama: "rasio retribusi daerah terhadap PDRB", instansi: "Badan Pengelolaan Keuangan dan Aset Daerah Kendal (realisasi retribusi) dan BPS (PDRB)", wajibPositif: false },
];
const adaParam = (u: PemakaianParam): boolean => u.param.status !== "belum_tersedia" && Number.isFinite(u.param.nilai) && (u.param.nilai > 0 || (!u.wajibPositif && u.param.nilai >= 0));
/** nilai pecahan: satuan berpersen dibagi 100 */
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
interface HasilKapasitas {
  /** tahun operasi penuh dan indeksnya sejak tahun awal */ tahunPenuh: number; idx: number;
  /** penduduk dalam jangkauan (kernel waktu tempuh) pada tahun penuh: rendah, dasar, tinggi menurut jangkauan ±; null bila template tak berbasis penduduk */ penduduk: [number, number, number] | null;
  /** permintaan (satuan layanan) pada tahun penuh: rendah, dasar, tinggi */ D: [number, number, number];
  /** kapasitas sistem dengan proyek: rendah, dasar, tinggi (menurut koefisien efek aksi) */ Cd: [number, number, number];
  /** kapasitas sistem tanpa proyek ini */ Ct: number;
  tsTanpa: string; tsDengan: string; labelTanpa: string; labelDengan: string; labelSasaran: string;
}
const ambilBingkai = (s: SkenarioPermintaan): Ambil => (k, nb) => (k.startsWith("permintaan:") || k.includes(":efek:") ? nb.rentang[s] : nb.rentang.dasar);
const urut3 = (a: number, b: number, c: number): [number, number, number] => { const lo = Math.min(a, b, c), hi = Math.max(a, b, c); return [lo, Math.min(hi, Math.max(lo, b)), hi]; };

function jalankanMesin(ctx: Konteks, scn: Pick<Scenario, "tahunAwal" | "horizon">, t: TemplatProyek, grup: ProyekUmum[], ini: ProyekUmum): HasilKapasitas {
  const tahunPenuh = operasiMulai(ini) + Math.max(0, t.waktu.rampaTahun);
  const idx = Math.max(0, Math.min(60, tahunPenuh - scn.tahunAwal));
  const dasar = { tahunAwal: scn.tahunAwal, horizon: idx + 1, skenario: "dasar" as const };
  const susunan = [ini, ...grup.filter(x => x.id !== ini.id)];
  const m: MasukanSistem = masukanProyek(ctx.world, t, susunan, dasar, ctx.asumsi);
  const tanpaIni = susunan.slice(1);
  const rendah = simulasiSistem(t, susunan, m, ambilBingkai("rendah"))[idx], ba = simulasiSistem(t, susunan, m, ambilBingkai("dasar"))[idx], tinggi = simulasiSistem(t, susunan, m, ambilBingkai("tinggi"))[idx];
  const tanpa = simulasiSistem(t, tanpaIni, m, ambilBingkai("dasar"))[idx];
  let penduduk: [number, number, number] | null = null;
  const a = t.permintaan.areaLayanan;
  if (a && t.permintaan.layananPerOrang && m.pendudukArea !== undefined) {
    const f = m.faktorPendudukArea?.[idx] ?? 1;
    const v = ASSUMPTIONS.kecepatanKmJam[a.moda], w = ASSUMPTIONS.waktuAksesMenit[a.moda], k = ASSUMPTIONS.kelokan;
    const pada = (menit: number) => pendudukDalamArea(ctx.world.zones, ini.lon, ini.lat, menit, v, k, w) * f;
    penduduk = urut3(pada(a.menit * FAKTOR_JANGKAUAN.rendah), m.pendudukArea * f, pada(a.menit * FAKTOR_JANGKAUAN.tinggi));
  }
  const label = (id: string) => t.tahap.find(h => h.id === id)?.label ?? id;
  const aksi = t.aksi.find(x => x.id === ini.aksiId);
  return {
    tahunPenuh, idx, penduduk,
    D: urut3(rendah.permintaan, ba.permintaan, tinggi.permintaan), Cd: urut3(rendah.kapasitasSistem, ba.kapasitasSistem, tinggi.kapasitasSistem), Ct: tanpa.kapasitasSistem,
    tsTanpa: tanpa.titikSempit, tsDengan: ba.titikSempit, labelTanpa: label(tanpa.titikSempit), labelDengan: label(ba.titikSempit), labelSasaran: label(aksi?.tahapSasaran ?? tanpa.titikSempit),
  };
}

// ───────────────────────── fungsi utama ─────────────────────────
export function dampakDaerahKomersial(ctx: Konteks, scn: Scenario, proyekId: string): DampakDaerah | null {
  const p = scn.proyek.find(x => x.id === proyekId);
  if (!p || p.jenis !== "logistik" || !p.umum) return null;
  const profil = PROFIL_KOMERSIAL[p.umum.templatId];
  const t = templatDariUmum(p.umum);
  const ini = keProyekUmum(p);
  if (!profil || !t || !ini || t.id !== profil.templatId) return null;
  const semua = scn.proyek.map(keProyekUmum).filter((x): x is ProyekUmum => x !== null);
  const grup = kelompokkanSistem(semua).find(g => g.proyek.some(x => x.id === ini.id))?.proyek ?? [ini];
  const mesin = jalankanMesin(ctx, scn, t, grup, ini);
  const area = t.permintaan.areaLayanan, moda = area?.moda ?? "motor", menit = area?.menit ?? 30;
  const prm = Object.fromEntries(DAFTAR_PARAM.map(u => [u.kunci, u])) as Record<string, PemakaianParam>;
  const R = (k: string): [number, number, number] => rentangParam(prm[k]);

  // ---- Monte Carlo ringan (n = 400, benih tetap, satu rangkaian bilangan acak untuk semua baris) ----
  const n = SAMPEL_DAMPAK_KOMERSIAL;
  const seri = Object.fromEntries(["penduduk", "belanja", "tambahan", "pangsa", "omzet", "berpindah", "bersih", "sekitar", "va", "kerja", "pajak", "retribusi", "pad"].map(k => [k, new Float64Array(n)])) as Record<string, Float64Array>;
  const siap = (...kunci: string[]) => kunci.every(k => adaParam(prm[k]));
  const adaPenduduk = mesin.penduduk !== null && mesin.penduduk[1] > 0;
  const [Plo, Pba, Phi] = mesin.penduduk ?? [0, 0, 0];
  const [Dlo, Dba, Dhi] = mesin.D, [Cl, Cb, Ch] = mesin.Cd;
  const tri = (i: number, kunci: string, a: number, c: number, b: number): number => (b > a ? segitiga(hash01(BENIH_DAMPAK_KOMERSIAL, i, kunci), a, Math.min(b, Math.max(a, c)), b) : a);
  const Br = siap("B") ? R("B") : [0, 0, 0], rr = siap("r") ? R("r") : [0, 0, 0], pgr = siap("pg") ? R("pg") : [0, 0, 0], var_ = siap("va") ? R("va") : [0, 0, 0];
  const prr = siap("prod") ? R("prod") : [1, 1, 1], pjr = siap("pajak") ? R("pajak") : [0, 0, 0], rtr = siap("retribusi") ? R("retribusi") : [0, 0, 0];
  // margin usaha: parameter bersama bila tersedia; bila belum, asumsi lokal modul ini (berlabel, rentang lebar)
  const marjinBersama = siap("marjin"), mgr: [number, number, number] = marjinBersama ? R("marjin") : [profil.margin.rendah, profil.margin.dasar, profil.margin.tinggi];
  const pj = profil;
  for (let i = 0; i < n; i++) {
    const Ps = adaPenduduk ? tri(i, "jangkauan", Plo, Pba, Phi) : 0;
    const f = Pba > 0 ? Ps / Pba : 1;
    const Dd = tri(i, "permintaan", Dlo, Dba, Dhi) * f, Cd = tri(i, "kapasitas", Cl, Cb, Ch);
    const delta = Math.max(0, Math.min(Dd, Cd) - Math.min(Dd, mesin.Ct)), c = Dd > 0 ? delta / Dd : 0;
    const s = tri(i, "pangsaJenis", pj.pangsaJenis.rendah, pj.pangsaJenis.dasar, pj.pangsaJenis.tinggi);
    const B = tri(i, "B", Br[0], Br[1], Br[2]), r = tri(i, "r", rr[0], rr[1], rr[2]);
    const M = (Ps * B * r) / 1000; // orang × Rp juta → Rp juta; ÷ 1000 → Rp miliar
    const omzet = M * s * c, k = tri(i, "berpindah", pj.berpindah.rendah, pj.berpindah.dasar, pj.berpindah.tinggi);
    const berpindah = omzet * k, bersih = omzet - berpindah;
    const sekitar = bersih * tri(i, "limpahan", pj.limpahan.rendah, pj.limpahan.dasar, pj.limpahan.tinggi);
    const va = (bersih + sekitar) * tri(i, "margin", mgr[0], mgr[1], mgr[2]) * tri(i, "pg", pgr[0], pgr[1], pgr[2]) * tri(i, "va", var_[0], var_[1], var_[2]);
    const prod = tri(i, "prod", prr[0], prr[1], prr[2]);
    const pajak = va * tri(i, "pajak", pjr[0], pjr[1], pjr[2]), retribusi = va * tri(i, "retribusi", rtr[0], rtr[1], rtr[2]);
    seri.penduduk[i] = Ps; seri.belanja[i] = M; seri.tambahan[i] = delta; seri.pangsa[i] = 100 * s * c; seri.omzet[i] = omzet; seri.berpindah[i] = berpindah; seri.bersih[i] = bersih; seri.sekitar[i] = sekitar;
    seri.va[i] = va; seri.kerja[i] = prod > 0 ? (va * 1000) / prod : 0; seri.pajak[i] = pajak; seri.retribusi[i] = retribusi; seri.pad[i] = pajak + retribusi;
  }

  // ---- baris dampak ----
  const baris: BarisDampakDaerah[] = [];
  const tambah = (id: string, kelompok: KelompokDampak, label: string, angka: AngkaPerkiraan | null, sebabKosong: string | null) => baris.push({ id, kelompok, label, angka, sebabKosong: angka ? null : (sebabKosong ?? "Belum dapat dihitung.") });
  const stP = (...k: string[]): Status => statusTerlemah(...k.map(x => prm[x].param.status));
  const caraPenduduk = `jumlah penduduk tiap desa (data BPS) × bobot jarak tempuh dari lokasi proyek (makin jauh makin kecil, nol di luar ±${dk(menit, 0)} menit naik ${moda}); rentang dari jangkauan yang ±25–30% lebih sempit atau lebih luas`;
  const sebabTanpaPenduduk = "Tidak ada penduduk Kendal dalam jangkauan lokasi proyek ini (di luar wilayah data), jadi perputaran dan dampak turunannya tidak dapat dihitung.";

  if (adaPenduduk) tambah("penduduk_jangkauan", "permintaan", `Penduduk dalam jangkauan ${profil.nama} (±${dk(menit, 0)} menit naik ${moda})`, angkaDari(seri.penduduk, "orang", "orang", "diestimasi", caraPenduduk), null);
  else tambah("penduduk_jangkauan", "permintaan", `Penduduk dalam jangkauan ${profil.nama}`, null, sebabTanpaPenduduk);

  // belanja ritel warga (butuh B dan r)
  const sebabBelanja = !adaPenduduk ? sebabTanpaPenduduk : sebabParam([prm.B, prm.r], "belanja ritel warga");
  tambah("belanja_ritel_jangkauan", "permintaan", "Belanja ritel seluruh warga di jangkauan (di semua toko dan pasar)",
    sebabBelanja ? null : angkaDari(seri.belanja, "rp", "Rp miliar/tahun", stP("B", "r"), "penduduk di jangkauan × pengeluaran per orang per tahun × bagian pengeluaran yang dibelanjakan di toko dan pasar"), sebabBelanja);

  // tambahan kapasitas yang benar-benar terpakai (mesin simulasi) dan sebab bila nol
  const deltaP50 = persentil(seri.tambahan, 0.5), deltaP90 = persentil(seri.tambahan, 0.9), tanpaTambahan = !(deltaP50 > 1e-9);
  const kecil = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);
  const sebabNolMesin = (): { sebab: string; saran: string } => {
    if (Cb <= mesin.Ct * (1 + 1e-9)) {
      const pembatas = kecil(mesin.labelTanpa), saranNaik = `Agar ada tambahan perputaran transaksi, nilai tambah, lapangan kerja, dan pajak daerah, naikkan lebih dulu ${pembatas}.`;
      return mesin.tsTanpa === mesin.tsDengan && mesin.labelSasaran !== mesin.labelTanpa
        ? { sebab: `Proyek ini menambah ${kecil(mesin.labelSasaran)}, tetapi yang membatasi ${profil.nama} adalah ${pembatas}; selama itu belum dinaikkan, tambahan ini belum terpakai dan belum ada tambahan kegiatan ekonomi.`, saran: saranNaik }
        : { sebab: `Proyek ini tidak menaikkan kapasitas efektif ${profil.nama}; yang membatasi tetap ${pembatas}.`, saran: saranNaik };
    }
    return {
      sebab: `Kapasitas ${profil.nama} di jangkauan ini sudah cukup menampung ${profil.labelKebutuhan} (sekitar ${bulatAwam(Dba)} ${profil.satuan}), sehingga tambahan dari proyek ini umumnya belum terisi${deltaP90 > 1e-9 ? " (hanya pada sebagian kecil kemungkinan ada yang terisi)" : ""} dan tidak menambah kegiatan ekonomi.`,
      saran: "Dampak baru muncul bila proyek ditempatkan di lokasi dengan penduduk jangkauan yang lebih padat atau bila kebutuhan warga bertambah.",
    };
  };
  const caraTambahan = `lebih banyak ${profil.satuanLabel} yang terpakai dengan proyek dibanding tanpa proyek (mesin simulasi proyek: yang terpakai paling banyak sebesar kebutuhan warga di jangkauan dan kapasitas bagian yang paling sempit)`;
  const angkaTambahan = angkaDari(seri.tambahan, "unit", profil.satuan, "asumsi", caraTambahan, ` ${profil.satuan}`);
  if (!(angkaTambahan.p50 > 1e-9)) angkaTambahan.teks = angkaTambahan.p90 > 1e-9
    ? `belum ada tambahan yang terpakai (kemungkinan 0–${bulatAwam(angkaTambahan.p90)} ${profil.satuan}; angka di atas nol hanya pada sebagian kecil kemungkinan)`
    : `belum ada tambahan yang terpakai (0 ${profil.satuan})`;
  tambah("tambahan_terpakai", "permintaan", profil.labelTambahan, angkaTambahan, null);

  const kosongNol = tanpaTambahan ? sebabNolMesin().sebab : null;
  const kosongNolPendek = tanpaTambahan ? "Belum ada tambahan kegiatan ekonomi dari proyek ini (lihat alasan pada baris tambahan di atas), jadi tidak ada angka untuk dihitung." : null;
  const gagal = (perlu: PemakaianParam[], hal: string): string | null => kosongNolPendek ?? (!adaPenduduk ? sebabTanpaPenduduk : sebabParam(perlu, hal));
  const biasa = [prm.B, prm.r];
  const sebabOmzet = gagal(biasa, "perputaran transaksi");
  const caraPangsa = `bagian belanja ritel warga yang berlangsung di ${profil.nama} (asumsi) × bagian ${profil.labelKebutuhan} yang dipenuhi tambahan dari proyek ini (mesin simulasi)`;
  tambah("pangsa_proyek", "permintaan", `Bagian belanja ritel warga yang jatuh ke proyek ini`, kosongNol ? null : angkaDari(seri.pangsa, "persen", "%", "asumsi", caraPangsa), kosongNol);
  tambah("perputaran_proyek", "permintaan", `Potensi perputaran transaksi di dalam ${profil.nama} ini`, sebabOmzet ? null : angkaDari(seri.omzet, "rp", "Rp miliar/tahun", "asumsi", "belanja ritel warga di jangkauan × bagian yang jatuh ke proyek"), sebabOmzet);
  tambah("perputaran_berpindah", "ekonomi", "Bagian perputaran yang hanya berpindah dari toko dan pasar lain di Kendal", sebabOmzet ? null : angkaDari(seri.berpindah, "rp", "Rp miliar/tahun", "asumsi", "perputaran di proyek × bagian yang hanya berpindah dari toko, pasar, dan pedagang lain (asumsi); tidak dihitung sebagai tambahan bagi daerah"), sebabOmzet);
  tambah("perputaran_tambahan", "ekonomi", "Perputaran yang benar-benar tambahan bagi Kendal", sebabOmzet ? null : angkaDari(seri.bersih, "rp", "Rp miliar/tahun", "asumsi", "perputaran di proyek − bagian yang hanya berpindah (termasuk belanja yang tadinya dilakukan di luar daerah atau daring)"), sebabOmzet);
  tambah("perputaran_sekitar", "ekonomi", `Perputaran tambahan di usaha sekitar (${profil.sekitarContoh})`, sebabOmzet ? null : angkaDari(seri.sekitar, "rp", "Rp miliar/tahun", "asumsi", "perputaran tambahan di proyek × limpahan ke usaha sekitar (asumsi)"), sebabOmzet);
  const sebabVA = gagal([...biasa, prm.pg, prm.va], "tambahan nilai tambah (PDRB)");
  tambah("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi ekonomi Kendal (PDRB)", sebabVA ? null : angkaDari(seri.va, "rp", "Rp miliar/tahun", "asumsi", "(perputaran tambahan + perputaran di usaha sekitar) × margin usaha (asumsi) × pengganda ekonomi lokal (hanya pada margin, bukan pada seluruh perputaran) × bagian output perdagangan yang menjadi nilai tambah"), sebabVA);
  const sebabKerja = gagal([...biasa, prm.pg, prm.va, prm.prod], "lapangan kerja");
  tambah("tenaga_kerja", "sosial", "Lapangan kerja tambahan yang ditopang (di proyek dan usaha sekitar, tanpa yang hanya berpindah)", sebabKerja ? null : angkaDari(seri.kerja, "orang", "orang", "asumsi", "tambahan nilai tambah ÷ nilai tambah per pekerja di sektor perdagangan Kendal (hanya dari perputaran yang benar-benar tambahan)"), sebabKerja);
  const sebabPajak = gagal([...biasa, prm.pg, prm.va, prm.pajak], "tambahan pajak daerah");
  tambah("pajak_daerah", "fiskal", "Tambahan pajak daerah (pajak makanan-minuman, parkir, hiburan, reklame, PBB, dan sejenisnya)", sebabPajak ? null : angkaDari(seri.pajak, "rp", "Rp miliar/tahun", "asumsi", "tambahan nilai tambah × rasio pajak daerah terhadap PDRB Kendal (rata-rata daerah, bukan tarif per objek pajak)"), sebabPajak);
  const sebabRetribusi = gagal([...biasa, prm.pg, prm.va, prm.retribusi], "tambahan retribusi daerah");
  tambah("retribusi_daerah", "fiskal", "Tambahan retribusi daerah", sebabRetribusi ? null : angkaDari(seri.retribusi, "rp", "Rp miliar/tahun", "asumsi", "tambahan nilai tambah × rasio retribusi daerah terhadap PDRB Kendal"), sebabRetribusi);
  const sebabPad = gagal([...biasa, prm.pg, prm.va, prm.pajak, prm.retribusi], "tambahan penerimaan daerah");
  tambah("penerimaan_daerah", "fiskal", "Tambahan penerimaan daerah (pajak + retribusi)", sebabPad ? null : angkaDari(seri.pad, "rp", "Rp miliar/tahun", "asumsi", "pajak daerah + retribusi daerah"), sebabPad);
  // konteks (hanya bila data tersedia): setara berapa persen PDRB dan PAD Kendal
  if (!sebabVA && EKO.PDRB_KENDAL.status !== "belum_tersedia" && EKO.PDRB_KENDAL.nilai > 0) {
    const s = new Float64Array(n); for (let i = 0; i < n; i++) s[i] = (100 * seri.va[i]) / EKO.PDRB_KENDAL.nilai;
    tambah("setara_pdrb", "ekonomi", "Setara berapa persen PDRB Kendal", angkaDari(s, "persen", "%", statusTerlemah("asumsi", EKO.PDRB_KENDAL.status), "tambahan nilai tambah ÷ PDRB Kendal tahun terbaru"), null);
  }
  if (!sebabPad && EKO.PAD_KENDAL.status !== "belum_tersedia" && EKO.PAD_KENDAL.nilai > 0) {
    const s = new Float64Array(n); for (let i = 0; i < n; i++) s[i] = (100 * seri.pad[i]) / EKO.PAD_KENDAL.nilai;
    tambah("setara_pad", "fiskal", "Setara berapa persen Pendapatan Asli Daerah Kendal", angkaDari(s, "persen", "%", statusTerlemah("asumsi", EKO.PAD_KENDAL.status), "tambahan pajak dan retribusi ÷ Pendapatan Asli Daerah Kendal tahun terbaru"), null);
  }

  const b = (id: string) => baris.find(x => x.id === id)?.angka ?? null;
  const rp50 = (id: string) => { const a = b(id); return a ? rpAwam(a.p50) : null; };
  const hilangData = DAFTAR_PARAM.filter(u => u.kunci !== "marjin" && !adaParam(u));

  // ---- kesimpulan awam (2–3 kalimat; angka berasal dari baris) ----
  const tahunTeks = `kira-kira ${mesin.tahunPenuh}`;
  let kesimpulan: string;
  if (!adaPenduduk) kesimpulan = `Lokasi proyek ini berada di luar jangkauan penduduk Kendal yang tercatat, sehingga tidak ada dampak bagi daerah yang bisa dihitung. Pindahkan proyek mendekati permukiman agar ada warga yang terlayani.`;
  else if (tanpaTambahan) { const nol = sebabNolMesin(); kesimpulan = `Proyek ini belum menambah kegiatan ekonomi bagi Kendal. ${nol.sebab} ${nol.saran}`; }
  else if (b("perputaran_proyek")) {
    const omz = b("perputaran_proyek") as AngkaPerkiraan;
    const bersih = b("perputaran_tambahan") as AngkaPerkiraan;
    const k1 = `Bila proyek ini terwujud, ${profil.nama} ini berpotensi memutar uang belanja ${omz.teks}; sebagian hanya berpindah dari toko dan pasar lain, sehingga yang benar-benar tambahan bagi Kendal ${bersih.teks.replace(/ per tahun/, "")} per tahun.`;
    const va = rp50("nilai_tambah"), kerja = b("tenaga_kerja"), paj = rp50("penerimaan_daerah");
    let k2: string;
    const sek = rp50("perputaran_sekitar"), awal = sek ? `Bersama usaha di sekitarnya (${profil.sekitarContoh}; tambahan perputaran sekitar ${sek} per tahun), ini ` : "Ini ";
    if (va && kerja && paj) k2 = `${awal}menambah ekonomi Kendal sekitar ${va} per tahun, menopang kira-kira ${bulatAwam(kerja.p50)} orang bekerja, dan menambah pajak serta retribusi daerah sekitar ${paj} per tahun.`;
    else if (va) k2 = `${awal}menambah ekonomi Kendal sekitar ${va} per tahun; ${kerja ? `kira-kira ${bulatAwam(kerja.p50)} orang bekerja, ` : ""}tambahan pajak dan retribusi daerah belum dapat dihitung karena data daerah belum lengkap.`;
    else k2 = `Tambahan nilai tambah ekonomi, lapangan kerja, dan pajak daerah belum dapat dihitung karena data dari ${[...new Set(hilangData.map(u => u.instansi))].join("; ") || "instansi terkait"} belum tersedia.`;
    kesimpulan = `${k1} ${k2} Angka ini potensi kasar, bukan prakiraan penjualan.`;
  } else kesimpulan = `Potensi perputaran transaksi proyek ini belum dapat dihitung karena data pengeluaran warga (BPS Kendal) belum tersedia. Bagian yang sudah dapat dihitung: ${profil.labelTambahan.toLowerCase()} sekitar ${bulatAwam(persentil(seri.tambahan, 0.5))} ${profil.satuan}.`;

  // ---- catatan jujur (3–5 butir) ----
  const pc = (a: Asumsi) => `${dk(100 * a.dasar, 0)}% (rentang ${dk(100 * a.rendah, 0)}–${dk(100 * a.tinggi, 0)}%)`;
  const marjinAsumsi: Asumsi = { rendah: mgr[0], dasar: mgr[1], tinggi: mgr[2], alasan: "" };
  const catatan: string[] = [
    `Perputaran transaksi adalah potensi kasar (jumlah uang belanja yang bisa berputar di dalam ${profil.nama}), bukan prakiraan penjualan atau pendapatan pengelola; hasil nyata bergantung pada penyewa atau pedagang, harga, dan persaingan.`,
    `Bagian yang hanya berpindah dari toko dan pasar lain dianggap ${pc(profil.berpindah)} dan TIDAK dihitung sebagai tambahan bagi daerah; belum ada survei belanja warga, perlu data dari Dinas Perindustrian dan Perdagangan Kendal.`,
    `Jangkauan ±${dk(menit, 0)} menit naik ${moda} dan bagian belanja ritel yang berlangsung di ${profil.nama} (${pc(profil.pangsaJenis)}) adalah asumsi berlabel; keduanya paling menentukan hasil. Margin usaha ${pc(marjinAsumsi)} juga asumsi.`,
    `Pajak dan retribusi memakai rasio rata-rata daerah terhadap PDRB, bukan tarif per objek pajak; rinciannya perlu data dari Badan Pendapatan Daerah Kendal.`,
    hilangData.length
      ? `Data berikut belum tersedia sehingga barisnya kosong: ${[...new Set(hilangData.map(u => u.nama))].join(", ")} (perlu data dari ${[...new Set(hilangData.map(u => u.instansi))].join("; ")}).`
      : `Angka berlaku untuk tahun operasi penuh pada harga berlaku; tidak dikurangi biaya proyek dan tidak dijumlahkan dengan manfaat pengguna pada kartu kelayakan (agar tidak terhitung ganda).`,
  ];

  const sumber = [
    "Penduduk per desa: data BPS terolah pada dunia permainan (web/public/data/permainan/dunia-kendal.v1.json)",
    ...DAFTAR_PARAM.filter(adaParam).map(u => `${u.nama}: ${u.param.sumber}`),
    `Kapasitas dan kebutuhan ${profil.nama}: templat proyek (${t.sumber})`,
    marjinBersama
      ? "Pangsa belanja di jenis tempat, bagian berpindah, limpahan ke usaha sekitar, dan jangkauan: asumsi penyusun (alasan pada catatan)"
      : "Pangsa belanja di jenis tempat, bagian berpindah, limpahan ke usaha sekitar, margin usaha, dan jangkauan: asumsi penyusun (alasan pada catatan)",
  ];
  return {
    jenis: "komersial", judul: "Dampak bagi Kendal bila proyek ini terwujud", periode: `per tahun, setelah beroperasi penuh (${tahunTeks}), harga berlaku`,
    baris, kesimpulan, catatan: catatan.slice(0, 5), sumber: [...new Set(sumber)],
  };
}
