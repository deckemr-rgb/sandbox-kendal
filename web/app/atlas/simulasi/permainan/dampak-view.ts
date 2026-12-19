// Model tampilan (view-model) untuk dasbor dampak turunan dengan vs tanpa dan ringkasan keputusan, plus adapter dari keluaran mesin.
// MURNI: tanpa React/DOM, agar dapat diuji dengan node:test. Tipe di sini SENGAJA struktural dan longgar (id berupa string):
// keluaran mesin (mesin/dampak-tipe.ts: PerbandinganDenganTanpa, RingkasanKeputusan) dapat dioper langsung ke komponen.
import type { BiayaImpas, HasilSistem, PerbandinganDenganTanpa, TemplatProyek } from "./mesin/dampak-tipe.ts";
import { sebabManfaatNol } from "./mesin/dampak-turunan.ts";
import type { LensaKeputusan, RingkasanProyek } from "./mesin/ringkasan-proyek.ts";
import { AMBANG_DESA_BERUBAH_MENIT, AMBANG_DESA_BERUBAH_WARGA, type Konteks } from "./mesin/simulasi.ts";
import { AMBANG_KEYAKINAN_RENDAH, AMBANG_KEYAKINAN_TINGGI, AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK, AMBANG_RASIO, SAMPEL_MIN_KEPUTUSAN, VERSI_ATURAN_KEPUTUSAN, persenPeluang } from "./mesin/ketidakpastian.ts";
import type { Family, Scenario, Timeline } from "./mesin/jenis.ts";
import { dampakDaerah } from "./mesin/dampak-daerah.ts";
import { dampakMakro, type DampakMakro } from "./mesin/dampak-makro.ts";
import { kesimpulanAwam } from "./mesin/kesimpulan-awam.ts";
import { saranAgarLayak } from "./mesin/saran-layak.ts";
import type { DampakDaerah, KesimpulanAwam, PoinKesimpulan, SaranLayak } from "./mesin/saran-dampak-tipe.ts";
import { idAngka, nf0, nf1, nf2, rp } from "./format.ts";

export type StatusView = "teramati" | "diestimasi" | "asumsi" | "belum_tersedia";
export type SumberHitung = "mesin" | "contoh" | "aturan_panel";

// ---------------------------------------------------------------------------------------------------------------------------------
// 4. Dasbor dampak turunan dengan vs tanpa
// ---------------------------------------------------------------------------------------------------------------------------------

export interface MetaView {
  id: string; label: string; satuan: string; arah: "naik" | "turun"; status: StatusView; penjelasanAwam: string; dari?: string[];
  /** satu kalimat awam: mengapa angka jalur ini dapat kosong (tertahan) pada sebuah tahun, mis. "tidak ada warga sasaran, jadi rata-rata tidak dapat dihitung"; kosong berbeda dari nol */ sebabTertahan?: string;
}
/** Mengapa manfaat pengguna nol (atau bahwa manfaatnya ada), satu kalimat awam dari mesin (mesin/dampak-turunan.ts: sebabManfaatNol) atau diturunkan dari fakta titik sempit. */
export interface SebabNolView { kode: string; kalimat: string; tahun?: number }
/** Deret per tahun. `null` = TERTAHAN: mesin tidak dapat menghitungnya pada tahun itu (mis. rata-rata tanpa penduduk sasaran); itu BUKAN nol dan tidak pernah ditulis sebagai 0. */
export type DeretTahunan = Array<number | null>;
export interface DenganTanpaView {
  tahun: number[]; meta: MetaView[];
  dengan: Record<string, DeretTahunan>; tanpa: Record<string, DeretTahunan>; selisih: Record<string, DeretTahunan>;
  rentangPersentil?: Partial<Record<string, { p10: number[]; p50: number[]; p90: number[] }>>;
  sumber?: SumberHitung;
  /** id indikator yang menjadi simpul rantai sebab-akibat (urut); bila kosong, semua meta */ rantai?: string[];
  /** penjelasan angka nol untuk manfaat pengguna: dipakai kartunya dan pesan saat semua jalur tidak berubah; tak pernah dikarang di antarmuka */ sebabNol?: SebabNolView;
  /** sebab nol per jalur dari mesin (HasilSistem.sebabNol: kunci = id jalur); hanya jalur yang nol sepanjang horizon punya entri */ sebabNolJalur?: Record<string, SebabNolView>;
  /** kalimat titik sempit dari mesin (konteks angka nol) */ titikSempit?: string | null;
}

/** Angka dan satuan dipisah: satuan panjang ("ton ekuivalen/tahun") cukup ditulis sekali di kepala kartu, bukan di tiap sel. Satuan rupiah menyatu dengan angkanya ("Rp7,41 miliar"). */
export function angkaSatuan(v: number, satuan: string): { angka: string; satuan: string } {
  if (/^rp\s*miliar/i.test(satuan)) return { angka: rp(v), satuan: "" };
  const abs = Math.abs(v);
  const f = abs >= 100 ? nf0 : abs >= 10 ? nf1 : nf2;
  return { angka: f.format(v), satuan: satuan.trim() };
}
/** Format nilai menurut satuan: aturan tunggal (Rp miliar → rp(), bilangan besar tanpa desimal, kecil 1–2 desimal). */
export function nilaiSatuan(v: number, satuan: string): string {
  const a = angkaSatuan(v, satuan);
  return `${a.angka} ${a.satuan}`.trim();
}
const tandaSelisih = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
export const selisihSatuan = (v: number, satuan: string) => `${tandaSelisih(v)}${nilaiSatuan(Math.abs(v), satuan)}`;
/** Selisih bertanda tanpa satuan (satuan ada di kepala kartu); satuan rupiah tetap menyertai angkanya. */
export const selisihAngka = (v: number, satuan: string) => `${tandaSelisih(v)}${angkaSatuan(Math.abs(v), satuan).angka}`;
/** Apakah selisih tampak "tidak berubah" pada resolusi tampilan (|v| kurang dari setengah satuan terkecil yang ditampilkan). */
export const hampirNol = (v: number) => Math.abs(v) < 0.005;

/** Tanda untuk angka tertahan: bukan "0", karena tertahan berarti tidak dapat dihitung. */
export const TANDA_TERTAHAN = "—";
/** Nilai tahunan yang sah, atau null (tertahan): yang hilang, bukan angka, atau tak berhingga tidak pernah dibaca sebagai nol. */
export const nilaiAtauNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Untuk pembaca layar dan kalimat: angka tertahan dibaca "belum tersedia" (tanda "—" saja tidak terbaca jelas). */
export const nilaiBaca = (v: number | null | undefined, satuan: string): string => (v === null || v === undefined ? "belum tersedia" : nilaiSatuan(v, satuan));

export interface RingkasJalur {
  id: string; label: string; satuan: string; status: StatusView; awam: string;
  /** null = tertahan (tak dapat dihitung), bukan nol; selisih hanya ada bila kedua sisi ada */
  akhir: { dengan: number | null; tanpa: number | null; selisih: number | null; p10?: number; p90?: number };
  baik: boolean | null; /** selisih lebih dari nol pada resolusi tampilan */ berubah: boolean;
  /** dengan atau tanpa proyek tertahan pada tahun ini; `status` lalu "belum_tersedia" */ tertahan: boolean;
  /** alasan tertahan dari definisi mesin; hanya diisi bila tertahan */ sebabTertahan?: string;
}
/** Ringkasan tiap jalur pada tahun terakhir (atau `tahun` bila diberikan), memuat rentang bila tersedia. Angka tertahan (null) tetap null: tidak pernah menjadi 0. */
export function ringkasJalur(d: DenganTanpaView, tahun?: number): RingkasJalur[] {
  const i = Math.max(0, tahun === undefined ? d.tahun.length - 1 : d.tahun.indexOf(tahun));
  return d.meta.map(m => {
    const dengan = nilaiAtauNull(d.dengan[m.id]?.[i]), tanpa = nilaiAtauNull(d.tanpa[m.id]?.[i]);
    const tertahan = dengan === null || tanpa === null;
    const sel = dengan === null || tanpa === null ? null : (nilaiAtauNull(d.selisih[m.id]?.[i]) ?? dengan - tanpa);
    const berubah = sel !== null && !hampirNol(sel);
    const r = d.rentangPersentil?.[m.id];
    return { id: m.id, label: m.label, satuan: m.satuan, status: tertahan ? "belum_tersedia" : m.status, awam: m.penjelasanAwam,
      akhir: { dengan, tanpa, selisih: sel, p10: nilaiAtauNull(r?.p10[i]) ?? undefined, p90: nilaiAtauNull(r?.p90[i]) ?? undefined },
      baik: sel === null || !berubah ? null : (m.arah === "naik" ? sel > 0 : sel < 0), berubah,
      tertahan, ...(tertahan ? { sebabTertahan: m.sebabTertahan ?? "mesin tidak menyertakan angka jalur ini pada tahun ini" } : {}) };
  });
}

/**
 * Jalur yang tampil sebagai kartu (berubah, tertahan, atau "manfaat pengguna" yang selalu dijelaskan) dan jalur yang tidak berubah (dilipat menjadi satu rincian).
 * Jalur tertahan tidak dilipat sebagai "tidak berubah": tertahan berarti tidak dapat dihitung, bukan tak berubah.
 */
export function pisahJalur(rj: RingkasJalur[]): { utama: RingkasJalur[]; tetap: RingkasJalur[] } {
  const utama = rj.filter(r => r.berubah || r.tertahan || r.id === "manfaat_pengguna");
  return { utama, tetap: rj.filter(r => !utama.includes(r)) };
}

/**
 * Penjelasan untuk jalur yang tidak berubah, hanya dari mesin: entri per jalur (`sebabNolJalur`), dan untuk manfaat pengguna juga sebab umum (`sebabNol`).
 * Null bila mesin tidak menjelaskan; antarmuka tidak pernah menebak penyebabnya.
 */
export function alasanNol(r: RingkasJalur, d: Pick<DenganTanpaView, "sebabNol"> & Partial<Pick<DenganTanpaView, "sebabNolJalur">>): string | null {
  if (r.berubah || r.tertahan) return null; // tertahan bukan "nol": tidak ada alasan nol untuk angka yang tak dapat dihitung
  const j = d.sebabNolJalur?.[r.id];
  if (j && j.kode !== "ada_manfaat") return j.kalimat;
  if (r.id !== "manfaat_pengguna") return null;
  const s = d.sebabNol;
  return s && s.kode !== "ada_manfaat" ? s.kalimat : null;
}

/** Tahun pertama jalur ini berselisih (setelah proyek beroperasi); undefined bila tak pernah berselisih pada tahun tampilan. Fakta dari deret, bukan tebakan. */
export function tahunBerubahPertama(d: Pick<DenganTanpaView, "tahun" | "selisih">, id: string): number | undefined {
  const i = (d.selisih[id] ?? []).findIndex(v => nilaiAtauNull(v) !== null && !hampirNol(v as number));
  return i >= 0 ? d.tahun[i] : undefined;
}

/** Akar penyebab: kanal turunan menulis "Dihitung dari "X" yang bernilai nol: <sebab>"; untuk pengelompokan, yang dipakai sebab terdalamnya. */
export function akarAlasan(kalimat: string): string {
  let k = kalimat;
  for (let i = 0; i < 6; i++) { const m = /^Dihitung dari "[^"]*" yang bernilai nol: (.+)$/s.exec(k); if (!m) break; k = m[1]; }
  return k;
}

export interface KelompokTetap { jenis: "sebab" | "nanti" | "sama"; teks: string; jalur: RingkasJalur[] }
/**
 * Jalur yang tidak berubah pada `tahun`, dikelompokkan agar penyebabnya tertulis sekali per kelompok (bukan diulang di tiap jalur):
 * (1) "sebab": penyebab dari mesin (akar penyebabnya); (2) "nanti": belum berubah pada tahun ini tetapi berubah pada tahun berikutnya (fakta dari deret, per tahun mulai);
 * (3) "sama": nilainya sama dengan dan tanpa proyek dan mesin tidak memberi penjelasan khusus. Urutan kelompok mengikuti kemunculan pertamanya, "sama" terakhir.
 */
export function kelompokTetap(tetap: RingkasJalur[], d: Pick<DenganTanpaView, "sebabNol" | "tahun" | "selisih"> & Partial<Pick<DenganTanpaView, "sebabNolJalur">>, tahun: number): KelompokTetap[] {
  const peta = new Map<string, KelompokTetap>();
  const tambah = (kunci: string, jenis: KelompokTetap["jenis"], teks: string, r: RingkasJalur) => { const g = peta.get(kunci); if (g) g.jalur.push(r); else peta.set(kunci, { jenis, teks, jalur: [r] }); };
  for (const r of tetap) {
    const y = tahunBerubahPertama(d, r.id);
    if (y !== undefined && y > tahun) { tambah(`nanti:${y}`, "nanti", `Belum berubah pada ${tahun}; baru berubah mulai ${y}.`, r); continue; }
    const a = alasanNol(r, d);
    if (a !== null) { const akar = akarAlasan(a); tambah(`sebab:${akar}`, "sebab", akar, r); continue; }
    tambah("sama", "sama", "Nilainya sama dengan dan tanpa proyek; mesin tidak memberi penjelasan khusus untuk jalur ini.", r);
  }
  const urut = { sebab: 0, nanti: 1, sama: 2 } as const;
  return [...peta.values()].sort((x, y) => urut[x.jenis] - urut[y.jenis]);
}

/** Nilai sebuah jalur untuk daftar "tidak berubah": angka rupiah nol tidak ditulis polos "Rp0" tanpa sebab; angka tertahan tidak ditulis sebagai nol. */
export function nilaiTetap(r: RingkasJalur, d: Pick<DenganTanpaView, "sebabNol"> & Partial<Pick<DenganTanpaView, "sebabNolJalur">>): string {
  if (r.akhir.dengan === null) return `belum tersedia${r.sebabTertahan ? `: ${r.sebabTertahan}` : ""}`;
  const nilai = nilaiSatuan(r.akhir.dengan, r.satuan);
  const sebab = alasanNol(r, d);
  return /^rp/i.test(r.satuan) && hampirNol(r.akhir.dengan) ? `tidak ada manfaat${sebab ? `: ${sebab}` : " (penyebab belum dijelaskan mesin)"}` : nilai;
}

/** Kalimat awam satu jalur: apa yang berubah, dibanding apa, dan seberapa pasti. Jalur tertahan dinyatakan "belum tersedia" (bukan nol). */
export function kalimatJalur(r: RingkasJalur, tahun: number): string {
  if (r.akhir.selisih === null) return `${r.label}: belum tersedia pada ${tahun}${r.sebabTertahan ? ` (${r.sebabTertahan})` : ""}; ini bukan nol. Status: belum tersedia.`;
  if (hampirNol(r.akhir.selisih)) return `${r.label}: tidak berubah dibanding tanpa proyek pada ${tahun}.`;
  const rentang = r.akhir.p10 !== undefined && r.akhir.p90 !== undefined ? `, rentang ${nilaiSatuan(Math.min(r.akhir.p10, r.akhir.p90), r.satuan)} sampai ${nilaiSatuan(Math.max(r.akhir.p10, r.akhir.p90), r.satuan)} (rentang wajar, mencakup 80% skenario)` : "";
  return `${r.label}: ${selisihSatuan(r.akhir.selisih, r.satuan)} dibanding tanpa proyek pada ${tahun}${rentang}. Status: ${r.status === "diestimasi" ? "diestimasi" : r.status === "teramati" ? "teramati" : r.status === "asumsi" ? "asumsi" : "belum tersedia"}.`;
}

/** Urutan rantai sebab-akibat: dari meta[].dari bila ada; selain itu meta berurutan. Hasil = simpul berurutan, tiap simpul memuat induknya. */
export function susunRantai(d: DenganTanpaView): { id: string; label: string; induk: string[] }[] {
  const meta = d.rantai?.length ? d.rantai.map(id => d.meta.find(m => m.id === id)).filter((m): m is MetaView => !!m) : d.meta;
  const ada = meta.some(m => m.dari && m.dari.length);
  return meta.map((m, i) => ({ id: m.id, label: m.label, induk: ada ? (m.dari ?? []) : i > 0 ? [meta[i - 1].id] : [] }));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 5. Ringkasan keputusan
// ---------------------------------------------------------------------------------------------------------------------------------

export type RekomendasiView = "layak" | "layak_bersyarat" | "belum_layak" | "data_kurang";
export const REKOMENDASI_LABEL: Record<RekomendasiView, string> = { layak: "Layak", layak_bersyarat: "Layak bersyarat", belum_layak: "Belum layak", data_kurang: "Data kurang" };
export type KeyakinanView = "rendah" | "sedang" | "tinggi";
export interface KeputusanView {
  rekomendasi: RekomendasiView; judul: string; alasan: string[];
  rasio?: { p10: number; p50: number; p90: number };
  titikSempitSebelum?: string; titikSempitSetelah?: string;
  risikoUtama: string[]; syaratData: string[]; aturan: string; catatanJujur: string; sumber: SumberHitung;
  /** hanya dari mesin (aturan v2): peluang (0–1) rasio manfaat-biaya ≥ 1 di antara simulasi, dasar status keputusan */ peluang?: number;
  /** kualitas masukan, terpisah dari status keputusan */ keyakinanData?: KeyakinanView;
  /** syarat tertulis bila "layak bersyarat" (kalimat mesin) */ syarat?: string;
  /** tahun penilaian rasio (umur ekonomis aset + jeda) dan apakah berasal dari umur ekonomis; pembanding 10 tahun pertama */ horizonTahun?: number; dariUmurEkonomis?: boolean; rasioH10?: { p10: number; p50: number; p90: number };
  /** peringatan bila proyek menambah tahap yang bukan titik sempit */ peringatanTitikSempit?: string | null;
  /** umur ekonomis aset yang dipakai (tahun dasar dan statusnya), dasar horizon penilaian */ umurEkonomis?: { dasar: number; status: StatusView };
  /** bagian (0–1) kapasitas tambahan yang benar-benar menaikkan layanan sistem; null bila tak dapat dihitung */ pangsaKapasitasTerpakai?: number | null;
  /** dua cara menilai manfaat (mesin: ringkasanProyek(...).ringkasanKeputusan.lensa); status dan angka kartu mengikuti `utama`, manfaat kedua cara tidak dijumlahkan. null/kosong bila proyek tak punya model */ lensa?: LensaKeputusan | null;
  /** jumlah simulasi di balik peluang dan rasio (0 = tanpa simulasi) */ sampel?: number;
  /** galat baku peluang (0–1, Agresti–Coull, tak pernah 0 bila ada simulasi); BUKAN untuk dirakit menjadi "± X poin" (di 0% atau 100% menyesatkan): tampilkan `peluangTeks` */ peluangGalatBaku?: number;
  /** selang 95% Wilson peluang [bawah, atas] (0–1) dari mesin */ peluangSelang95?: [number, number];
  /** peluang siap tampil dari mesin apa adanya: "66% (± 2,4 poin)" di tengah, "0% (selang 95%: 0–1%)" di tepi, "" tanpa simulasi */ peluangTeks?: string;
  /** true bila simulasi kurang dari batas dasar keputusan: pratinjau cepat, bukan dasar keputusan */ pratinjau?: boolean;
  /** biaya terbesar yang masih membuat proyek layak (simulasi yang sama, angka lain tetap); null bila tak dihitung */ biayaImpas?: BiayaImpas | null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Dua cara menilai manfaat, ketidakpastian peluang, pratinjau, dan biaya impas: bahan kartu keputusan (semuanya dari mesin, tanpa angka baru di sini)
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * Peluang untuk tampilan: persen dan keterangan selisih hitungannya DARI MESIN apa adanya (`peluangTeks`: "66% (± 2,4 poin)" di tengah; "0% (selang 95%: 0–1%)" atau
 * "100% (selang 95%: 99–100%)" di tepi, yaitu bila kurang dari 10 simulasi berhasil atau gagal). Sengaja TIDAK merakit "± X poin" dari galat baku: di 0% atau 100% itu menyesatkan.
 * Tanpa `peluangTeks` (keputusan aturan panel, atau mesin lama) persennya dari persenPeluang(P) tanpa keterangan; tanpa simulasi (sampel 0) peluangnya "tanpa simulasi",
 * bukan 0%. null bila tak ada peluang sama sekali. `simulasi` = "400 simulasi" (jumlah yang dipakai), null bila tak diketahui.
 */
export interface PeluangTampil { persen: string; keterangan: string | null; simulasi: string | null; tanpaSimulasi: boolean; teks: string }
export function tampilanPeluang(k: { peluang?: number; peluangRasioMinSatu?: number; peluangTeks?: string; sampel?: number }): PeluangTampil | null {
  const p = k.peluang ?? k.peluangRasioMinSatu;
  const n = typeof k.sampel === "number" && k.sampel > 0 ? k.sampel : null;
  const simulasi = n === null ? null : `${nf0.format(n)} simulasi`;
  if (k.sampel === 0) return { persen: "", keterangan: null, simulasi: null, tanpaSimulasi: true, teks: "tanpa simulasi" };
  const teks = idAngka((k.peluangTeks ?? "").trim());
  if (teks) {
    const i = teks.indexOf(" (");
    const persen = i < 0 ? teks : teks.slice(0, i), keterangan = i < 0 ? null : teks.slice(i + 1);
    return { persen, keterangan, simulasi, tanpaSimulasi: false, teks };
  }
  if (typeof p !== "number" || !Number.isFinite(p)) return null;
  const persen = `${persenPeluang(p)}%`;
  return { persen, keterangan: null, simulasi, tanpaSimulasi: false, teks: persen };
}

/** Peluang sebagai teks polos satu baris untuk daftar usulan: "66% (± 2,4 poin) dari 400 simulasi"; tanpa simulasi atau tanpa angka dinyatakan apa adanya (bukan 0%). */
export function kalimatPeluang(p: PeluangTampil | null): string {
  if (!p) return "belum diketahui";
  if (p.tanpaSimulasi) return "belum dapat dihitung (tanpa simulasi)";
  return `${p.persen}${p.keterangan ? ` ${p.keterangan}` : ""}${p.simulasi ? ` dari ${p.simulasi}` : ""}`;
}

/** Pesan ringkasan pengusul dari mesin (ringkasUsulan(...).pesan) untuk orang awam: lewat penyaring istilah yang sama (idAngka); angka dan keterangan peluangnya dari mesin apa adanya. */
export function pesanUsulanAwam(teks: string): string {
  return idAngka(teks);
}

/** Label pratinjau (satu kalimat awam) bila kartu dihitung dari simulasi yang lebih sedikit daripada batas dasar keputusan; null bila bukan pratinjau. */
export function labelPratinjau(k: Pick<KeputusanView, "pratinjau" | "sampel">): string | null {
  if (!k.pratinjau) return null;
  const n = typeof k.sampel === "number" && k.sampel > 0 ? `hanya ${nf0.format(k.sampel)} simulasi` : "simulasi yang lebih sedikit";
  return `Pratinjau cepat, bukan dasar keputusan: dihitung dari ${n} (hasil yang dipakai untuk memutuskan memakai ${nf0.format(SAMPEL_MIN_KEPUTUSAN)} simulasi atau lebih).`;
}

/** Keadaan biaya impas: sudah layak pada biaya kini, biaya perlu turun sampai batasnya, biaya bukan penentu (manfaat terlalu jarang positif), atau tak dapat dihitung. */
export type KeadaanBiayaImpas = "sudah_layak" | "perlu_turun" | "bukan_penentu" | "tak_dapat_dihitung";
export function keadaanBiayaImpas(b: BiayaImpas): KeadaanBiayaImpas {
  if (b.sebab === "tak_dapat_dihitung") return "tak_dapat_dihitung";
  if (b.sebab === "manfaat_kurang_sering") return "bukan_penentu";
  if (b.biayaMaksMiliar === null) return "tak_dapat_dihitung"; // sebab kosong tetapi tanpa angka: jangan mengarang batas
  return b.sudahLayak ? "sudah_layak" : "perlu_turun";
}
/**
 * Baris "Biaya impas": kalimat dari mesin apa adanya (awam, tanpa simbol), hanya diolah penyaring istilah. Kalimat "tak dapat dihitung" dari mesin sudah diawali
 * "Biaya impas belum dapat dihitung: ...": awalan itu dipisah supaya label tidak tampil dua kali.
 */
export function barisBiayaImpas(b: BiayaImpas | null | undefined): { keadaan: KeadaanBiayaImpas; label: string; teks: string; labelDalamKalimat: boolean; bersyarat: string | null } | null {
  if (!b || typeof b.kalimat !== "string" || !b.kalimat.trim()) return null;
  const kalimat = idAngka(b.kalimat.trim());
  const dalam = /^Biaya impas\b/i.test(kalimat);
  // batas kedua dari mesin (layak bersyarat): hanya bila proyek belum layak, dan tidak mengulang kalimat batas "layak" (sama-sama "manfaat terlalu jarang muncul", atau angka batas yang sama)
  const kembar = b.bersyarat && ((b.sebab === "manfaat_kurang_sering" && b.bersyarat.sebab === "manfaat_kurang_sering")
    || (b.biayaMaksMiliar !== null && b.bersyarat.biayaMaksMiliar !== null && Math.abs(b.biayaMaksMiliar - b.bersyarat.biayaMaksMiliar) < 1e-9));
  const kalimatBersyarat = !b.sudahLayak && !kembar && typeof b.bersyarat?.kalimat === "string" ? b.bersyarat.kalimat.trim() : "";
  // nama awam untuk "biaya impas" (istilah teknisnya dijelaskan di glosarium dan "Rincian teknis")
  const awamImpas = (t: string) => t.replace(/\bBiaya impas\b/g, "Batas biaya agar layak").replace(/\bbiaya impas\b/g, "batas biaya agar layak");
  return { keadaan: keadaanBiayaImpas(b), label: LABEL_BIAYA_IMPAS, teks: awamImpas(dalam ? kalimat.replace(/^Biaya impas\s*/i, "") : kalimat), labelDalamKalimat: dalam, bersyarat: kalimatBersyarat ? awamImpas(idAngka(kalimatBersyarat)) : null };
}
export const LABEL_BIAYA_IMPAS = "Batas biaya agar layak";

/**
 * Satu kalimat sebab untuk pratinjau di formulir proyek: kalimat judul keputusan dari mesin tanpa awalan vonis (vonis tampil sendiri), lewat penyaring istilah;
 * "peluang manfaat ≥ biaya" yang masih lolos diganti kata awam. Kosong bila mesin tak memberi kalimat.
 */
export function kalimatSebabPratinjau(k: { judul?: string; alasan?: string[] }): string {
  const dasar = String(k.judul ?? "").trim() || String(k.alasan?.[0] ?? "").trim();
  let t = idAngka(dasar).replace(/^(Layak bersyarat|Layak|Belum layak|Data kurang)\s*:\s*/i, "")
    .replace(/peluang manfaat ≥ biaya/gi, "kemungkinan manfaat menutup biaya").replace(/rasio manfaat-biaya/gi, "perbandingan manfaat dan biaya").replace(/\s+/g, " ").trim();
  if (!t) return "";
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t.length > 240 ? `${t.slice(0, 237).trimEnd()}…` : t;
}

export interface BarisLensa { peran: "utama" | "kedua"; nama: "sistem" | "akses"; label: string; rekomendasi: RekomendasiView; peluang: number; rasioP50: number }
/**
 * Bahan bagian "Cara menilai lain": satu baris per cara menilai (utama lebih dulu) dan kalimat penjelas dari mesin. Kosong bila proyek hanya punya satu cara
 * menilai. Status dan angka kartu mengikuti cara utama; kedua cara dilaporkan berdampingan dan TIDAK dijumlahkan. `kalimat` tak pernah kosong ketika ada dua cara:
 * satu kalimat pendek bila sepakat, penjelasan penuh bila berbeda (dua status tidak pernah tampil tanpa kalimat penjelas).
 */
export function bagianLensa(l: LensaKeputusan | null | undefined): { baris: BarisLensa[]; sepakat: boolean; bertentangan: boolean; kalimat: string; alasanUtama: string; rincian: string[] } | null {
  if (!l || !l.kedua) return null;
  const baris = (peran: "utama" | "kedua", x: LensaKeputusan["utama"]): BarisLensa => ({ peran, nama: x.nama, label: x.label, rekomendasi: x.rekomendasi, peluang: x.peluangRasioMinSatu, rasioP50: x.rasioP50 });
  const sepakat = l.utama.rekomendasi === l.kedua.rekomendasi;
  // cadangan bila mesin lupa mengisi kalimat: jangan menampilkan dua vonis tanpa penjelasan
  const kalimat = (l.kalimat ?? "").trim() || (sepakat ? "Kedua cara menghitung manfaat menyimpulkan hal yang sama." : "Kedua cara menghitung manfaat menyimpulkan hal berbeda; baca keduanya sebelum memutuskan.");
  // rincian (angka tiap cara, semua sebab, arti lengkap): dilipat di kartu; tiap butir satu kalimat awam dari mesin
  const rincian = (Array.isArray(l.rincian) ? l.rincian : []).map(t => idAngka(String(t ?? "").trim())).filter(Boolean);
  return { baris: [baris("utama", l.utama), baris("kedua", l.kedua)], sepakat, bertentangan: Boolean(l.bertentangan), kalimat: idAngka(kalimat), alasanUtama: idAngka(l.alasanUtama ?? ""), rincian };
}

/**
 * Aturan keputusan mesin (versi 2) dalam kalimat sehari-hari, disusun dari ambang yang sama dengan mesin (tidak ditulis ulang): tampil di kartu keputusan
 * sebelum teks aturan lengkap dari mesin. Hanya untuk keputusan berasal dari mesin; keputusan "aturan panel" punya aturan sendiri (ATURAN_LAYANAN).
 */
export function aturanMesinAwam(): { versi: number; butir: string[] } {
  const pers = (x: number) => `${nf0.format(Math.round(100 * x))}%`;
  return { versi: VERSI_ATURAN_KEPUTUSAN, butir: [
    `Belum layak: peluang manfaat ≥ biaya di bawah ${pers(AMBANG_PELUANG_BELUM)}, atau batas atas rentang wajar rasio masih di bawah ${nf0.format(AMBANG_RASIO)}.`,
    `Layak: peluang manfaat ≥ biaya sedikitnya ${pers(AMBANG_PELUANG_LAYAK)} dan rasio tengah sedikitnya ${nf0.format(AMBANG_RASIO)}.`,
    "Layak bersyarat: selain kedua keadaan itu. Kartu menuliskan syaratnya beserta peluang syarat itu terpenuhi.",
    `Kepercayaan pada data dilaporkan terpisah dan tidak mengubah status: rendah bila lebih dari ${pers(AMBANG_KEYAKINAN_RENDAH)} ayunan hasil berasal dari angka asumsi tak bersumber, tinggi bila ${pers(AMBANG_KEYAKINAN_TINGGI)} atau kurang, selain itu sedang.`,
  ] };
}

export const CATATAN_JUJUR = "Hasil simulasi bersyarat asumsi, bukan prediksi. Bukan model pembelajaran mesin yang dilatih pada data nyata Kendal; rentang berasal dari ketidakpastian parameter (Monte Carlo), bukan dari data historis.";
/** Arti "data kurang" menurut aturan keputusan mesin v2 (mesin/ketidakpastian.ts): hasil belum dapat dihitung sama sekali; asumsi tanpa sumber tidak lagi menutup hasil, melainkan tampil sebagai keyakinan pada data. */
export const CATATAN_DATA_KURANG = "Rekomendasi “data kurang” berarti hasil belum dapat dihitung sama sekali (belum ada biaya atau simulasi yang dapat dinilai); alasannya tertulis di kartu keputusan. Angka asumsi tanpa sumber, seperti kunjungan per warga dan penghematan per kunjungan, tidak lagi menutup hasil: dampaknya terbaca pada keyakinan pada data.";
export const ATURAN_LAYANAN = "Aturan panel (bukan analisis biaya-manfaat resmi, ambang ditetapkan tim riset): (1) tidak muat anggaran → belum layak; (2) tidak menambah warga terlayani dan tidak mengurangi kesenjangan → belum layak; (3) biaya, atau jumlah warga terlayani tidak diketahui → data kurang; (4) kesenjangan turun sedikitnya 1 poin persentase, atau sedikitnya separuh warga tambahan ada di desa yang semula kurang terlayani → layak, kecuali ada syarat terbuka (relokasi belum diketahui, pemakaian setelah proyek di atas 90 %) → layak bersyarat; (5) selain itu → layak bersyarat.";

export interface MasukanLayanan {
  dTerlayani: number; dGapPp: number; dMenit: number; dTerlayaniTertinggal?: number;
  biayaMiliar: number; anggaranOk: boolean;
  relokasiBelumDiketahui?: boolean; utilisasiSetelah?: number; penurunanGini?: number; utilisasiBersih?: number | null; namaFasilitas?: string; keluarga?: string; tahun?: number;
}

/** Ringkasan keputusan untuk proyek layanan publik tanpa ringkasan mesin; aturan eksplisit (ATURAN_LAYANAN), tanpa ambang tersembunyi. */
export function keputusanLayanan(x: MasukanLayanan): KeputusanView {
  const tahun = x.tahun ?? 0;
  const bawa = { aturan: ATURAN_LAYANAN, catatanJujur: CATATAN_JUJUR, sumber: "aturan_panel" as const };
  const biayaPerWarga = x.dTerlayani > 0.5 && x.biayaMiliar > 0 ? `Biaya sekitar ${rp(x.biayaMiliar / x.dTerlayani)} per warga tambahan terlayani` : "";
  const syarat: string[] = [];
  const risiko: string[] = [];
  if (x.relokasiBelumDiketahui) { syarat.push("Jumlah rumah tangga yang direlokasi."); risiko.push("Relokasi belum diketahui; biaya sosial dan waktu bisa berubah."); }
  if (x.utilisasiBersih !== undefined && x.utilisasiBersih !== null && x.utilisasiBersih < 0.5) risiko.push(`Hanya ${nf0.format(Math.round(x.utilisasiBersih * 100))} % kapasitas tambahan benar-benar menambah warga terlayani; sisanya tidak terpakai karena lokasi atau jarak.`);
  if ((x.utilisasiSetelah ?? 0) > 0.9) risiko.push("Fasilitas akan terpakai di atas 90 % kapasitas setelah proyek; manfaat bisa cepat habis.");
  syarat.push("Kapasitas dan parameter fasilitas masih berstatus asumsi; ganti dengan data teramati bila ada.");
  const tertinggal = x.dTerlayaniTertinggal !== undefined && x.dTerlayani > 0 ? x.dTerlayaniTertinggal / x.dTerlayani : undefined;
  const alasanDasar = [
    `Warga terlayani ${x.dTerlayani >= 0 ? "bertambah" : "berkurang"} ${nf0.format(Math.abs(Math.round(x.dTerlayani)))} dibanding tanpa proyek${tahun ? ` pada ${tahun}` : ""}.`,
    (Math.abs(x.dGapPp) < 0.05 ? "Kesenjangan rata-rata tidak berubah." : `Kesenjangan rata-rata ${x.dGapPp > 0 ? "turun" : "naik"} ${nf2.format(Math.abs(x.dGapPp))} poin persentase.`)
      + (x.dTerlayaniTertinggal !== undefined && x.dTerlayaniTertinggal >= 0.5 ? ` ${nf0.format(Math.round(x.dTerlayaniTertinggal))} warga tambahan ada di desa yang semula kurang terlayani.` : ""),
    biayaPerWarga ? `${biayaPerWarga}.` : "Biaya per warga tidak dapat dihitung karena warga tambahan terlayani hampir nol.",
  ];
  let rek: RekomendasiView, judul: string;
  if (!x.anggaranOk) { rek = "belum_layak"; judul = "Belum layak: tidak muat dalam anggaran tahunan."; }
  else if (!(x.biayaMiliar > 0) || !Number.isFinite(x.dTerlayani)) { rek = "data_kurang"; judul = "Data kurang: biaya atau warga terlayani belum diketahui."; }
  else if (x.dTerlayani < 0.5 && Math.abs(x.dGapPp) < 0.05) { rek = "belum_layak"; judul = "Belum layak: proyek ini tidak menambah warga terlayani."; }
  else if ((x.dGapPp >= 1 || (tertinggal !== undefined && tertinggal >= 0.5)) && syarat.length === 1 && !risiko.length) { rek = "layak"; judul = "Layak: menambah warga terlayani dan menurunkan kesenjangan."; }
  else { rek = "layak_bersyarat"; judul = "Layak bersyarat: ada manfaat, tetapi ada syarat yang belum terpenuhi."; }
  if (!x.anggaranOk) risiko.unshift("Anggaran tahunan terlampaui pada tahun konstruksi.");
  return { rekomendasi: rek, judul, alasan: alasanDasar.slice(0, 3), risikoUtama: risiko.length ? risiko : ["Asumsi kapasitas dan kesediaan menempuh jarak belum diuji dengan data lapangan."], syaratData: syarat, ...bawa };
}

/** Penyusun keputusan dari keluaran mesin (RingkasanKeputusan) yang struktural kompatibel; mengisi nilai bawaan yang aman. */
export type KeputusanMesinMasuk = Omit<Partial<KeputusanView>, "umurEkonomis"> & {
  rasioManfaatBiaya?: KeputusanView["rasio"]; peluangRasioMinSatu?: number; kondisi?: { kalimat: string } | null;
  horizonEkonomiTahun?: number; horizonDariUmurEkonomis?: boolean; rasioManfaatBiayaH10?: KeputusanView["rasioH10"];
  umurEkonomis?: { rentang: { dasar: number }; status: string };
};
export function dariMesin(k: KeputusanMesinMasuk, label?: (id: string) => string): KeputusanView {
  const l = (id?: string) => (id === undefined ? undefined : label ? label(id) : id);
  // bila dua cara menilai berbeda status, kalimat penjelasnya (alasan kedua dari mesin) sudah tampil lengkap di bagian "Cara menilai lain": jangan diulang di daftar alasan
  const kalimatLensa = k.lensa?.kedua ? (k.lensa.kalimat ?? "").trim() : "";
  const alasanMesin = kalimatLensa ? (k.alasan ?? []).filter(a => a.trim() !== kalimatLensa) : (k.alasan ?? []);
  return {
    rekomendasi: k.rekomendasi ?? "data_kurang", judul: k.judul ?? "", alasan: alasanMesin.slice(0, 3),
    rasio: k.rasio ?? k.rasioManfaatBiaya, titikSempitSebelum: l(k.titikSempitSebelum), titikSempitSetelah: l(k.titikSempitSetelah),
    risikoUtama: k.risikoUtama ?? [], syaratData: k.syaratData ?? [], aturan: k.aturan ?? "", catatanJujur: k.catatanJujur ?? CATATAN_JUJUR, sumber: "mesin",
    peluang: k.peluang ?? k.peluangRasioMinSatu, keyakinanData: k.keyakinanData, syarat: k.syarat ?? k.kondisi?.kalimat,
    horizonTahun: k.horizonTahun ?? k.horizonEkonomiTahun, dariUmurEkonomis: k.dariUmurEkonomis ?? k.horizonDariUmurEkonomis, rasioH10: k.rasioH10 ?? k.rasioManfaatBiayaH10,
    peringatanTitikSempit: k.peringatanTitikSempit,
    umurEkonomis: k.umurEkonomis ? { dasar: k.umurEkonomis.rentang.dasar, status: statusDariMesin(k.umurEkonomis.status) } : undefined,
    pangsaKapasitasTerpakai: k.pangsaKapasitasTerpakai,
    lensa: k.lensa ?? undefined, sampel: k.sampel, peluangGalatBaku: k.peluangGalatBaku, peluangSelang95: k.peluangSelang95, peluangTeks: k.peluangTeks, pratinjau: k.pratinjau, biayaImpas: k.biayaImpas ?? undefined,
  };
}
const statusDariMesin = (s: string): StatusView => (s === "teramati" || s === "diestimasi" || s === "belum_tersedia" ? s : "asumsi");

export const LANGKAH_KEPUTUSAN = [
  "Pilih desa yang paling tertinggal (merah) atau cari desa lewat kolom Cari desa.",
  "Rancang proyek: pilih jenis, lokasi, besaran, biaya, dan tahun mulai; pratinjau menunjukkan dampaknya sebelum dipasang.",
  "Pasang proyek, putar waktu, lalu bandingkan dengan tanpa proyek atau dengan rancangan lain (A dan B).",
] as const;

export const catatan = (s: string) => idAngka(s);

// ---------------------------------------------------------------------------------------------------------------------------------
// 7. Adapter dari keluaran mesin nyata
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * Sebab nol per jalur dari mesin. Bentuk yang dikirim mesin sekarang (HasilSistem.sebabNol, RingkasanProyek.sebabNol) adalah Record: kunci = id jalur,
 * nilai = {kode, kalimat}; hanya jalur yang nol sepanjang horizon punya entri. Undefined bila tidak ada, atau bila `sebabNol` berbentuk tunggal {kode, kalimat}:
 * bentuk tunggal itu hanya dikirim mesin versi lama (dan data tersimpan lama), dibaca oleh `ambilSebabNol` sebagai sebab manfaat pengguna.
 */
export function ambilSebabNolJalur(x: unknown): Record<string, SebabNolView> | undefined {
  const s = (x as { sebabNol?: unknown } | null | undefined)?.sebabNol;
  if (!s || typeof s !== "object" || Array.isArray(s)) return undefined;
  const hasil: Record<string, SebabNolView> = {};
  for (const [id, v] of Object.entries(s as Record<string, unknown>)) {
    const k = v as { kode?: unknown; kalimat?: unknown; tahun?: unknown } | null;
    if (k && typeof k === "object" && typeof k.kalimat === "string" && k.kalimat) hasil[id] = { kode: typeof k.kode === "string" ? k.kode : "", kalimat: k.kalimat, tahun: typeof k.tahun === "number" ? k.tahun : undefined };
  }
  return Object.keys(hasil).length ? hasil : undefined;
}

/**
 * Sebab nol manfaat pengguna: entri "manfaat_pengguna" dari bentuk per jalur (bentuk mesin sekarang), atau bentuk tunggal lama ({kode, kalimat}) yang tetap dibaca
 * agar data tersimpan lama tidak kehilangan penjelasannya; undefined bila mesin tidak menyediakannya (mis. manfaat pengguna tidak nol, atau proyek akses murni).
 */
export function ambilSebabNol(x: unknown): SebabNolView | undefined {
  const s = (x as { sebabNol?: { kode?: unknown; kalimat?: unknown; tahun?: unknown } } | null | undefined)?.sebabNol;
  if (s && typeof s.kalimat === "string" && s.kalimat) return { kode: typeof s.kode === "string" ? s.kode : "", kalimat: s.kalimat, tahun: typeof s.tahun === "number" ? s.tahun : undefined };
  return ambilSebabNolJalur(x)?.manfaat_pengguna;
}

/**
 * Sebab nol dari FAKTA titik sempit (bukan tebakan): bila tahap yang dinaikkan proyek bukan titik sempit sistem, mesin menyatakan penambahan itu belum menaikkan layanan
 * sampai titik sempit diperlebar. Hanya cadangan: dipakai bila ringkasan proyek tidak memuat `sebabNol` (mesin mengirimnya untuk proyek berbasis templat; proyek akses murni tidak punya).
 */
export function sebabDariTitikSempit(ts: { sasaranAdalahTitikSempit: boolean; kalimat: string; tahapSasaranLabel?: string | null } | null | undefined): SebabNolView | undefined {
  if (!ts || ts.sasaranAdalahTitikSempit) return undefined;
  const k = ts.kalimat.trim().replace(/\.$/, "");
  return { kode: "kapasitas_tak_berubah", kalimat: `${k}. Proyek ini menambah kapasitas${ts.tahapSasaranLabel ? ` tahap ${ts.tahapSasaranLabel}` : ""} yang bukan titik sempit, jadi layanan sistem belum naik sampai titik sempit itu diperlebar.` };
}

/** HasilSistem (mesin/hasil-sistem.ts) → DenganTanpaView: meta dan deret apa adanya, rantai sebab-akibat dari kanal templat (dariKanal). Dengan `t` (templat), sebab nol dihitung dari kondisi sistem yang sama. */
export function dariHasilSistem(h: HasilSistem, t?: TemplatProyek): DenganTanpaView {
  const akhir = h.dampakTahunan[h.dampakTahunan.length - 1]?.kanal ?? [];
  const dari = new Map(akhir.map(k => [k.id, k.dariKanal] as const));
  const ids = akhir.map(k => k.id);
  let sebab = ambilSebabNol(h) ?? ambilSebabNol(h.dampak);
  if (!sebab && t) { try { const x = sebabManfaatNol(t, h.kondisiDengan, h.kondisiTanpa); sebab = { kode: x.kode, kalimat: x.kalimat, tahun: x.tahun }; } catch { sebab = undefined; } }
  return {
    tahun: h.dampak.tahun, dengan: h.dampak.dengan, tanpa: h.dampak.tanpa, selisih: h.dampak.selisih, rentangPersentil: h.dampak.rentangPersentil, sumber: "mesin",
    meta: h.dampak.meta.map(m => ({ id: m.id, label: m.label, satuan: m.satuan, arah: m.arah, status: m.status, penjelasanAwam: m.penjelasanAwam, dari: dari.get(m.id) })),
    rantai: ["tertangani", ...ids.filter(i => h.dampak.meta.some(m => m.id === i))].filter(i => h.dampak.meta.some(m => m.id === i)),
    sebabNol: sebab, sebabNolJalur: ambilSebabNolJalur(h),
  };
}

/** Label tahap (titik sempit) dari templat mesin: id → label awam. */
export const labelTahapDari = (t: Pick<TemplatProyek, "tahap"> | undefined) => (id: string) => t?.tahap.find(h => h.id === id)?.label ?? id;

/**
 * Timeline akses (proyek layanan publik) → DenganTanpaView untuk satu keluarga layanan: warga terlayani, kesenjangan, waktu tempuh, dan jalur uang dari F11–F12
 * (belanja lokal operasi, penghematan warga, belanja kontrak lokal konstruksi, tenaga kerja konstruksi). dengan = skenario, tanpa = dasar (tanpa proyek).
 */
export function dariTimeline(tl: Timeline, f: Family): DenganTanpaView {
  const tahun = tl.tahun.map(y => y.tahun);
  // Rata-rata yang tak terdefinisi dibiarkan null (tertahan), BUKAN 0: kesenjangan null bila tidak ada warga sasaran, waktu tempuh null bila tidak ada desa yang punya fasilitas dalam jangkauan (mesin/akses.ts: hitungKeluarga).
  type Tahun = Timeline["tahun"][number];
  const defs: { id: string; label: string; satuan: string; arah: "naik" | "turun"; status: StatusView; awam: string; dari?: string[]; sebabTertahan?: string; ambil: (y: Tahun) => number | null }[] = [
    { id: "terlayani", label: "Warga terlayani", satuan: "warga", arah: "naik", status: "diestimasi", awam: "Warga sasaran yang kebutuhannya tertampung fasilitas dalam jangkauan.", sebabTertahan: "jenis layanan ini tidak ada dalam hasil simulasi pada tahun itu", ambil: y => nilaiAtauNull(y.perKeluarga[f]?.terlayaniTotal) },
    { id: "kesenjangan", label: "Kesenjangan rata-rata", satuan: "poin persentase", arah: "turun", status: "diestimasi", awam: "Rata-rata selisih cakupan dari target, dalam poin persentase; makin kecil makin baik.", dari: ["terlayani"], sebabTertahan: "tidak ada warga sasaran pada tahun itu, jadi rata-rata kesenjangan tidak dapat dihitung", ambil: y => nilaiAtauNull(y.perKeluarga[f]?.gapRataPp) },
    { id: "waktu", label: "Waktu tempuh rata-rata", satuan: "menit", arah: "turun", status: "diestimasi", awam: "Waktu rata-rata warga ke fasilitas terdekat.", dari: ["terlayani"], sebabTertahan: "tidak ada desa yang punya fasilitas beroperasi dalam jangkauan pada tahun itu, jadi waktu tempuh rata-rata tidak dapat dihitung", ambil: y => nilaiAtauNull(y.perKeluarga[f]?.tMinRataMenit) },
    { id: "penghematan", label: "Penghematan warga", satuan: "Rp miliar", arah: "naik", status: "asumsi", awam: "Biaya perjalanan dan layanan yang dihemat warga karena fasilitas lebih dekat (asumsi).", dari: ["terlayani"], ambil: y => nilaiAtauNull(y.belanja.penghematanWargaRpMiliar) },
    { id: "belanja_operasi", label: "Belanja lokal operasi", satuan: "Rp miliar", arah: "naik", status: "asumsi", awam: "Belanja pegawai dan pemasok fasilitas yang tinggal di desa sekitar (asumsi).", dari: ["terlayani"], ambil: y => nilaiAtauNull(y.belanja.belanjaLokalOperasiRpMiliar) },
    { id: "kontrak_lokal", label: "Belanja kontrak lokal konstruksi", satuan: "Rp miliar", arah: "naik", status: "asumsi", awam: "Bagian belanja konstruksi yang jatuh ke penyedia lokal (asumsi).", ambil: y => nilaiAtauNull(y.belanja.kontrakLokal) },
    { id: "tenaga_kerja", label: "Tenaga kerja konstruksi", satuan: "orang-tahun", arah: "naik", status: "asumsi", awam: "Pekerjaan konstruksi langsung dan tidak langsung selama pembangunan (asumsi).", dari: ["kontrak_lokal"], ambil: y => nilaiAtauNull(y.belanja.tahunOrang) },
  ];
  const dengan: Record<string, DeretTahunan> = {}, tanpa: Record<string, DeretTahunan> = {}, selisih: Record<string, DeretTahunan> = {};
  for (const d of defs) {
    dengan[d.id] = tl.tahun.map(d.ambil); tanpa[d.id] = tl.dasar.map(d.ambil);
    // selisih hanya bermakna bila kedua sisi ada; salah satu tertahan ⇒ selisih tertahan (null), bukan dengan − 0
    selisih[d.id] = dengan[d.id].map((v, i) => { const t = tanpa[d.id][i]; return v === null || t === null ? null : v - t; });
  }
  return { tahun, sumber: "mesin", dengan, tanpa, selisih, meta: defs.map(d => ({ id: d.id, label: d.label, satuan: d.satuan, arah: d.arah, status: d.status, penjelasanAwam: d.awam, dari: d.dari, sebabTertahan: d.sebabTertahan })), rantai: ["terlayani", "penghematan", "belanja_operasi"] };
}

/** PerbandinganDenganTanpa (tanpa dampakTahunan) → DenganTanpaView; rantai mengikuti urutan meta bila kanal asal tidak diketahui. */
export function dariPerbandingan(p: PerbandinganDenganTanpa): DenganTanpaView {
  return { tahun: p.tahun, dengan: p.dengan, tanpa: p.tanpa, selisih: p.selisih, rentangPersentil: p.rentangPersentil, sumber: "mesin",
    meta: p.meta.map(m => ({ id: m.id, label: m.label, satuan: m.satuan, arah: m.arah, status: m.status, penjelasanAwam: m.penjelasanAwam })), sebabNol: ambilSebabNol(p), sebabNolJalur: ambilSebabNolJalur(p) };
}

/** Catatan mesin tentang rasio manfaat-biaya cara akses (kalimat `penjelasan` dari ringkasanProyek); isinya (rasio tengah dan peluang) kini ada di `ringkasanKeputusan.lensa`. */
export const adalahCatatanRasioAkses = (t: string): boolean => /^Rasio manfaat-biaya dinilai selama\b/.test(t.trim());

/** Berapa desa yang berubah menurut mesin (`berubah`; null bila proyek tak mengubah akses sehingga hanya ada zona pengaruh), berapa desa dalam zona proyek, dan jumlah seluruh desa. */
export interface DesaView { berubah: number | null; dalamZona: number; total: number }
const nfAmbang = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
/** Satu kalimat awam tentang jumlah desa yang terdampak; angka dari mesin (nDesaBerubah), bukan panjang daftar seluruh desa. */
export function kalimatDesa(d: DesaView): string {
  if (d.berubah !== null) return `Proyek ini mengubah ${nf0.format(d.berubah)} dari ${nf0.format(d.total)} desa: warga terlayaninya berubah sedikitnya ${nfAmbang.format(AMBANG_DESA_BERUBAH_WARGA)} orang atau waktu ke fasilitas terdekat berubah sedikitnya ${nfAmbang.format(AMBANG_DESA_BERUBAH_MENIT)} menit.`;
  return `${nf0.format(d.dalamZona)} dari ${nf0.format(d.total)} desa berada dalam zona pengaruh proyek menurut bobot pengaruh; ini bukan jumlah desa yang pasti berubah.`;
}

export interface RingkasanProyekView {
  keputusan: KeputusanView;
  /** jumlah desa terdampak dari mesin */ desa: DesaView;
  /** dampak turunan dengan vs tanpa; null untuk proyek akses murni (pakai dariTimeline untuk warga terlayani dan jalur uang) */ dampak: DenganTanpaView | null;
  /** satu kalimat awam dari mesin: titik sempit dan apakah aksi menyasarnya; apa adanya */ titikSempit: string | null;
  menyasarTitikSempit: boolean | null;
  /** catatan jujur tambahan yang harus tampil dekat ringkasan (mis. jalan kaki tidak dihitung pada ruas) */ catatan: string[];
  tahun: number;
}

// ───────────────── Kartu keputusan untuk awam: kesimpulan, dampak bagi daerah, saran agar layak ─────────────────
/** Jumlah simulasi tiap langkah saran: saran menghitung ulang keputusan beberapa kali, 200 menjaga waktu tunggu sekitar 1–3 detik. */
export const SAMPEL_SARAN = 200;
const JUDUL_VONIS_AWAM: Record<KesimpulanAwam["vonis"], string> = { layak: "Layak", layak_bersyarat: "Layak bersyarat", belum_layak: "Belum layak", data_kurang: "Data belum cukup" };

/**
 * Kesimpulan awam siap tampil: semua teks lewat penyaring istilah dan angka (idAngka), butir kosong dibuang.
 * null bila tak ada isi sama sekali (kartu lalu memakai tampilan teknis lama), jadi mesin yang belum menyediakan kesimpulan tidak membuat kartu kosong.
 */
export function tampilanKesimpulan(k: KesimpulanAwam | null | undefined): KesimpulanAwam | null {
  if (!k) return null;
  const bersih = (t: unknown) => idAngka(String(t ?? "").trim());
  const kesimpulan = bersih(k.kesimpulan);
  const blok = (k.blok ?? []).map(b => ({ judul: bersih(b.judul), isi: (b.isi ?? []).map(bersih).filter(Boolean) })).filter(b => b.judul && b.isi.length > 0);
  const rincianTeknis = (k.rincianTeknis ?? []).map(r => ({ label: bersih(r.label), teks: bersih(r.teks) })).filter(r => r.label && r.teks);
  // poin yang dapat dibuka (kontrak 13 Des 2026): teks dan baris hitungnya lewat penyaring yang sama; poin tanpa kalimat dibuang, poin tanpa baris hitung menjadi butir biasa
  const poin = (k.poin ?? []).map(p => ({ ...p, ringkas: bersih(p.ringkas), hitung: (p.hitung ?? []).map(h => ({ label: bersih(h.label), teks: bersih(h.teks) })).filter(h => h.label && h.teks) })).filter(p => p.id && p.ringkas);
  if (!kesimpulan && blok.length === 0 && poin.length === 0) return null;
  return { vonis: k.vonis, judulVonis: bersih(k.judulVonis) || JUDUL_VONIS_AWAM[k.vonis] || "Belum diketahui", kesimpulan, blok, rincianTeknis, ...(poin.length > 0 ? { poin } : {}) };
}

/** Kesimpulan awam dari mesin (kesimpulanAwam). Kegagalan modul tidak boleh merusak kartu: hasil null, kartu memakai tampilan teknis lama. */
export function kesimpulanDariMesin(namaProyek: string, ringkasan: RingkasanProyek, saran: SaranLayak | null, dampak: DampakDaerah | null): KesimpulanAwam | null {
  try { return tampilanKesimpulan(kesimpulanAwam({ namaProyek, ringkasan, saran, dampak })); } catch { return null; }
}

// ───────── Kartu awam berbentuk poin (permintaan pengguna 13 Des 2026) ─────────
/** Judul blok "Yang perlu diperhatikan": tetap lipatan tersendiri di bawah saran dan dampak. */
export const BLOK_AKHIR_KARTU = /^Yang perlu diperhatikan/i;
/** Blok lama yang digantikan poin bila mesin memberi `poin`: "Yang didapat bila terwujud" dan "Mengapa ...". */
export const BLOK_DIGANTI_POIN = /^(Yang didapat|Mengapa)/i;

/**
 * Memecah kalimat poin vonis menjadi kata vonis (ditebalkan, penanda `rekomendasi`) dan sisa kalimat. Kalimat yang tak diawali kata vonis dipertahankan utuh:
 * kata vonis ditaruh di depannya. Kata vonis tidak boleh terpotong di tengah kata (mis. "Layak" pada "Layaknya").
 */
export function pisahVonisPoin(ringkas: string, judulVonis: string): { tebal: string; sisa: string } {
  const j = judulVonis.trim();
  if (!j) return { tebal: ringkas, sisa: "" };
  const sisa = ringkas.slice(j.length);
  if (ringkas.startsWith(j) && (sisa === "" || !/^[\p{L}\p{N}]/u.test(sisa))) return { tebal: j, sisa };
  return { tebal: j, sisa: `: ${ringkas}` };
}

/** Poin vonis cadangan (mesin tidak memberi poin vonis): kata vonis lalu kesimpulan apa adanya; perhitungannya tiga baris pertama rincian teknis. */
export function poinVonisCadangan(ka: KesimpulanAwam): PoinKesimpulan {
  return {
    id: "penilaian-vonis", kelompok: "penilaian", tanda: ka.vonis,
    ringkas: ka.kesimpulan ? `${ka.judulVonis}: ${ka.kesimpulan}` : ka.judulVonis,
    hitung: ka.rincianTeknis.slice(0, 3).map(r => ({ label: r.label, teks: r.teks })),
  };
}

export interface PoinKartu {
  /** poin "Yang didapat bila terwujud" */ didapat: PoinKesimpulan[];
  /** poin "Penilaian kelayakan"; yang pertama SELALU poin vonis */ penilaian: PoinKesimpulan[];
  /** id poin vonis: satu-satunya poin yang memuat kata vonis bertanda `rekomendasi` */ idVonis: string;
  /** mesin tidak memberi poin sama sekali: kartu memakai poin vonis cadangan dan blok lama */ cadangan: boolean;
}

/**
 * Menyusun poin kartu dari kesimpulan mesin: semua poin "didapat" dahulu, lalu "penilaian" dengan poin vonis paling depan. Tanpa poin vonis (atau tanpa poin sama sekali)
 * dibuat poin vonis cadangan, jadi vonis tidak pernah hilang dan tidak pernah dobel. Nomor id dijamin unik (kunci React; poin yang sedang dibuka tidak menutup sendiri).
 */
export function susunPoinKartu(ka: KesimpulanAwam): PoinKartu {
  const semua = ka.poin ?? [];
  const dipakai = new Set<string>();
  const unik = (p: PoinKesimpulan): PoinKesimpulan => { let id = p.id; for (let n = 2; dipakai.has(id); n++) id = `${p.id}-${n}`; dipakai.add(id); return { ...p, id, hitung: p.hitung ?? [] }; };
  const asli = semua.find(p => p.tanda !== undefined || p.id === "penilaian-vonis");
  const vonis = unik(asli ? { ...asli, kelompok: "penilaian", tanda: asli.tanda ?? ka.vonis } : poinVonisCadangan(ka));
  const lain = semua.filter(p => p !== asli).map(unik);
  return { didapat: lain.filter(p => p.kelompok === "didapat"), penilaian: [vonis, ...lain.filter(p => p.kelompok !== "didapat")], idVonis: vonis.id, cadangan: semua.length === 0 };
}

/** Blok lama yang masih tampil: "Yang perlu diperhatikan" (lipatan di bawah) selalu; "Yang didapat" dan "Mengapa" hanya bila mesin tidak memberi poin (cadangan). Blok lain tidak pernah dibuang diam-diam. */
export function blokKartu(ka: KesimpulanAwam, cadangan: boolean): { awal: KesimpulanAwam["blok"]; akhir: KesimpulanAwam["blok"] } {
  const akhir = ka.blok.filter(b => BLOK_AKHIR_KARTU.test(b.judul));
  const lain = ka.blok.filter(b => !BLOK_AKHIR_KARTU.test(b.judul));
  return { awal: cadangan ? lain : lain.filter(b => !BLOK_DIGANTI_POIN.test(b.judul)), akhir };
}

export interface AwamProyek { dampak: DampakDaerah | null; kesimpulan: KesimpulanAwam | null; /** analisis makro dengan dan tanpa proyek (null bila tak tersedia untuk jenis proyek ini) */ makro?: DampakMakro | null }
/** Dampak bagi daerah (SINKRON, murah) lalu kesimpulan awam tanpa saran; saran menyusul sesudah kartu tampil (hitungSaranLayak), lalu kesimpulan dihitung ulang. */
export function hitungAwamProyek(ctx: Konteks, scn: Scenario, proyekId: string, namaProyek: string, ringkasan: RingkasanProyek): AwamProyek {
  let dampak: DampakDaerah | null = null;
  try { dampak = dampakDaerah(ctx, scn, proyekId) ?? null; } catch { dampak = null; }
  let makro: DampakMakro | null = null;
  try { makro = dampakMakro(ctx, scn, proyekId, dampak); } catch { makro = null; }
  return { dampak, kesimpulan: kesimpulanDariMesin(namaProyek, ringkasan, null, dampak), makro };
}

/** Saran agar layak (hitungan lambat, 1–3 detik): HANYA dipanggil sesudah kartu tampil. null bila mesin tak menyediakannya atau gagal; pemanggil lalu menyembunyikan bagian saran tanpa galat. */
export function hitungSaranLayak(ctx: Konteks, scn: Scenario, proyekId: string, sampel: number = SAMPEL_SARAN): SaranLayak | null {
  try { return saranAgarLayak(ctx, scn, proyekId, { sampel }) ?? null; } catch { return null; }
}

/** RingkasanProyek (mesin/ringkasan-proyek.ts, bentuk sama untuk semua jenis proyek) → model tampilan kartu keputusan, dasbor dampak, dan titik sempit. */
export function dariRingkasanProyek(r: RingkasanProyek): RingkasanProyekView {
  const desa: DesaView = { berubah: r.nDesaBerubah, dalamZona: r.nDesaDalamZona, total: r.perubahanPerDesa.length };
  // catatan rasio dari cara menilai akses ("Rasio manfaat-biaya dinilai selama ... peluang ≥ 1 sebesar ...") sudah termuat di kartu: sebagai cara utama atau di "Cara menilai lain";
  // bila mesin menyertakan `lensa`, catatan itu hanya mengulang dan dibuang (kalimat lain tetap)
  const penjelasan = r.ringkasanKeputusan.lensa ? r.penjelasan.filter(t => !adalahCatatanRasioAkses(t)) : r.penjelasan;
  const catatan = [kalimatDesa(desa), ...penjelasan];
  if (r.jenis === "ruas") catatan.push("Perbaikan ruas mengubah waktu tempuh motor, mobil, dan angkutan umum; perjalanan jalan kaki tidak dihitung.");
  // aturan keputusan v2: "data kurang" hanya bila hasil tak dapat dihitung sama sekali (tanpa proyek, biaya nol, atau simulasi tak dijalankan); angka asumsi tanpa sumber hanya menurunkan keyakinan pada data
  if (r.ringkasanKeputusan.akses?.rekomendasi === "data_kurang" || r.ringkasanKeputusan.rekomendasi === "data_kurang") catatan.push(CATATAN_DATA_KURANG);
  // sebab nol: dari mesin bila disediakan (ringkasan, dampak, atau perbandingan); selain itu dari fakta titik sempit yang sama dengan kalimat di atas kartu
  const dasar = r.dampakDenganTanpa.turunan ? dariPerbandingan(r.dampakDenganTanpa.turunan) : null;
  const dampak = dasar ? { ...dasar, sebabNol: ambilSebabNol(r) ?? ambilSebabNol(r.dampakDenganTanpa) ?? dasar.sebabNol ?? sebabDariTitikSempit(r.titikSempit), sebabNolJalur: ambilSebabNolJalur(r) ?? ambilSebabNolJalur(r.dampakDenganTanpa) ?? dasar.sebabNolJalur, titikSempit: r.titikSempit?.kalimat ?? null } : null;
  return {
    desa,
    keputusan: dariMesin(r.ringkasanKeputusan, r.titikSempit ? (id => r.titikSempit!.tahap.find(h => h.id === id)?.label ?? id) : undefined),
    dampak,
    titikSempit: r.titikSempit?.kalimat ?? null, menyasarTitikSempit: r.titikSempit ? r.titikSempit.sasaranAdalahTitikSempit : null,
    catatan: [...new Set(catatan)], tahun: r.tahunEvaluasi,
  };
}
