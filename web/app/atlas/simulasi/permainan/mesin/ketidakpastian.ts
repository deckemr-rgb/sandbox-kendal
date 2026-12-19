// F19: propagasi ketidakpastian Monte Carlo (berbenih tetap), analisis tornado, dan aturan keputusan tertulis (versi 2). Murni dan deterministik.
// JUJUR: ini simulasi kebijakan bersyarat asumsi, BUKAN prediksi dan BUKAN model ML yang dilatih pada data Kendal. Rentang berasal dari rentang
// parameter templat (rendah/dasar/tinggi), disampel segitiga independen; ketergantungan antarparameter tidak dimodelkan.
// Rasio manfaat-biaya dinilai selama UMUR EKONOMIS aset (ekonomi-proyek.ts), bukan horizon tampilan permainan; umur itu sendiri ikut diacak dan masuk tornado.
import type { BiayaImpas, BiayaImpasBersyarat, ItemTornado, KeyakinanData, KondisiKeputusan, KondisiSistem, MasukanSistem, NilaiBerlabel, Persentil, ProyekUmum, Rekomendasi, RingkasanKeputusan, TemplatProyek } from "./dampak-tipe.ts";
import { DISKONTO, KUNCI_DISKONTO, KUNCI_ELASTISITAS, elastisitasTemplat, rantaiKanal, sebabManfaatNol } from "./dampak-turunan.ts";
import { KUNCI_UMUR, nilaiEkonomi, operasiPertama, umurEkonomisDari } from "./ekonomi-proyek.ts";
import { type Ambil, type ParameterTercatat, ambilSkenario, cariAksi, daftarParameter, operasiMulai, simulasiSistem, tambahKapasitas } from "./proyek-umum.ts";
import { dk, dkAdaptif, dkGrup, dkOrang } from "./rumus.ts";

export const SAMPEL_BAWAAN = 400;
export const BENIH_BAWAAN = 20261212;
/**
 * Jumlah simulasi minimum agar peluang P dipakai sebagai DASAR keputusan (kartu proyek). Sapuan 185 kasus peninjau (semua templat × aksi × pengali biaya) terhadap acuan n = 3000, benih bawaan:
 * n = 60: 7 keputusan berbeda, |ΔP| terbesar 0,141; n = 80: 7 dan 0,110; n = 120 (bawaan lama kartu): 3 dan 0,083; n = 400: 0 dan 0,025 (uji `galat-sampel.test.ts`).
 * Pada tiga benih lain (sampel bebas dari acuan) n = 400 memberi 6 dari 555 keputusan berbeda (1,1%) dan |ΔP| terbesar 0,076; semuanya dalam 2 galat baku dari ambang 20% atau 80%, yaitu keputusan yang memang berada di tepi ambang (galat baku ikut ditampilkan).
 * Di bawah ini hasil berlabel `pratinjau` (pratinjau peta, daftar usulan tahap saring, uji cepat).
 */
export const SAMPEL_MIN_KEPUTUSAN = 400;

/**
 * Galat baku peluang P (pecahan 0–1) dari n simulasi independen menurut Agresti–Coull: p̃ = (x + 2) ÷ (n + 4) dengan x = P × n simulasi yang berhasil, galat baku = akar(p̃ × (1 − p̃) ÷ (n + 4)); 0 hanya bila n = 0.
 * Berbeda dari rumus binomial langsung akar(P × (1 − P) ÷ n), nilainya TIDAK PERNAH 0 pada P = 0% atau 100%: di sana rumus langsung runtuh menjadi "pasti" padahal acuan n = 3000 dapat memberi 0,1%.
 * Di tengah (P = 50%, n = 400) keduanya hampir sama (±2,49 lawan ±2,50 poin persentase). Titik peluang (x ÷ n) dan aturan keputusan tidak berubah.
 */
export const galatBakuPeluang = (p: number, n: number): number => {
  if (!(n > 0)) return 0;
  const x = Math.min(1, Math.max(0, p)) * n, pt = (x + 2) / (n + 4);
  return Math.sqrt((pt * (1 - pt)) / (n + 4));
};
const Z95 = 1.959963984540054;
/** Selang kepercayaan 95% Wilson untuk peluang P dari n simulasi: [bawah, atas] pecahan 0–1; [0, 1] bila n = 0 (tanpa simulasi tak ada keterangan). Tidak runtuh di P = 0 atau 1 (n = 400: 0–0,95% dan 99,05–100%). */
export function selangPeluang95(p: number, n: number): [number, number] {
  if (!(n > 0)) return [0, 1];
  const q = Math.min(1, Math.max(0, p)), z2 = Z95 * Z95, d = 1 + z2 / n;
  const pusat = (q + z2 / (2 * n)) / d, sisi = (Z95 * Math.sqrt((q * (1 - q)) / n + z2 / (4 * n * n))) / d;
  return [q <= 0 ? 0 : Math.max(0, pusat - sisi), q >= 1 ? 1 : Math.min(1, pusat + sisi)]; // tepat 0 atau 1 hanya bila tak satu pun/semua simulasi berhasil (tanpa sisa galat pembulatan)
}

/**
 * Peluang P = bagian simulasi (0–1) yang rasio manfaat-biayanya ≥ ambang: rasio PERSIS sama dengan ambang dihitung berhasil (≥, bukan >). 0 bila tanpa simulasi.
 * Satu-satunya definisi P: Monte Carlo (`monteCarlo`) dan biaya impas (`cariPengaliImpas`) memakainya, jadi keduanya tak dapat berbeda dalam menghitung batas.
 */
export const bagianRasioMencapai = (rasio: number[], ambang: number = AMBANG_RASIO): number => (rasio.length > 0 ? rasio.filter(r => r >= ambang).length / rasio.length : 0);

/** Hash FNV-1a 32-bit atas (benih, nomor sampel, kunci) → [0,1). Tidak bergantung pada urutan pemanggilan. */
export function hash01(benih: number, i: number, kunci: string): number {
  let h = 0x811c9dc5 ^ (benih >>> 0);
  const campur = (x: number) => { h ^= x & 0xff; h = Math.imul(h, 0x01000193); h ^= (x >>> 8) & 0xff; h = Math.imul(h, 0x01000193); h ^= (x >>> 16) & 0xff; h = Math.imul(h, 0x01000193); h ^= (x >>> 24) & 0xff; h = Math.imul(h, 0x01000193); };
  campur(i);
  for (let k = 0; k < kunci.length; k++) { h ^= kunci.charCodeAt(k); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Persentil segitiga (a = rendah, c = dasar/modus, b = tinggi) pada peluang u. a = b ⇒ a. */
export function segitiga(u: number, a: number, c: number, b: number): number {
  if (!(b > a)) return a;
  const fc = (c - a) / (b - a);
  return u < fc ? a + Math.sqrt(u * (b - a) * (c - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - c));
}

/** Nilai satu parameter pada sampel ke-i: fungsi murni dari (benih, nomor sampel, kunci). Parameter permintaan dikunci pada skenario (hasil BERSYARAT skenario), lainnya disampel segitiga. */
export function nilaiSampel(benih: number, i: number, skenario: MasukanSistem["skenario"], kunci: string, nb: NilaiBerlabel): number {
  if (kunci.startsWith("permintaan:")) return nb.rentang[skenario];
  const r = nb.rentang;
  return r.tinggi > r.rendah ? segitiga(hash01(benih, i, kunci), r.rendah, r.dasar, r.tinggi) : r.dasar;
}

/** Pengambil sampel ke-i (dimemo per kunci): lihat `nilaiSampel`. */
export function ambilSampel(benih: number, i: number, skenario: MasukanSistem["skenario"]): Ambil {
  const memo = new Map<string, number>();
  return (kunci, nb) => {
    const v = memo.get(kunci);
    if (v !== undefined) return v;
    const x = nilaiSampel(benih, i, skenario, kunci, nb);
    memo.set(kunci, x);
    return x;
  };
}

/** Persentil linear pada larik terurut. */
export function persentil(urut: number[], p: number): number {
  if (urut.length === 0) return 0;
  const idx = p * (urut.length - 1), lo = Math.floor(idx), hi = Math.ceil(idx);
  return urut[lo] + (urut[hi] - urut[lo]) * (idx - lo);
}
export const p103090 = (nilai: number[]): Persentil => { const u = [...nilai].sort((a, b) => a - b); return { p10: persentil(u, 0.1), p50: persentil(u, 0.5), p90: persentil(u, 0.9) }; };

/**
 * Parameter berrentang yang masuk Monte Carlo dan tornado: parameter templat (kecuali kanal dampak turunan), elastisitas biaya (F18b; kunci berawalan "permintaan:" ⇒ terkunci pada skenario
 * rendah/dasar/tinggi, bukan disampel), laju diskonto, dan umur ekonomis aset (kecuali horizon ditetapkan pemanggil). Elastisitas didaftarkan di sini, bukan di `daftarParameter`, karena
 * dampak-turunan.ts sudah mengimpor proyek-umum.ts (impor sebaliknya membuat siklus). Rasio manfaat-biaya TIDAK bergantung pada elastisitas (manfaat pengguna memakai min(c, alt)), sehingga
 * ayunan tornado-nya nol; ia berpengaruh pada indikator `terserap` dan kanal turunan berbasis `tertangani_tambahan`.
 */
export function parameterEkonomi(t: TemplatProyek, horizonDitetapkan = false): ParameterTercatat[] {
  return [
    ...daftarParameter(t).filter(p => !p.kunci.startsWith("kanal:")),
    { kunci: KUNCI_ELASTISITAS, label: "Elastisitas permintaan terhadap biaya (pergeseran ke alternatif)", nb: elastisitasTemplat(t) },
    { kunci: KUNCI_DISKONTO, label: "Laju diskonto", nb: DISKONTO },
    ...(horizonDitetapkan ? [] : [{ kunci: KUNCI_UMUR, label: "Umur ekonomis aset", nb: umurEkonomisDari(t) }]),
  ];
}

/** Id tahap yang dinaikkan kapasitasnya oleh aksi proyek-proyek ini (efek "kapasitas"); kosong bila proyek hanya mengubah kecepatan atau biaya satuan. */
export function tahapDinaikkan(t: TemplatProyek, proyek: ProyekUmum[]): string[] {
  const s = new Set<string>();
  for (const p of proyek) { const a = cariAksi(t, p); if (a) for (const e of a.efek) if (e.jenis === "kapasitas" && e.tahap) s.add(e.tahap); }
  return [...s];
}

/** Indeks tahun (sejak tahun awal) saat dampak penuh: operasi pertama + masa rampa + 1, dijepit pada panjang larik. */
function indeksDampakPenuh(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, panjang: number): number {
  const op = operasiPertama(proyek) ?? m.tahunAwal;
  return Math.min(panjang - 1, Math.max(0, op + t.waktu.rampaTahun + 1 - m.tahunAwal));
}

export interface HasilMonteCarlo {
  sampel: number; benih: number; milidetik: number;
  /** rasio manfaat-biaya selama UMUR EKONOMIS (persentil di antara sampel) */
  rasio: Persentil;
  /** pembanding: rasio pada 10 tahun pertama sejak tahun awal (cara lama; tidak dipakai keputusan) */
  rasioH10: Persentil;
  /** peluang (0–1) rasio manfaat-biaya ≥ 1 di antara sampel */
  peluangRasioMinSatu: number;
  /** persentil seri selisih per indikator per tahun (sepanjang horizon tampilan m.horizon) */
  persentilSeri: Record<string, { p10: number[]; p50: number[]; p90: number[] }>;
  /** rasio tiap sampel (indeks = nomor sampel); dasar peluang dan syarat bersyarat */
  rasioSampel: number[];
  /** nilai kini manfaat dan biaya tiap sampel selama horizon penilaian (rasio_i = pvManfaat_i ÷ pvBiaya_i); bahan biaya impas: seluruh biaya berskala linear terhadap biaya proyek, manfaat tidak bergantung padanya */
  pvManfaatSampel: number[]; pvBiayaSampel: number[];
  /** tahap yang dinaikkan proyek, dan per sampel: apakah tahap itu titik sempit TANPA proyek pada tahun dampak penuh; null bila proyek tak menaikkan kapasitas tahap */
  tahapSasaran: string[]; sasaranSempit: boolean[] | null;
  /** true bila nilai kini biaya nol pada semua sampel (rasio tak terdefinisi) */
  tanpaBiaya: boolean;
}

const INDIKATOR_MC: Array<[string, (k: import("./dampak-tipe.ts").KondisiSistem) => number]> = [
  ["tertangani", k => k.tertangani], ["kapasitas_sistem", k => k.kapasitasSistem], ["utilisasi", k => k.utilisasi], ["antrean_hari", k => k.antreanHari], ["biaya_per_satuan", k => k.biayaPerSatuanLayanan],
];

/**
 * F19: n sampel (≥ 300 bawaan 400), benih tetap ⇒ hasil identik antar-pemanggilan. Rasio per sampel dinilai selama umur ekonomis yang ikut disampel (atau `opsi.horizon` bila ditetapkan).
 * Indikator ruang waktu: persentil per tahun dari selisih dengan − tanpa sepanjang horizon tampilan `m.horizon`.
 */
export function monteCarlo(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, opsi: { sampel?: number; benih?: number; horizon?: number } = {}): HasilMonteCarlo {
  const n = opsi.sampel ?? SAMPEL_BAWAAN, benih = opsi.benih ?? BENIH_BAWAAN;
  const mulai = performance.now();
  const rasio: number[] = [], rasioH10: number[] = [], sasaran: boolean[] = [], pvM: number[] = [], pvB: number[] = [];
  const tahapSasaran = tahapDinaikkan(t, proyek);
  let tanpaBiaya = true;
  const kunciKanal = t.dampakTurunan.map(k => k.id);
  const seri: Record<string, number[][]> = {};
  const siap = (id: string) => (seri[id] ??= Array.from({ length: m.horizon }, () => []));
  for (let s = 0; s < n; s++) {
    const ambil = ambilSampel(benih, s, m.skenario);
    const ev = nilaiEkonomi(t, proyek, m, ambil, { horizon: opsi.horizon });
    rasio.push(ev.utama.rasio); rasioH10.push(ev.h10.rasio); pvM.push(ev.utama.pvManfaat); pvB.push(ev.utama.pvBiaya);
    if (ev.utama.pvBiaya > 0) tanpaBiaya = false;
    if (tahapSasaran.length) sasaran.push(tahapSasaran.includes(ev.tanpa[indeksDampakPenuh(t, proyek, m, ev.tanpa.length)].titikSempit));
    const dengan = ev.dengan.slice(0, m.horizon), tanpa = ev.tanpa.slice(0, m.horizon);
    for (const [id, f] of INDIKATOR_MC) { const a = siap(id); for (let i = 0; i < m.horizon; i++) a[i].push(f(dengan[i]) - f(tanpa[i])); }
    const mp = siap("manfaat_pengguna"); for (let i = 0; i < m.horizon; i++) mp[i].push(ev.tampil.penghematanMiliar[i]);
    // F18b: layanan TERSERAP (tertangani × bagian yang tetap memakai sistem); selisih dengan − tanpa, indikator yang peka terhadap elastisitas biaya
    const ts = siap("terserap"); for (let i = 0; i < m.horizon; i++) ts[i].push(ev.tampil.terserapDengan[i] - ev.tampil.terserapTanpa[i]);
    const kan = rantaiKanal(t, dengan, tanpa, ev.tampil, ambil);
    for (const id of kunciKanal) { const a = siap(id); for (let i = 0; i < m.horizon; i++) a[i].push(kan[id][i]); }
  }
  const persentilSeri: HasilMonteCarlo["persentilSeri"] = {};
  for (const [id, kolom] of Object.entries(seri)) {
    const p10: number[] = [], p50: number[] = [], p90: number[] = [];
    for (const nilai of kolom) { const q = p103090(nilai); p10.push(q.p10); p50.push(q.p50); p90.push(q.p90); }
    persentilSeri[id] = { p10, p50, p90 };
  }
  return {
    sampel: n, benih, milidetik: performance.now() - mulai, rasio: p103090(rasio), rasioH10: p103090(rasioH10), peluangRasioMinSatu: bagianRasioMencapai(rasio), persentilSeri,
    rasioSampel: rasio, pvManfaatSampel: pvM, pvBiayaSampel: pvB, tahapSasaran, sasaranSempit: tahapSasaran.length ? sasaran : null, tanpaBiaya: tanpaBiaya && n > 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Tornado
// ---------------------------------------------------------------------------------------------------------------------------------
/**
 * Sensitivitas satu-per-satu: tiap parameter berrentang dipindah ke rendah dan ke tinggi sementara yang lain di nilai dasar skenario.
 * Pengukur = rasio manfaat-biaya selama umur ekonomis (umur itu sendiri salah satu parameter). Parameter kanal dampak turunan tidak masuk (tidak memengaruhi rasio).
 * Elastisitas biaya (F18b) ikut terdaftar dengan ayunan 0 pada rasio: ia tidak memengaruhi rasio manfaat-biaya, hanya layanan terserap dan kanal turunan (tercatat agar jujur, bukan disembunyikan).
 * Diurutkan menurun menurut ayunan; `pangsaPengaruh` = ayunan/jumlah.
 */
export function tornado(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, opsi: { horizon?: number } = {}): ItemTornado[] {
  const dasar = ambilSkenario(m.skenario);
  const rasioDengan = (ambil: Ambil) => nilaiEkonomi(t, proyek, m, ambil, opsi).utama.rasio;
  const hasilDasar = rasioDengan(dasar);
  const item: ItemTornado[] = [];
  for (const p of parameterEkonomi(t, opsi.horizon !== undefined)) {
    if (!(p.nb.rentang.tinggi > p.nb.rentang.rendah)) continue;
    const ganti = (nilai: number): Ambil => (k, nb) => (k === p.kunci ? nilai : dasar(k, nb));
    const lo = rasioDengan(ganti(p.nb.rentang.rendah)), hi = rasioDengan(ganti(p.nb.rentang.tinggi));
    item.push({ parameter: p.kunci, label: p.label, hasilRendah: lo, hasilDasar, hasilTinggi: hi, ayunan: Math.abs(hi - lo), pangsaPengaruh: 0, status: p.nb.status });
  }
  const total = item.reduce((a, x) => a + x.ayunan, 0);
  for (const x of item) x.pangsaPengaruh = total > 0 ? x.ayunan / total : 0;
  return item.sort((a, b) => b.ayunan - a.ayunan || a.parameter.localeCompare(b.parameter));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Keputusan (aturan v2)
// ---------------------------------------------------------------------------------------------------------------------------------
/** Nomor versi aturan keputusan; naik setiap kali ambang atau urutan evaluasi berubah. v1: p90<1 / p10≥1 / pangsa asumsi>0,5 ⇒ data_kurang. v2: berbasis peluang P; keyakinan data terpisah. */
export const VERSI_ATURAN_KEPUTUSAN = 2;
/** Rasio manfaat-biaya impas: di bawahnya biaya melebihi manfaat. */
export const AMBANG_RASIO = 1;
/** "layak" membutuhkan peluang rasio ≥ 1 sedikitnya sebesar ini (dan p50 ≥ 1). */
export const AMBANG_PELUANG_LAYAK = 0.8;
/** peluang rasio ≥ 1 di bawah ini ⇒ "belum_layak" (juga bila p90 < 1). */
export const AMBANG_PELUANG_BELUM = 0.2;
/** keyakinan data "rendah" bila pangsa ayunan dari angka tak bersumber LEBIH dari ini; "tinggi" bila sama dengan atau di bawah AMBANG_KEYAKINAN_TINGGI. */
export const AMBANG_KEYAKINAN_RENDAH = 0.5;
export const AMBANG_KEYAKINAN_TINGGI = 0.2;

const pct = (x: number) => `${Math.round(100 * x)}%`;
/**
 * Persen peluang untuk tampilan, tanpa tanda %. Bilangan bulat, kecuali (1) 0 < P < 1% atau 99% < P < 100%: desimal, agar nilai yang bukan tepat 0 atau 100 tak tampil sebagai 0 atau 100; dan (2) bila pembulatan ke bilangan
 * bulat jatuh tepat pada ambang keputusan (20% atau 80%) padahal P belum mencapainya: satu desimal yang tetap di bawah ambang (79,8 bukan 80), supaya angka yang tampil tak bertentangan dengan statusnya.
 */
export function persenPeluang(p: number): string {
  const x = 100 * Math.min(1, Math.max(0, p));
  if (x > 0 && x < 1) return x < 0.05 ? dk(Math.max(0.01, Math.round(x * 100) / 100), 2) : dk(Math.round(x * 10) / 10, 1);
  if (x > 99 && x < 100) return x > 99.95 ? dk(Math.min(99.99, Math.floor(x * 100) / 100), 2) : dk(Math.round(x * 10) / 10, 1);
  for (const a of [100 * AMBANG_PELUANG_BELUM, 100 * AMBANG_PELUANG_LAYAK]) {
    if (x < a - 1e-9 && Math.round(x) >= a - 1e-9) { const satu = Math.round(x * 10) / 10; return dk(satu < a - 1e-9 ? satu : Math.floor(x * 10) / 10, 1); }
  }
  return dk(x, 0);
}
/** Peluang di tepi (kurang dari 10 simulasi berhasil atau gagal): pendekatan normal buruk dan galat baku saja menyesatkan, jadi yang ditampilkan selang 95%. */
export const peluangDiTepi = (p: number, n: number): boolean => n > 0 && Math.min(Math.min(1, Math.max(0, p)) * n, n - Math.min(1, Math.max(0, p)) * n) < 10;
const bulatKeluar = (v: number, arah: "bawah" | "atas"): string => { const t = arah === "bawah" ? Math.floor(v * 10 + 1e-9) / 10 : Math.ceil(v * 10 - 1e-9) / 10; return Number.isInteger(t) ? String(t) : dk(t, 1); };
/** Selang 95% Wilson sebagai teks persen dibulatkan ke LUAR satu desimal (tak pernah lebih sempit dari yang dihitung): "0–1" atau "99–100". */
export function teksSelangPeluang(p: number, n: number): string {
  const [lo, hi] = selangPeluang95(p, n);
  return `${bulatKeluar(100 * lo, "bawah")}–${bulatKeluar(100 * hi, "atas")}`;
}
/** Peluang siap tampil beserta ketidakpastiannya: "66% (± 2,4 poin)" di tengah; "0% (selang 95%: 0–1%)" atau "100% (selang 95%: 99–100%)" di tepi; "" bila tanpa simulasi. */
export function teksPeluang(p: number, n: number): string {
  if (!(n > 0)) return "";
  return peluangDiTepi(p, n) ? `${persenPeluang(p)}% (selang 95%: ${teksSelangPeluang(p, n)}%)` : `${persenPeluang(p)}% (± ${dk(100 * galatBakuPeluang(p, n), 1)} poin)`;
}
/**
 * Teks aturan keputusan untuk keputusan yang dihitung dari `n` simulasi: menyebut n, galat baku peluang (terbesar di P = 50%), dan bahwa n kurang dari SAMPEL_MIN_KEPUTUSAN hanya pratinjau.
 * Dua kalimat tetap ("P = peluang rasio ≥ 1 di antara simulasi." dan pola "P < N%"/"P ≥ N%") diubah menjadi kata sehari-hari oleh antarmuka, jadi bunyinya tidak diubah.
 */
export const aturanKeputusan = (n: number): string =>
  `Aturan keputusan versi ${VERSI_ATURAN_KEPUTUSAN}. Rasio manfaat-biaya = nilai kini manfaat pengguna ÷ nilai kini biaya konstruksi dan operasi (diskonto 6–12%), dinilai selama umur ekonomis aset ` +
  `(bukan 10 tahun permainan; tanpa nilai sisa) pada ${n} simulasi berbenih tetap${n > 0 && n < SAMPEL_MIN_KEPUTUSAN ? ` (PRATINJAU cepat: kurang dari ${SAMPEL_MIN_KEPUTUSAN} simulasi, bukan dasar keputusan)` : ""}. P = peluang rasio ≥ 1 di antara simulasi. ` +
  `Karena P dihitung dari ${n} simulasi, ia mengandung galat penarikan sampel: galat baku (cara Agresti–Coull, tak pernah nol) = akar dari P' × (1 − P') ÷ (${n} + 4) dengan P' = (x + 2) ÷ (${n} + 4) untuk x simulasi yang berhasil${n > 0 ? `, paling besar ±${dk(100 * galatBakuPeluang(0.5, n), 1)} poin persentase` : ""}; ` +
  `di tepi (kurang dari 10 simulasi berhasil atau gagal) yang ditampilkan selang 95% Wilson, bukan "± 0". ` +
  `Peluang yang dekat ambang bisa berpindah status bila simulasi diulang dengan benih lain. ` +
  `belum_layak bila 90% simulasi di bawah 1 (p90 < 1) atau P < ${pct(AMBANG_PELUANG_BELUM)}; layak bila P ≥ ${pct(AMBANG_PELUANG_LAYAK)} dan p50 ≥ 1; selain itu layak_bersyarat, dengan syarat tertulis ` +
  `(tahap yang harus menjadi titik sempit, atau parameter paling berpengaruh, beserta peluangnya). Keyakinan data dilaporkan terpisah dan tidak mengubah status: rendah bila lebih dari ${pct(AMBANG_KEYAKINAN_RENDAH)} ` +
  `ayunan hasil berasal dari angka tak bersumber (asumsi), tinggi bila ${pct(AMBANG_KEYAKINAN_TINGGI)} atau kurang. data_kurang hanya bila hasil tak dapat dihitung (tanpa proyek, biaya nol, atau simulasi tak dijalankan).`;
/** Teks aturan pada jumlah simulasi bawaan (`SAMPEL_BAWAAN`). */
export const ATURAN_KEPUTUSAN = aturanKeputusan(SAMPEL_BAWAAN);
export const CATATAN_JUJUR = "Ini simulasi bersyarat asumsi, bukan prediksi, dan bukan model pembelajaran mesin yang dilatih pada data Kendal. Manfaat yang dihitung hanya penghematan biaya pengguna selama umur ekonomis aset; nilai sisa (tidak ditambahkan), dampak lingkungan, dan nilai waktu yang belum terukur tidak ikut.";

/**
 * Aturan keputusan tertulis (F19, versi 2). Urutan: p90 < 1 atau P < 20% ⇒ belum_layak; P ≥ 80% dan p50 ≥ 1 ⇒ layak; selain itu layak_bersyarat.
 * `peluang` = P(rasio ≥ 1) di antara simulasi. Kualitas data TIDAK memengaruhi status (lihat `tentukanKeyakinanData`).
 */
export function tentukanRekomendasi(rasio: Persentil, peluang: number): Rekomendasi {
  if (rasio.p90 < AMBANG_RASIO || peluang < AMBANG_PELUANG_BELUM) return "belum_layak";
  if (peluang >= AMBANG_PELUANG_LAYAK && rasio.p50 >= AMBANG_RASIO) return "layak";
  return "layak_bersyarat";
}

/** Keyakinan data dari pangsa ayunan hasil yang berasal dari angka berstatus asumsi: > 0,5 rendah; ≤ 0,2 tinggi; selain itu sedang. */
export function tentukanKeyakinanData(pangsaAsumsi: number): KeyakinanData {
  if (pangsaAsumsi > AMBANG_KEYAKINAN_RENDAH) return "rendah";
  if (pangsaAsumsi <= AMBANG_KEYAKINAN_TINGGI) return "tinggi";
  return "sedang";
}

/** Kalimat jujur tentang keyakinan data; tidak pernah mengklaim data nyata Kendal. */
export function kalimatKeyakinan(k: KeyakinanData, pangsaAsumsi: number): string {
  const p = `${dk(100 * pangsaAsumsi, 0)}%`;
  if (k === "rendah") return `Keyakinan data rendah: ${p} ayunan hasil berasal dari angka tak bersumber, jadi hasil ini berdasarkan asumsi, belum terverifikasi data.`;
  if (k === "sedang") return `Keyakinan data sedang: ${p} ayunan hasil berasal dari angka tak bersumber; sisanya estimasi dari sumber yang belum diverifikasi pada data Kendal, jadi hasil ini masih berdasarkan asumsi dan estimasi.`;
  return `Keyakinan data tinggi: hanya ${p} ayunan hasil berasal dari angka tak bersumber, tetapi ini tetap simulasi bersyarat asumsi, bukan prediksi.`;
}

/** Pangsa ayunan rasio (tornado) yang berasal dari parameter berstatus asumsi, 0–1. Bila tak ada ayunan sama sekali: pangsa parameter berstatus asumsi menurut jumlah; tanpa parameter: 1 (tak diketahui ⇒ rendah). */
export function pangsaAsumsiTornado(torn: ItemTornado[]): number {
  const total = torn.reduce((a, x) => a + x.ayunan, 0);
  if (total > 0) return torn.filter(x => x.status === "asumsi").reduce((a, x) => a + x.ayunan, 0) / total;
  return torn.length ? torn.filter(x => x.status === "asumsi").length / torn.length : 1;
}

const bagi = (a: number, b: number) => (b > 0 ? a / b : 0);
/** Peluang rasio ≥ 1 di antara sampel yang syaratnya terpenuhi (ya) dan tidak (tidak), serta jumlahnya. */
function peluangBersyarat(rasio: number[], syarat: boolean[]) {
  let nYa = 0, layakYa = 0, nTidak = 0, layakTidak = 0;
  rasio.forEach((r, i) => { if (syarat[i]) { nYa++; if (r >= AMBANG_RASIO) layakYa++; } else { nTidak++; if (r >= AMBANG_RASIO) layakTidak++; } });
  return { pc: bagi(nYa, rasio.length), ya: bagi(layakYa, nYa), tidak: bagi(layakTidak, nTidak), nYa, nTidak };
}
const angka = (x: number) => (Math.abs(x) >= 1000 ? dkOrang(x) : dkAdaptif(x, 2));

/**
 * Syarat "titik sempit": tahap yang dinaikkan proyek harus menjadi titik sempit sistem (mis. "layak bila tahap Terminal menjadi titik sempit — peluang 80%").
 * `sasaran[i]` = apakah syarat terpenuhi pada sampel i. null bila syarat selalu atau tak pernah terpenuhi (tidak informatif) atau larik tak sejajar.
 */
export function kondisiDariTahap(rasio: number[], sasaran: boolean[], tahap: Array<{ id: string; label: string }>): KondisiKeputusan | null {
  if (!rasio.length || sasaran.length !== rasio.length || !tahap.length) return null;
  const c = peluangBersyarat(rasio, sasaran);
  if (c.nYa === 0 || c.nTidak === 0) return null;
  const nama = tahap.map(h => h.label).join(" atau ");
  return {
    jenis: "titik_sempit", rujukan: tahap.map(h => h.id), peluangSyarat: c.pc, peluangLayakBilaTerpenuhi: c.ya, peluangLayakBilaTidak: c.tidak,
    kalimat: `Layak bila tahap ${nama} menjadi titik sempit sistem: peluang ${dk(100 * c.pc, 0)}% pada simulasi; bila ya, manfaat ≥ biaya pada ${dk(100 * c.ya, 0)}% simulasi, bila titik sempit di tahap lain hanya ${dk(100 * c.tidak, 0)}%.`,
  };
}

/**
 * Syarat "parameter": parameter paling berpengaruh harus berada di sisi menguntungkan (arah "tinggi": ≥ nilai dasar; "rendah": ≤ nilai dasar).
 * `nilai[i]` = nilai parameter pada sampel i. null bila syarat selalu atau tak pernah terpenuhi atau larik tak sejajar.
 */
export function kondisiDariParameter(rasio: number[], nilai: number[], p: { kunci: string; label: string; dasar: number; arah: "tinggi" | "rendah" }): KondisiKeputusan | null {
  if (!rasio.length || nilai.length !== rasio.length) return null;
  const c = peluangBersyarat(rasio, nilai.map(v => (p.arah === "tinggi" ? v >= p.dasar : v <= p.dasar)));
  if (c.nYa === 0 || c.nTidak === 0) return null;
  const sisi = p.arah === "tinggi" ? "di atas atau sama dengan" : "di bawah atau sama dengan";
  return {
    jenis: "parameter", rujukan: [p.kunci], peluangSyarat: c.pc, peluangLayakBilaTerpenuhi: c.ya, peluangLayakBilaTidak: c.tidak,
    kalimat: `Layak bila "${p.label}" ${sisi} nilai dasar (${angka(p.dasar)}): peluang ${dk(100 * c.pc, 0)}% pada simulasi; bila ya, manfaat ≥ biaya pada ${dk(100 * c.ya, 0)}% simulasi, bila tidak hanya ${dk(100 * c.tidak, 0)}%.`,
  };
}

/** Parameter tornado paling berpengaruh yang benar-benar disampel (bukan permintaan yang dikunci skenario) → syarat "parameter"; null bila tak ada yang informatif. */
export function kondisiParameterTeratas(t: TemplatProyek, torn: ItemTornado[], mc: Pick<HasilMonteCarlo, "benih" | "rasioSampel">, m: MasukanSistem, horizonDitetapkan = false): KondisiKeputusan | null {
  const peta = new Map(parameterEkonomi(t, horizonDitetapkan).map(p => [p.kunci, p]));
  for (const x of torn) {
    if (!(x.ayunan > 0)) break;
    const p = peta.get(x.parameter);
    if (!p || x.parameter.startsWith("permintaan:")) continue;
    const nilai = mc.rasioSampel.map((_, s) => nilaiSampel(mc.benih, s, m.skenario, p.kunci, p.nb));
    const k = kondisiDariParameter(mc.rasioSampel, nilai, { kunci: p.kunci, label: p.label, dasar: p.nb.rentang.dasar, arah: x.hasilTinggi >= x.hasilRendah ? "tinggi" : "rendah" });
    if (k) return k;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Biaya impas (T2)
// ---------------------------------------------------------------------------------------------------------------------------------
/** Rasio tiap sampel bila SELURUH biaya proyek (konstruksi dan operasi) dikalikan `pengali`: manfaat tak bergantung pada biaya, biaya berskala linear (opex = rasio × biaya proyek); biaya nol ⇒ rasio 0, sama dengan hitungEkonomi. */
export const rasioDenganPengaliBiaya = (pvManfaat: number[], pvBiaya: number[], pengali: number): number[] => pvManfaat.map((m, i) => (pvBiaya[i] > 0 && pengali > 0 ? m / (pengali * pvBiaya[i]) : 0));

/** Sasaran biaya impas: "layak" (status layak) atau "bersyarat" (sedikitnya layak bersyarat, yaitu bukan belum_layak: P ≥ ambang belum layak dan p90 ≥ 1 menurut aturan v2). */
export type SasaranImpas = "layak" | "bersyarat";

/** Apakah status pada rasio per sampel (biaya dikali `pengali`) mencapai sasaran: sama dengan `tentukanRekomendasi` (bukan aturan kedua). Monoton: pengali naik ⇒ P dan p90 turun ⇒ status memburuk. */
function memenuhiPadaPengali(pvManfaat: number[], pvBiaya: number[], pengali: number, sasaran: SasaranImpas): boolean {
  const r = rasioDenganPengaliBiaya(pvManfaat, pvBiaya, pengali);
  if (r.length === 0) return false;
  const rek = tentukanRekomendasi(p103090(r), bagianRasioMencapai(r));
  return sasaran === "layak" ? rek === "layak" : rek !== "belum_layak";
}

/**
 * Pengali biaya terbesar yang masih memberi status "layak" pada simulasi yang SAMA (bilangan acak bersama): pencarian bagi-dua atas predikat yang monoton (biaya naik ⇒ rasio tiap sampel turun ⇒ P dan rasio tengah turun).
 * Mengembalikan batas bawah pencarian, yaitu nilai yang TERBUKTI layak (P pada pengali ini ≥ ambang layak; pada 1,05× pengali ini sudah tidak layak karena P hanya berubah di nilai rasio sampel). null bila tak ada pengali positif
 * yang layak (manfaat positif pada kurang dari ambang layak simulasi, jadi biaya bukan penentunya).
 */
export function cariPengaliImpas(pvManfaat: number[], pvBiaya: number[], sasaran: SasaranImpas = "layak"): number | null {
  if (!pvManfaat.length || pvManfaat.length !== pvBiaya.length) return null;
  const kecil = 1e-9;
  if (!memenuhiPadaPengali(pvManfaat, pvBiaya, kecil, sasaran)) return null;
  let lo = kecil, hi = 1, jaga = 0;
  while (memenuhiPadaPengali(pvManfaat, pvBiaya, hi, sasaran) && jaga++ < 200) { lo = hi; hi *= 2; }
  if (jaga >= 200) return null; // tak terbatas (tak mungkin pada biaya positif); jangan klaim angka
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (memenuhiPadaPengali(pvManfaat, pvBiaya, mid, sasaran)) lo = mid; else hi = mid; }
  return lo;
}

const rupiahBiaya = (miliar: number): string => {
  const a = Math.abs(miliar);
  return a >= 0.9995 ? `Rp${dkGrup(a, 2)} miliar` : a === 0 ? "Rp0" : `Rp${dkOrang(Math.max(1, Math.round(a * 1000)))} juta`;
};

/**
 * Biaya impas sebuah keputusan dari nilai kini manfaat dan biaya per sampel (monteCarlo.pvManfaatSampel/pvBiayaSampel, atau padanannya pada jalur akses) dan biaya total kini (Rp miliar).
 * Tidak menyetel ambang: hanya biaya yang digeser pada simulasi yang sama. `kalimat` tanpa lambang statistik.
 */
export function hitungBiayaImpas(pvManfaat: number[], pvBiaya: number[], biayaKiniMiliar: number): BiayaImpas {
  const n = pvManfaat.length;
  const bagian = n > 0 ? pvManfaat.filter((m, i) => m > 0 && pvBiaya[i] > 0).length / n : 0;
  const tidakBisa = (alasan: string): BiayaImpas => ({ biayaMaksMiliar: null, pengali: null, biayaKiniMiliar, sudahLayak: false, pangsaManfaatPositif: bagian, sebab: "tak_dapat_dihitung", kalimat: `Biaya impas belum dapat dihitung: ${alasan}`, bersyarat: null });
  if (!(biayaKiniMiliar > 0)) return tidakBisa("biaya proyek nol atau belum ada proyek.");
  if (n === 0) return tidakBisa("tidak ada simulasi yang dijalankan.");
  if (!pvBiaya.some(x => x > 0)) return tidakBisa("biaya proyek bernilai nol pada semua simulasi.");
  const pengali = cariPengaliImpas(pvManfaat, pvBiaya, "layak");
  const bersyarat = hitungImpasBersyarat(pvManfaat, pvBiaya, biayaKiniMiliar, bagian);
  if (pengali === null) {
    return { biayaMaksMiliar: null, pengali: null, biayaKiniMiliar, sudahLayak: false, pangsaManfaatPositif: bagian, sebab: "manfaat_kurang_sering", bersyarat,
      kalimat: `Biaya bukan penentu proyek ini: bahkan bila biayanya nol, manfaat pengguna hanya positif pada ${persenPeluang(bagian)}% simulasi (perlu sedikitnya ${pct(AMBANG_PELUANG_LAYAK)}), jadi menurunkan biaya saja tidak membuatnya layak.` };
  }
  const biayaMaks = pengali * biayaKiniMiliar, sudah = memenuhiPadaPengali(pvManfaat, pvBiaya, 1, "layak");
  return {
    biayaMaksMiliar: biayaMaks, pengali, biayaKiniMiliar, sudahLayak: sudah, pangsaManfaatPositif: bagian, sebab: null, bersyarat,
    kalimat: sudah
      ? `Proyek ini sudah layak pada biaya ${rupiahBiaya(biayaKiniMiliar)}; ia tetap layak sampai biayanya ${rupiahBiaya(biayaMaks)} (${dk(pengali, 2)} kali biaya kini), dengan angka lain tetap sama.`
      : `Proyek ini baru layak bila biayanya paling banyak ${rupiahBiaya(biayaMaks)} (kini ${rupiahBiaya(biayaKiniMiliar)}), dengan angka lain tetap sama.`,
  };
}

/**
 * Batas kedua biaya impas: biaya tertinggi yang masih membuat keputusan sedikitnya "layak bersyarat" (bukan belum layak) pada simulasi yang sama, dengan pencarian bagi-dua yang sama dan tanpa mengubah ambang.
 * null-angka bila bahkan pada biaya nol manfaat pengguna positif pada kurang dari ambang belum layak simulasi.
 */
function hitungImpasBersyarat(pvManfaat: number[], pvBiaya: number[], biayaKiniMiliar: number, bagianPositif: number): BiayaImpasBersyarat {
  const pengali = cariPengaliImpas(pvManfaat, pvBiaya, "bersyarat");
  if (pengali === null) {
    return { biayaMaksMiliar: null, pengali: null, sudahTerpenuhi: false, sebab: "manfaat_kurang_sering",
      kalimat: `Walau biayanya nol, manfaat pengguna hanya positif pada ${persenPeluang(bagianPositif)}% simulasi (layak bersyarat perlu sedikitnya ${pct(AMBANG_PELUANG_BELUM)}), jadi bukan biaya yang menghalangi: manfaatnya sendiri terlalu jarang muncul.` };
  }
  const biayaMaks = pengali * biayaKiniMiliar, sudah = memenuhiPadaPengali(pvManfaat, pvBiaya, 1, "bersyarat");
  return {
    biayaMaksMiliar: biayaMaks, pengali, sudahTerpenuhi: sudah, sebab: null,
    kalimat: sudah
      ? `Proyek ini sedikitnya layak bersyarat pada biaya ${rupiahBiaya(biayaKiniMiliar)} dan tetap begitu sampai biayanya ${rupiahBiaya(biayaMaks)} (${dk(pengali, 2)} kali biaya kini), dengan angka lain tetap sama.`
      : `Proyek ini baru bisa dipertimbangkan (layak bersyarat) bila biayanya paling banyak ${rupiahBiaya(biayaMaks)} (kini ${rupiahBiaya(biayaKiniMiliar)}), dengan angka lain tetap sama.`,
  };
}

const judul: Record<Rekomendasi, string> = {
  layak: `Layak: manfaat melebihi biaya pada sedikitnya ${pct(AMBANG_PELUANG_LAYAK)} simulasi, dan rasio tengah di atas 1.`,
  layak_bersyarat: "Layak bersyarat: manfaat bisa melebihi biaya, tetapi hanya bila syarat tertentu terpenuhi.",
  belum_layak: `Belum layak: manfaat pengguna belum menutup biaya pada lebih dari ${pct(1 - AMBANG_PELUANG_BELUM)} simulasi.`,
  data_kurang: "Belum bisa dihitung: tidak ada proyek, biaya, atau simulasi yang dapat dinilai.",
};

/** Judul rekomendasi untuk UI dan ringkasan proyek akses (ringkasan-proyek.ts). */
export const JUDUL_REKOMENDASI = judul;

/** Bahan umum penyusun keputusan; dipakai jalur templat (ringkasanKeputusan) dan jalur akses ΔΦ (ringkasan-proyek.ts) agar teks dan aturan sama. */
export interface MasukanKeputusanUmum {
  /** false ⇒ rekomendasi data_kurang dengan `alasanTakAda` */
  ada: boolean; alasanTakAda?: string;
  rasio: Persentil; rasioH10: Persentil; peluang: number;
  torn: ItemTornado[];
  /** dipanggil hanya bila hasilnya layak_bersyarat */
  kondisi: () => KondisiKeputusan | null;
  /** kalimat sebab khusus jenis proyek, urut kepentingan (mis. titik sempit bergeser, proyek bukan di titik sempit) */
  sebab: string[];
  /** catatan templat yang ikut sebagai data yang perlu dilengkapi */
  catatanSyarat: string[];
  /** peringatan bila proyek menambah tahap yang bukan titik sempit (lihat RingkasanKeputusan.peringatanTitikSempit); null bila tidak ada */
  peringatanTitikSempit: string | null;
  /** bagian kapasitas tambahan yang terpakai (lihat RingkasanKeputusan.pangsaKapasitasTerpakai); null bila tak dapat dihitung. Bahan baku kalimat ada di `sebab` pemanggil. */
  pangsaKapasitasTerpakai?: number | null;
  titikSempitSetelah: string; titikSempitSebelum: string;
  horizonEkonomi: number; horizonDariUmur: boolean; umurEkonomis: NilaiBerlabel; tahunAwal: number;
  /** "pengguna" (penghematan biaya pengguna templat) atau "warga" (nilai kunjungan ΔΦ) */
  subjek: "pengguna" | "warga";
  /** jumlah simulasi di balik `rasio` dan `peluang` (0 bila tak ada); menentukan galat baku peluang dan penanda pratinjau */
  sampel: number;
  /** biaya impas yang sudah dihitung pemanggil (hitungBiayaImpas) dari nilai kini per sampel; null/tanpa nilai bila tak dapat dihitung */
  biayaImpas?: BiayaImpas | null;
}

/**
 * Merakit RingkasanKeputusan dari bahan umum. Tiga alasan pertama (yang tampil di kartu): (1) angka tengah, rentang, dan peluang; (2) sebab atau syarat; (3) keyakinan data (kalimat jujur).
 */
export function susunKeputusan(x: MasukanKeputusanUmum): RingkasanKeputusan {
  const pangsaAsumsi = pangsaAsumsiTornado(x.torn);
  const keyakinan = tentukanKeyakinanData(pangsaAsumsi);
  const rek: Rekomendasi = x.ada ? tentukanRekomendasi(x.rasio, x.peluang) : "data_kurang";
  const kondisi = rek === "layak_bersyarat" ? x.kondisi() : null;
  const r = x.rasio;
  let alasan: string[];
  if (!x.ada) alasan = [x.alasanTakAda ?? "Hasil tidak dapat dihitung."];
  else {
    const rentang = x.horizonDariUmur ? `umur ekonomis aset (±${dk(x.umurEkonomis.rentang.dasar, 0)} tahun operasi)` : `${x.horizonEkonomi} tahun sejak ${x.tahunAwal} (horizon ditetapkan pemanggil)`;
    const galat = galatBakuPeluang(x.peluang, x.sampel), pratinjau = x.sampel > 0 && x.sampel < SAMPEL_MIN_KEPUTUSAN;
    const angkaUtama = `Perkiraan tengah: manfaat ${x.subjek} bernilai ${dk(r.p50, 2)} kali biaya selama ${rentang} (80% simulasi antara ${dk(r.p10, 2)} dan ${dk(r.p90, 2)}); peluang manfaat ≥ biaya ${persenPeluang(x.peluang)}% (${peluangDiTepi(x.peluang, x.sampel) ? `selang 95%: ${teksSelangPeluang(x.peluang, x.sampel)}%` : `galat baku sekitar ±${dk(100 * galat, 1)} poin persentase`} pada ${x.sampel} simulasi${pratinjau ? `: PRATINJAU cepat, bukan dasar keputusan` : ""}).`;
    const sebab = [...(kondisi ? [kondisi.kalimat] : []), ...x.sebab];
    if (!sebab.length && rek === "layak_bersyarat") sebab.push("Syarat khusus belum dapat dirumuskan; lihat parameter paling berpengaruh pada risiko utama.");
    const pembanding = `Pembanding 10 tahun pertama sejak ${x.tahunAwal}: rasio tengah ${dk(x.rasioH10.p50, 2)} (cara lama, memotong manfaat jauh sebelum aset habis dipakai); tidak dipakai untuk keputusan.`;
    alasan = [angkaUtama, ...sebab.slice(0, 1), kalimatKeyakinan(keyakinan, pangsaAsumsi), ...sebab.slice(1), pembanding];
  }
  const risiko = x.torn.slice(0, 3).map(i => `${i.label}: rasio berayun dari ${dk(i.hasilRendah, 2)} ke ${dk(i.hasilTinggi, 2)} (status ${i.status}).`);
  const syarat = x.torn.filter(i => i.status === "asumsi").slice(0, 3).map(i => `Ganti "${i.label}" dengan data teramati (sekarang asumsi).`);
  for (const c of x.catatanSyarat.slice(0, 2)) if (!c.startsWith("Simulasi bersyarat")) syarat.push(c);
  return {
    rekomendasi: rek, judul: judul[rek], alasan, rasioManfaatBiaya: r,
    titikSempitSetelah: x.titikSempitSetelah, titikSempitSebelum: x.titikSempitSebelum,
    risikoUtama: risiko, syaratData: syarat, pangsaAsumsiTakBersumber: pangsaAsumsi, aturan: aturanKeputusan(x.sampel > 0 ? x.sampel : SAMPEL_BAWAAN), catatanJujur: CATATAN_JUJUR,
    versiAturan: VERSI_ATURAN_KEPUTUSAN, peluangRasioMinSatu: x.peluang, keyakinanData: keyakinan, kondisi,
    horizonEkonomiTahun: x.horizonEkonomi, horizonDariUmurEkonomis: x.horizonDariUmur, umurEkonomis: x.umurEkonomis, rasioManfaatBiayaH10: x.rasioH10,
    peringatanTitikSempit: x.peringatanTitikSempit, pangsaKapasitasTerpakai: x.pangsaKapasitasTerpakai ?? null,
    sampel: x.sampel, peluangGalatBaku: galatBakuPeluang(x.peluang, x.sampel), peluangSelang95: selangPeluang95(x.peluang, x.sampel), peluangTeks: teksPeluang(x.peluang, x.sampel), pratinjau: x.sampel > 0 && x.sampel < SAMPEL_MIN_KEPUTUSAN, biayaImpas: x.ada ? (x.biayaImpas ?? null) : null,
  };
}

export interface BahanKeputusan {
  t: TemplatProyek; proyek: ProyekUmum[]; m: MasukanSistem;
  mc: HasilMonteCarlo; torn: ItemTornado[];
  akhirDengan: { titikSempit: string }; akhirTanpa: { titikSempit: string };
  /** keadaan dengan/tanpa proyek sepanjang horizon penilaian (bukan hanya tampilan): dasar kalimat "mengapa manfaat nol" bila manfaat pengguna nol pada skenario dasar */
  dengan?: KondisiSistem[]; tanpa?: KondisiSistem[];
  /** horizon penilaian dasar (tahun sejak tahun awal) dan apakah berasal dari umur ekonomis templat */
  horizonEkonomi: number; horizonDariUmur: boolean;
}

/** Dampak tiap proyek bila dipasang sendirian pada akhir horizon: kenaikan kapasitas sistem relatif; dipakai alasan "tidak berdampak karena bukan titik sempit". */
export function dampakPerProyek(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem): Array<{ proyek: ProyekUmum; kenaikanKapasitas: number; tahapSempitAwal: string; tahapSasaran: string; adaEfekKapasitas: boolean }> {
  const ambil = ambilSkenario(m.skenario);
  const tanpa = simulasiSistem(t, [], m, ambil);
  const hasil: Array<{ proyek: ProyekUmum; kenaikanKapasitas: number; tahapSempitAwal: string; tahapSasaran: string; adaEfekKapasitas: boolean }> = [];
  for (const p of proyek) {
    const a = cariAksi(t, p);
    if (!a) continue;
    const sendiri = simulasiSistem(t, [p], m, ambil);
    const i = Math.min(m.horizon - 1, Math.max(0, operasiMulai(p) + t.waktu.rampaTahun + 1 - m.tahunAwal));
    const base = tanpa[i].kapasitasSistem;
    hasil.push({ proyek: p, kenaikanKapasitas: base > 0 ? sendiri[i].kapasitasSistem / base - 1 : 0, tahapSempitAwal: tanpa[i].titikSempit, tahapSasaran: a.tahapSasaran, adaEfekKapasitas: a.efek.some(e => e.jenis === "kapasitas") });
  }
  return hasil;
}

/** Kenaikan relatif kapasitas sistem bila SEMUA proyek dipasang bersama (pada tahun semua proyek sudah beroperasi penuh, dijepit ke horizon tampilan); 0 bila tak ada kapasitas awal. */
export function kenaikanKapasitasPaket(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem): number {
  if (!proyek.length) return 0;
  const ambil = ambilSkenario(m.skenario);
  const dengan = simulasiSistem(t, proyek, m, ambil), tanpa = simulasiSistem(t, [], m, ambil);
  const i = Math.min(m.horizon - 1, Math.max(0, Math.max(...proyek.map(operasiMulai)) + t.waktu.rampaTahun + 1 - m.tahunAwal));
  const base = tanpa[i].kapasitasSistem;
  return base > 0 ? dengan[i].kapasitasSistem / base - 1 : 0;
}

/** Di bawah ini bagian kapasitas tambahan yang terpakai dianggap rendah (proyek terlalu besar bagi sistemnya) dan dijelaskan pada alasan keputusan. */
export const AMBANG_PANGSA_TERPAKAI = 0.5;

export interface PangsaTerpakai { pangsa: number; tambahan: number; tahapSasaran: string; tahapPembatas: string; kapasitasPembatas: number }

/**
 * Bagian kapasitas tambahan proyek (pada satu tahap sasaran, koefisien dasar, rampa penuh) yang benar-benar menaikkan kapasitas SISTEM: naik sistem ÷ tambahan tahap. Kapasitas sistem = min tahap, jadi
 * tambahan di atas kapasitas tahap berikutnya menganggur. null bila proyek tak menaikkan kapasitas, menaikkan lebih dari satu tahap (angka gabungan menyesatkan), atau tak ada tambahan.
 */
export function pangsaKapasitasTerpakai(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem): PangsaTerpakai | null {
  const sasaran = tahapDinaikkan(t, proyek);
  if (sasaran.length !== 1) return null;
  let tambahan = 0;
  for (const p of proyek) {
    const a = cariAksi(t, p);
    if (a) for (const e of a.efek) if (e.jenis === "kapasitas" && e.tahap === sasaran[0]) tambahan += tambahKapasitas(e, p.besaran, e.koefisien.dasar);
  }
  if (!(tambahan > 0)) return null;
  const ambil = ambilSkenario(m.skenario);
  const dengan = simulasiSistem(t, proyek, m, ambil), tanpa = simulasiSistem(t, [], m, ambil);
  const i = Math.min(dengan.length - 1, Math.max(0, Math.max(...proyek.map(operasiMulai)) + t.waktu.rampaTahun + 1 - m.tahunAwal));
  const naik = dengan[i].kapasitasSistem - tanpa[i].kapasitasSistem;
  return { pangsa: Math.min(1, Math.max(0, naik / tambahan)), tambahan, tahapSasaran: sasaran[0], tahapPembatas: dengan[i].titikSempit, kapasitasPembatas: dengan[i].kapasitasTahap[dengan[i].titikSempit] };
}

export function ringkasanKeputusan(b: BahanKeputusan): RingkasanKeputusan {
  const { t, mc, torn } = b;
  const label = (id: string) => t.tahap.find(h => h.id === id)?.label ?? id;
  const ada = b.proyek.length > 0 && mc.sampel > 0 && !mc.tanpaBiaya;
  const sebab: string[] = [];
  let alasanTakAda: string | undefined, peringatan: string | null = null, pangsaTerpakai: number | null = null;
  if (b.proyek.length === 0) alasanTakAda = "Belum ada proyek terpasang; tidak ada yang dinilai.";
  else if (mc.sampel === 0) alasanTakAda = "Simulasi ketidakpastian tidak dijalankan, jadi rasio manfaat-biaya belum dapat dinilai.";
  else if (mc.tanpaBiaya) alasanTakAda = "Biaya proyek (konstruksi dan operasi) bernilai nol, jadi rasio manfaat-biaya tidak terdefinisi.";
  else {
    const terpakai = pangsaKapasitasTerpakai(t, b.proyek, b.m);
    if (terpakai) {
      pangsaTerpakai = terpakai.pangsa;
      if (terpakai.pangsa < AMBANG_PANGSA_TERPAKAI && terpakai.tahapPembatas !== terpakai.tahapSasaran) {
        sebab.push(`Hanya ${dk(100 * terpakai.pangsa, 0)}% kapasitas yang ditambahkan pada ${label(terpakai.tahapSasaran)} benar-benar menaikkan layanan: ${label(terpakai.tahapPembatas)} membatasi sistem di ${dkOrang(terpakai.kapasitasPembatas)} ${t.permintaan.satuanLayanan}/tahun, sehingga sisanya menganggur sampai tahap itu ikut dinaikkan; proyek yang lebih kecil, atau dipasang bersama penambahan ${label(terpakai.tahapPembatas)}, memakai biaya lebih efisien.`);
      }
    }
    // manfaat pengguna nol pada skenario dasar walau kapasitas naik: sebabnya (biaya sistem tetap di atas alternatif, atau kapasitas tak terpakai) harus tertulis, bukan hanya "rasio 0"
    if (b.dengan && b.tanpa) {
      const sn = sebabManfaatNol(t, b.dengan, b.tanpa, ambilSkenario(b.m.skenario));
      if (sn.kode === "biaya_di_atas_alternatif" || sn.kode === "kapasitas_tak_terpakai") sebab.unshift(sn.kalimat);
    }
    // hanya aksi yang menambah KAPASITAS pada tahap yang bukan titik sempit yang sia-sia karena titik sempit; aksi non-kapasitas (mis. kecepatan ruas) atau yang menaikkan titik sempit sendiri tidak masuk
    const lemah = dampakPerProyek(t, b.proyek, b.m).filter(x => x.kenaikanKapasitas < 0.01 && x.adaEfekKapasitas && x.tahapSasaran !== x.tahapSempitAwal);
    // paket proyek yang bersama-sama menaikkan kapasitas sistem tidak dianggap sia-sia walau tiap proyek sendirian tidak (kapasitas = min tahap, tidak aditif)
    const paket = lemah.length > 0 && kenaikanKapasitasPaket(t, b.proyek, b.m) >= 0.01;
    if (!paket) {
      for (const x of lemah) sebab.push(`Proyek "${x.proyek.nama}" hampir tidak menaikkan kapasitas karena titik sempit ada di ${label(x.tahapSempitAwal)}, bukan di ${label(x.tahapSasaran)}; hasil baru muncul bila titik sempit ikut diperlebar.`);
      if (lemah.length) peringatan = lemah.map(x => `Proyek "${x.proyek.nama}" menambah ${label(x.tahapSasaran)}, tetapi titik sempit sistem ada di ${label(x.tahapSempitAwal)}: tambahan ini belum menaikkan layanan sampai ${label(x.tahapSempitAwal)} ikut dinaikkan.`).join(" ");
    }
    sebab.push(b.akhirDengan.titikSempit !== b.akhirTanpa.titikSempit ? `Titik sempit bergeser dari ${label(b.akhirTanpa.titikSempit)} ke ${label(b.akhirDengan.titikSempit)} pada akhir horizon.` : `Titik sempit tetap di ${label(b.akhirDengan.titikSempit)} pada akhir horizon.`);
  }
  const biayaKini = b.proyek.reduce((a, p) => a + p.biayaMiliar, 0);
  return susunKeputusan({
    ada, alasanTakAda, rasio: mc.rasio, rasioH10: mc.rasioH10, peluang: mc.peluangRasioMinSatu, torn, sebab, peringatanTitikSempit: peringatan, pangsaKapasitasTerpakai: pangsaTerpakai,
    sampel: mc.sampel, biayaImpas: ada ? hitungBiayaImpas(mc.pvManfaatSampel, mc.pvBiayaSampel, biayaKini) : null,
    kondisi: () => (mc.sasaranSempit ? kondisiDariTahap(mc.rasioSampel, mc.sasaranSempit, mc.tahapSasaran.map(id => ({ id, label: label(id) }))) : null) ?? kondisiParameterTeratas(t, torn, mc, b.m, !b.horizonDariUmur),
    catatanSyarat: t.catatan ?? [], titikSempitSetelah: b.akhirDengan.titikSempit, titikSempitSebelum: b.akhirTanpa.titikSempit,
    horizonEkonomi: b.horizonEkonomi, horizonDariUmur: b.horizonDariUmur, umurEkonomis: umurEkonomisDari(t), tahunAwal: b.m.tahunAwal, subjek: "pengguna",
  });
}

export { dkOrang };
