// Pembantu MURNI untuk panel-saran-layak.tsx dan panel-dampak-daerah.tsx (agen D2): pengelompokan baris dampak, perhitungan yang tampil di dalam poin, pemformat angka, dan kata-kata awam.
// Tanpa React/DOM supaya dapat diuji dengan node:test. Teks dan angka dari mesin (kontrak: mesin/saran-dampak-tipe.ts) hanya dirapikan dan disusun ulang; antarmuka tidak pernah menciptakan angka baru
// (satu-satunya hitungan sendiri adalah selisih dan persen antara dua angka mesin: nilaiKini dan nilaiTarget).
import type { Status } from "./mesin/jenis.ts";
import type { AngkaPerkiraan, BarisDampakDaerah, BarisHitungPoin, DampakDaerah, HasilLangkah, KelompokDampak, LangkahSaran, SaranLayak, TuasSaran } from "./mesin/saran-dampak-tipe.ts";
import { idAngka, rp } from "./format.ts";
import { dk, dkGrup } from "./mesin/rumus.ts";

/** Merapikan teks dari mesin: spasi ganda dibuang, istilah teknis dan angka desimal ditulis dalam format id-ID (idAngka). Bukan teks → "". */
export function awam(teks: string | null | undefined): string {
  if (typeof teks !== "string") return "";
  return idAngka(teks.replace(/\s+/g, " ").trim());
}

const SINGKATAN = new Set(["kab", "kec", "kel", "ds", "jl", "no", "dr", "ir", "prof", "st", "pt", "cv", "tn", "ny", "bpk", "mis", "dsb", "dll", "dst", "dkk", "yg", "dgn", "sbg", "tsb", "hlm", "cth", "vs", "sd"]);
/**
 * Memecah teks panjang menjadi kalimat agar dapat ditampilkan per butir (dinding teks sulit dibaca). Tidak ada teks yang hilang dan urutan tetap.
 * Titik setelah singkatan umum (Kab., Kec., Jl., No., mis., dll.) dan inisial satu huruf bukan akhir kalimat; kalimat berikutnya harus diawali huruf besar, angka, atau tanda kurung/kutip.
 */
export function bagiKalimat(teks: string | null | undefined): string[] {
  const t = awam(teks);
  if (!t) return [];
  const hasil: string[] = [];
  let awal = 0;
  const re = /[.!?]+(?=\s+[A-Z0-9“"(‘'])/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const akhir = m.index + m[0].length;
    const kata = /([A-Za-z]+)\.$/.exec(t.slice(0, akhir))?.[1];
    if (m[0] === "." && kata && (kata.length === 1 || SINGKATAN.has(kata.toLowerCase()))) continue;
    hasil.push(t.slice(awal, akhir).trim());
    awal = akhir;
  }
  hasil.push(t.slice(awal).trim());
  return hasil.filter(Boolean);
}
const jumlahKata = (s: string): number => s.split(/\s+/).filter(Boolean).length;
const besarAwal = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Batas kata satu poin sebelum dipecah di tanda titik koma. */
export const BATAS_KATA_POIN = 22;
/**
 * Memecah teks menjadi poin pendek: per kalimat (bagiKalimat), lalu kalimat yang lebih dari BATAS_KATA_POIN kata dipecah di "; " menjadi dua poin atau lebih
 * (tiap bagian diawali huruf besar dan diakhiri titik). Bagian yang kurang dari 4 kata tidak berdiri sendiri (digabung ke bagian sebelumnya), jadi tidak ada teks yang hilang dan urutan tetap.
 */
export function bagiPoin(teks: string | null | undefined, batas: number = BATAS_KATA_POIN): string[] {
  const hasil: string[] = [];
  for (const k of bagiKalimat(teks)) {
    if (jumlahKata(k) <= batas || !k.includes("; ")) { hasil.push(k); continue; }
    const bagian: string[] = [];
    for (const b of k.replace(/[.!?]+$/, "").split(/;\s+/).map(x => x.trim()).filter(Boolean)) {
      if (bagian.length > 0 && jumlahKata(b) < 4) bagian[bagian.length - 1] += `; ${b}`;
      else bagian.push(b);
    }
    if (bagian.length < 2) { hasil.push(k); continue; }
    for (const b of bagian) hasil.push(`${besarAwal(b)}.`);
  }
  return hasil;
}

/** Kalimat petunjuk sekali per daftar poin: butir dapat diketuk. */
export const PETUNJUK_KETUK = "Ketuk satu poin untuk melihat perhitungannya.";

// ───────────────────────── Pengelompokan baris dampak ─────────────────────────
export const URUTAN_KELOMPOK: readonly KelompokDampak[] = ["permintaan", "ekonomi", "fiskal", "sosial"];
export const JUDUL_KELOMPOK: Record<KelompokDampak, string> = {
  permintaan: "Permintaan", ekonomi: "Ekonomi", fiskal: "Penerimaan daerah", sosial: "Sosial",
};
/** Satu kalimat pendek di bawah judul kelompok: arti kelompok untuk pembaca awam (penjelasan nama kelompok, bukan data). */
export const KETERANGAN_KELOMPOK: Record<KelompokDampak, string> = {
  permintaan: "Seberapa banyak yang akan memakai.",
  ekonomi: "Tambahan kegiatan ekonomi di daerah.",
  fiskal: "Uang yang masuk ke kas daerah.",
  sosial: "Dampak bagi warga.",
};
export interface KelompokBaris { kunci: string; judul: string; keterangan: string | null; baris: BarisDampakDaerah[] }

/** Baris dikelompokkan menurut urutan tetap (Permintaan, Ekonomi, Penerimaan daerah, Sosial); urutan di dalam kelompok dipertahankan, kelompok kosong dibuang. Kelompok tak dikenal masuk "Lainnya" (tidak dibuang diam-diam). */
export function kelompokkanBaris(baris: readonly BarisDampakDaerah[]): KelompokBaris[] {
  const hasil: KelompokBaris[] = [];
  for (const k of URUTAN_KELOMPOK) {
    const isi = baris.filter(b => b.kelompok === k);
    if (isi.length > 0) hasil.push({ kunci: k, judul: JUDUL_KELOMPOK[k], keterangan: KETERANGAN_KELOMPOK[k], baris: isi });
  }
  const lain = baris.filter(b => !URUTAN_KELOMPOK.includes(b.kelompok));
  if (lain.length > 0) hasil.push({ kunci: "lainnya", judul: "Lainnya", keterangan: null, baris: lain });
  return hasil;
}

// ───────────────────────── Butir angka dampak ─────────────────────────
export const SEBAB_KOSONG_CADANGAN = "Belum dapat dihitung; alasannya belum dicatat.";
/** Alasan angka kosong: dari mesin; bila (menyalahi kontrak) kosong, kalimat cadangan yang jujur, bukan angka karangan. */
export function sebabKosong(b: Pick<BarisDampakDaerah, "sebabKosong">): string {
  return awam(b.sebabKosong) || SEBAB_KOSONG_CADANGAN;
}
/** Memisahkan kurung penutup pada teks angka: "sekitar 40 kapal per tahun (kemungkinan 25–70)" → utama (tebal) dan rentang (kecil). Tidak ada teks yang hilang. */
export function pisahAngka(teks: string): { utama: string; rentang: string | null } {
  const t = teks.trim();
  const m = /^(.*?)\s*\(([^()]*)\)$/.exec(t);
  const utama = m?.[1]?.trim() ?? "";
  const rentang = m?.[2]?.trim() ?? "";
  if (m && utama.length > 0 && rentang.length > 0) return { utama, rentang };
  return { utama: t, rentang: null };
}
/** Teks angka siap tampil: `teks` dari mesin (dirapikan); bila kosong, disusun dari p50 dan rentang p10–p90 beserta satuannya (bukan karangan: semuanya dari mesin). */
export function teksAngka(a: Pick<AngkaPerkiraan, "teks" | "p10" | "p50" | "p90" | "satuan">): string {
  const dariMesin = awam(a.teks);
  if (dariMesin) return dariMesin;
  const tengah = teksNilai(a.p50, a.satuan);
  if (tengah === null) return "angka belum dapat ditampilkan";
  const rendah = teksBilangan(a.p10), tinggi = teksBilangan(a.p90);
  const rentang = Number.isFinite(a.p10) && Number.isFinite(a.p90) ? ` (kemungkinan ${rendah}–${tinggi})` : "";
  return `sekitar ${tengah}${rentang}`;
}
export interface BagianRingkasBaris { label: string; utama: string; rentang: string | null }
/** Bagian kalimat butir angka dampak: nama angka, angka utama (tebal), rentang (kecil). null bila baris tak berangka. */
export function bagianRingkasBaris(b: Pick<BarisDampakDaerah, "label" | "angka">): BagianRingkasBaris | null {
  if (!b.angka) return null;
  const { utama, rentang } = pisahAngka(teksAngka(b.angka));
  return { label: awam(b.label), utama, rentang };
}
export const CARA_BELUM_DICATAT = "Cara menghitung belum dicatat.";
/** Perhitungan satu angka dampak (isi butir yang dibuka): perkiraan lengkap beserta rentangnya, lalu cara menghitung. Keduanya dari mesin; cara yang kosong ditulis jujur "belum dicatat". */
export function hitungBarisDampak(a: Pick<AngkaPerkiraan, "teks" | "p10" | "p50" | "p90" | "satuan" | "cara">): BarisHitungPoin[] {
  return [
    { label: "Perkiraan", teks: teksAngka(a) },
    { label: "Cara menghitung", teks: awam(a.cara) || CARA_BELUM_DICATAT },
  ];
}
/** Butir untuk angka yang belum dapat dihitung: "<nama angka>: belum bisa dihitung. <alasan dari mesin>" (dua bagian agar nama dapat ditebalkan). */
export function bagianBarisKosong(b: Pick<BarisDampakDaerah, "label" | "sebabKosong">): { label: string; kalimat: string } {
  return { label: awam(b.label), kalimat: `belum bisa dihitung. ${sebabKosong(b)}` };
}

// ───────────────────────── Status data ─────────────────────────
const URUTAN_STATUS: readonly Status[] = ["teramati", "diestimasi", "asumsi", "belum_tersedia"];
const LENCANA: Record<Status, { teks: string; arti: string }> = {
  teramati: { teks: "teramati", arti: "tercatat dari data nyata" },
  diestimasi: { teks: "diestimasi", arti: "dihitung dari data yang ada" },
  asumsi: { teks: "asumsi", arti: "anggapan sementara, datanya belum ada" },
  belum_tersedia: { teks: "belum tersedia", arti: "datanya belum tersedia" },
};
export interface InfoLencana { status: Status; teks: string; arti: string }
/** Status data berteks (bukan warna saja). Status di luar kontrak dibaca "belum tersedia", bukan dianggap teramati. */
export function lencanaStatus(s: Status): InfoLencana {
  const k: Status = s in LENCANA ? s : "belum_tersedia";
  return { status: k, ...LENCANA[k] };
}
/** Status yang benar-benar dipakai (tanpa duplikat), urut dari paling kuat datanya. */
export function statusDipakai(daftar: readonly (Status | null | undefined)[]): Status[] {
  const ada = new Set(daftar.filter((s): s is Status => s !== null && s !== undefined).map(s => lencanaStatus(s).status));
  return URUTAN_STATUS.filter(s => ada.has(s));
}
export function statusDampak(d: Pick<DampakDaerah, "baris">): Status[] {
  return statusDipakai(d.baris.map(b => b.angka?.status));
}
export function statusSaran(s: Pick<SaranLayak, "langkah">): Status[] {
  return statusDipakai(s.langkah.map(l => l.status));
}
/** Arti tiap status yang dipakai, satu kalimat pendek per status: "asumsi = anggapan sementara, datanya belum ada". */
export function keteranganStatus(daftar: readonly Status[]): string[] {
  return daftar.map(s => `${lencanaStatus(s).teks} = ${lencanaStatus(s).arti}`);
}

// ───────────────────────── Hasil langkah dan peluang ─────────────────────────
const KALIMAT_HASIL: Record<HasilLangkah, string> = {
  layak: "proyek menjadi layak",
  layak_bersyarat: "proyek menjadi layak bersyarat",
  belum_cukup: "belum cukup untuk membuat proyek layak",
  tak_diketahui: "belum dapat dipastikan",
};
/** Hasil satu langkah bila HANYA langkah itu yang dilakukan, dalam kata sehari-hari. Nilai di luar kontrak dibaca "belum dapat dipastikan". */
export function kalimatHasilLangkah(h: HasilLangkah): string {
  return KALIMAT_HASIL[h] ?? KALIMAT_HASIL.tak_diketahui;
}
/** Peluang manfaat melebihi biaya sebagai persen awam; ujung rentang tidak ditulis "0%" atau "100%" (simulasi tak pernah memberi kepastian). null bila tak dihitung. */
export function teksPeluang(p: number | null | undefined): string | null {
  if (typeof p !== "number" || !Number.isFinite(p)) return null;
  const q = Math.min(1, Math.max(0, p));
  if (q >= 0.995) return "lebih dari 99%";
  if (q <= 0.005) return "kurang dari 1%";
  return `sekitar ${Math.round(q * 100)}%`;
}

// ───────────────────────── Angka dan satuan ─────────────────────────
const nfBesar = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const nfSedang = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const nfKecil = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
/** Angka tanpa satuan: bulat bila ≥ 100, satu desimal bila ≥ 10, dua desimal di bawahnya; tanpa nol di belakang koma. */
export function teksBilangan(v: number): string {
  const a = Math.abs(v);
  return (a >= 100 ? nfBesar : a >= 10 ? nfSedang : nfKecil).format(v);
}
/** "kapal/tahun" → { dasar: "kapal", per: "tahun" }; "%" → { dasar: "%", per: null }. */
export function bagiSatuan(satuan: string): { dasar: string; per: string | null } {
  const [dasar, ...sisa] = satuan.trim().split("/");
  const per = sisa.join("/").trim();
  return { dasar: (dasar ?? "").trim(), per: per.length > 0 ? per : null };
}
/** Nilai dengan satuan dalam kata awam: ("40", "kapal/tahun") → "40 kapal per tahun"; Rp miliar mengikuti aturan rupiah tunggal (rp). null bila bukan angka. */
export function teksNilai(v: number | null | undefined, satuan: string | null | undefined): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const { dasar, per } = bagiSatuan(satuan ?? "");
  const akhiran = per ? ` per ${per}` : "";
  if (/^rp\s*miliar$/i.test(dasar)) return `${rp(v)}${akhiran}`;
  if (dasar === "%") return `${teksBilangan(v)}%${akhiran}`;
  return `${teksBilangan(v)}${dasar ? ` ${dasar}` : ""}${akhiran}`;
}
// Pemformat angka LANGKAH: sengaja mengikuti aturan yang sama dengan kalimat langkah dari mesin (mesin/saran-layak.ts: rp, banyak, angkaUkuran, persen), supaya angka di dalam perhitungan
// tidak berbeda tampilan dari angka di kalimat poinnya ("Rp200 miliar", bukan "Rp200,00 miliar"; "Rp16,7 miliar", bukan "Rp16,70 miliar").
function rpMiliarLangkah(miliar: number): string {
  const a = Math.abs(miliar);
  if (a === 0) return "Rp0";
  if (a >= 0.9995) return `Rp${dkGrup(a, a >= 100 ? 0 : a >= 10 ? 1 : 2).replace(/,0+$/, "")} miliar`;
  const juta = Math.round(a * 1000);
  return juta < 1 ? "kurang dari Rp1 juta" : `Rp${dkGrup(juta, 0)} juta`;
}
function banyakLangkah(x: number): string {
  const a = Math.abs(x);
  if (a >= 1e6) return `${dkGrup(a / 1e6, a >= 1e7 ? 0 : 1)} juta`;
  if (a >= 1e4) return dkGrup(Math.round(a / 100) * 100, 0);
  if (a >= 100) return dkGrup(Math.round(a), 0);
  if (a >= 10) return dk(a, 0);
  return dk(a, 1);
}
const ukuranLangkah = (x: number): string => dkGrup(x, Math.abs(x - Math.round(x)) < 1e-9 ? 0 : x < 10 ? 1 : 0);
/**
 * Nilai langkah dengan satuannya dalam kata awam, mengikuti pemformat mesin: "Rp miliar" → rupiah (Rp200 miliar); satuan "…/tahun" (permintaan) → bilangan besar ("250.000 kunjungan per tahun");
 * lainnya (ukuran proyek, mis. "3 × 1.000 m²") → bilangan ukuran. null bila bukan angka.
 */
export function teksNilaiLangkah(v: number | null | undefined, satuan: string | null | undefined): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const { dasar, per } = bagiSatuan(satuan ?? "");
  const akhiran = per ? ` per ${per}` : "";
  if (/^rp\s*miliar$/i.test(dasar)) return `${rpMiliarLangkah(v)}${akhiran}`;
  if (dasar === "%") return `${ukuranLangkah(v)}%${akhiran}`;
  return `${per === "tahun" ? banyakLangkah(v) : ukuranLangkah(v)}${dasar ? ` ${dasar}` : ""}${akhiran}`;
}
/**
 * "Rp200 miliar → Rp16,7 miliar (turun Rp183 miliar, sekitar 92%)": sekarang → target beserta selisihnya (satu-satunya hitungan sendiri: dua angka dari mesin dikurangkan).
 * Bila hanya satu angka ada, hanya itu yang ditulis ("target ...", "sekarang ..."); keduanya tak ada → null.
 */
export function teksPerubahan(kini: number | null | undefined, target: number | null | undefined, satuan: string | null | undefined): string | null {
  const a = teksNilaiLangkah(kini, satuan), b = teksNilaiLangkah(target, satuan);
  if (a === null && b === null) return null;
  if (a === null) return `target ${b}`;
  if (b === null) return `sekarang ${a}`;
  const selisih = (target as number) - (kini as number);
  if (selisih === 0) return `${a} → ${b} (tidak berubah)`;
  const arah = selisih < 0 ? "turun" : "naik";
  const besar = teksNilaiLangkah(Math.abs(selisih), satuan);
  const pecahan = (kini as number) !== 0 ? Math.abs(selisih / (kini as number)) : null;
  const persen = pecahan === null ? "" : pecahan < 0.005 ? ", kurang dari 1%" : `, sekitar ${Math.round(pecahan * 100)}%`;
  return `${a} → ${b} (${arah} ${besar}${persen})`;
}

// ───────────────────────── Saran agar layak ─────────────────────────
const NAMA_TUAS: Record<TuasSaran, string> = { biaya: "Biaya", permintaan: "Permintaan", kapasitas: "Ukuran proyek", aksi_pendamping: "Total biaya paket", kombinasi: "Gabungan" };
/** Nama awam satu tuas langkah. Nilai di luar kontrak dibaca "Langkah". */
export function namaTuas(t: TuasSaran): string {
  return NAMA_TUAS[t] ?? "Langkah";
}
type MasukanLangkah = Pick<LangkahSaran, "tuas" | "nilaiKini" | "nilaiTarget" | "satuan" | "komponen">;
const komponenSah = (l: Pick<LangkahSaran, "komponen">) => (Array.isArray(l.komponen) ? l.komponen.filter(c => Number.isFinite(c?.nilaiKini) || Number.isFinite(c?.nilaiTarget)) : []);

/** Batas kata kalimat poin langkah; kalimat mesin yang lebih panjang diganti kalimat pendek yang disusun dari angka langkah itu sendiri. */
export const BATAS_KATA_RINGKAS = 24;
function susunDariAngka(l: MasukanLangkah): string | null {
  const komp = komponenSah(l);
  if (komp.length > 0) {
    const bagian = komp.flatMap(c => {
      const t = teksNilaiLangkah(c.nilaiTarget, c.satuan);
      return t === null ? [] : [`${namaTuas(c.tuas).toLowerCase()} ${c.tuas === "biaya" ? "paling banyak" : "sedikitnya"} ${t}`];
    });
    if (bagian.length > 0) return `${besarAwal(bagian.length === 1 ? bagian[0] : `${bagian.slice(0, -1).join(", ")} dan ${bagian[bagian.length - 1]}`)}.`;
  }
  const target = teksNilaiLangkah(l.nilaiTarget, l.satuan);
  if (target === null) return null;
  switch (l.tuas) {
    case "biaya": return `Biaya perlu turun menjadi paling banyak ${target}.`;
    case "permintaan": return `Perlu sedikitnya ${target}.`;
    case "kapasitas": return `Ukuran proyek menjadi ${target}.`;
    case "aksi_pendamping": return `Biaya seluruh paket menjadi ${target}.`;
    default: return null;
  }
}
/**
 * Kalimat satu baris untuk poin langkah (di belakang judul tebal): kalimat pertama dari mesin bila tidak lebih dari 24 kata; bila lebih panjang, disusun dari angka target langkah itu
 * sendiri (nilaiTarget atau komponen); bila angkanya tak ada, kalimat pertama mesin dipakai apa adanya. Tidak ada angka baru.
 */
export function ringkasLangkah(l: MasukanLangkah & Pick<LangkahSaran, "kalimat">): string {
  const pertama = bagiKalimat(l.kalimat)[0] ?? "";
  if (pertama && jumlahKata(pertama) <= BATAS_KATA_RINGKAS) return pertama;
  return susunDariAngka(l) ?? pertama;
}
/** Judul langkah dengan titik di belakangnya (untuk dibaca "Turunkan biaya. Dari Rp200 miliar ..."): titik tidak ditambah bila sudah ada tanda baca. */
export function judulLangkah(judul: string | null | undefined): string {
  const j = awam(judul);
  return j && !/[.!?:]$/.test(j) ? `${j}.` : j;
}
/**
 * Perhitungan satu langkah (isi poin yang dibuka), seluruhnya dari data langkah:
 *  1. "Sekarang → target" (atau satu baris "Syarat: ..." per komponen pada langkah gabungan) dengan selisih dan persennya;
 *  2. "Bila hanya langkah ini dilakukan": hasil dalam kata sehari-hari;
 *  3. "Peluang manfaat menutup biaya" bila dihitung (beserta jumlah simulasi bila diketahui);
 *  4. "Catatan" bila ada.
 */
export function hitungLangkah(l: MasukanLangkah & Pick<LangkahSaran, "hasil" | "peluang" | "catatan">, sampel?: number | null): BarisHitungPoin[] {
  const baris: BarisHitungPoin[] = [];
  const komp = komponenSah(l);
  if (komp.length > 0) {
    for (const c of komp) {
      const t = teksPerubahan(c.nilaiKini, c.nilaiTarget, c.satuan);
      if (t !== null) baris.push({ label: `Syarat: ${namaTuas(c.tuas).toLowerCase()}`, teks: t });
    }
  } else {
    const t = teksPerubahan(l.nilaiKini, l.nilaiTarget, l.satuan);
    if (t !== null) baris.push({ label: l.tuas === "aksi_pendamping" ? "Total biaya sekarang → sesudah" : "Sekarang → target", teks: t });
  }
  baris.push({ label: "Bila hanya langkah ini dilakukan", teks: kalimatHasilLangkah(l.hasil) });
  const p = teksPeluang(l.peluang);
  if (p !== null) {
    const n = typeof sampel === "number" && Number.isFinite(sampel) && sampel > 0 ? ` (dari ${nfBesar.format(sampel)} simulasi)` : "";
    baris.push({ label: "Peluang manfaat menutup biaya", teks: `${p}${n}` });
  }
  const c = awam(l.catatan);
  if (c) baris.push({ label: "Catatan", teks: c });
  return baris;
}

export const ALASAN_TANPA_JALAN_CADANGAN = "Mesin belum menemukan langkah yang membuat proyek ini layak dalam batas yang diperiksa.";
/** Alasan tak ada jalan: dari mesin; bila kosong, kalimat cadangan yang jujur. */
export function alasanTanpaJalan(s: Pick<SaranLayak, "alasanTakAdaJalan">): string {
  return awam(s.alasanTakAdaJalan) || ALASAN_TANPA_JALAN_CADANGAN;
}
/** Catatan kaki jujur tentang cara saran dihitung. */
export function catatanKakiSaran(s: Pick<SaranLayak, "sampel">): string {
  const n = Number.isFinite(s.sampel) && s.sampel > 0 ? ` dengan ${nfBesar.format(s.sampel)} simulasi` : "";
  return `Tiap langkah dihitung ulang${n}; hasilnya perkiraan, bukan jaminan.`;
}
/** Judul daftar langkah menurut keadaan: ada jalan, atau hanya langkah yang membantu tetapi belum cukup. */
export function judulDaftarLangkah(s: Pick<SaranLayak, "adaJalan" | "langkah">): string | null {
  if (s.langkah.length === 0) return null;
  return s.adaJalan ? "Langkah yang bisa ditempuh" : "Langkah yang paling berpengaruh, walau belum cukup";
}
