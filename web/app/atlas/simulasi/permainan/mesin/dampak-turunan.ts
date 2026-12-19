// F18: rantai dampak turunan dari templat (kanal), manfaat pengguna, dan perbandingan dengan/tanpa proyek. Murni dan deterministik.
// Dampak turunan dihitung sebagai TAMBAHAN akibat proyek (dengan − tanpa). Mereka tidak dijumlahkan ke manfaat ekonomi (risiko hitung ganda dan
// perpindahan dari tempat lain; lihat catatan FS pelabuhan: nilai tambah I–O tidak dijumlahkan dengan ENPV).
import type {
  DampakTurunanTahun, KanalDampak, KondisiSistem, MetaIndikator, NilaiBerlabel, NilaiKanal, PerbandinganDenganTanpa, ProyekUmum, Rentang, TemplatProyek,
} from "./dampak-tipe.ts";
import type { Status } from "./jenis.ts";
import { type Ambil, ambilDasar, biayaPenggunaSatuan, statusTerlemah } from "./proyek-umum.ts";
import { dkGrup, dkOrang } from "./rumus.ts";

/** Laju diskonto sosial (rendah/dasar/tinggi): E:/fs-pelabuhan-kendal/asumsi/ekonomi.yaml: tingkat_diskonto (6%/9%/12%; label E, rujukan ADB 2017). */
export const DISKONTO: NilaiBerlabel = {
  rentang: { rendah: 0.06, dasar: 0.09, tinggi: 0.12 }, status: "diestimasi",
  sumber: "E:/fs-pelabuhan-kendal/asumsi/ekonomi.yaml: tingkat_diskonto (rujukan ADB Guidelines 2017 §8–9)",
  alasan: "Tingkat 9% acuan; 6% dan 12% menguji perubahan keputusan.",
};
export const KUNCI_DISKONTO = "ekonomi:diskonto";

/**
 * F18b elastisitas biaya: kunci parameter (awalan "permintaan:" ⇒ mengikuti skenario rendah/dasar/tinggi; rendah = paling peka = permintaan paling kecil) dan nilai bawaan.
 * Dipakai bila templat tidak mengisi `permintaan.elastisitasBiaya`. Tidak ada angka terukur: FS pelabuhan mencatat koefisien elastisitas pelabuhan Indonesia tidak ditemukan.
 */
export const KUNCI_ELASTISITAS = "permintaan:elastisitasBiaya";
export const ELASTISITAS_BAWAAN: NilaiBerlabel = {
  rentang: { rendah: -2, dasar: -1, tinggi: -0.3 }, status: "asumsi",
  sumber: "asumsi penyusun (E:/fs-pelabuhan-kendal/bahan/lap-nie.md §4: koefisien elastisitas pelabuhan Indonesia tidak ditemukan)",
  alasan: "−1: pangsa yang tetap memakai sistem sebanding dengan biaya alternatif ÷ biaya sistem; −2 (peka) dan −0,3 (kurang peka) menguji kepekaan. Belum ada angka tarif–volume terukur untuk Kendal.",
};
export const elastisitasTemplat = (t: TemplatProyek): NilaiBerlabel => t.permintaan.elastisitasBiaya ?? ELASTISITAS_BAWAAN;

/**
 * F18b bagian layanan yang benar-benar diserap sistem. Pengguna memakai yang termurah antara sistem (biaya c) dan alternatif (alt); manfaat pengguna sudah memakai min(c, alt).
 * "Tertangani" hanya berarti kapasitas sanggup melayani, bukan bahwa semua memilih sistem: bila c > alt, hanya bagian s = (c/alt)^ε yang tetap memakai sistem (ε ≤ 0).
 * c ≤ alt ⇒ s = 1; ε = 0 (tak peka) ⇒ s = 1; selalu 0 ≤ s ≤ 1 dan tak naik terhadap c. Pendekatan satu langkah: c dihitung pada arus tertangani fisik (tanpa iterasi
 * keseimbangan antrean), sehingga s adalah taksiran konservatif (batas bawah) bila pergeseran pengguna menurunkan antrean.
 */
export function bagianTerserap(biayaSistem: number, alternatif: number, elastisitas: number): number {
  if (!(biayaSistem > alternatif) || !(alternatif > 0)) return 1;
  const e = Number.isFinite(elastisitas) ? Math.min(0, elastisitas) : 0;
  return Math.min(1, Math.max(0, Math.pow(biayaSistem / alternatif, e)));
}

export interface Ekonomi {
  /** manfaat pengguna tahunan (Rp miliar): biaya pengguna tanpa − dengan proyek */
  penghematanMiliar: number[];
  /** biaya konstruksi + operasi tahunan dengan proyek (Rp miliar) */
  biayaMiliar: number[];
  diskonto: number;
  pvManfaat: number; pvBiaya: number;
  /** PV manfaat ÷ PV biaya; 0 bila tidak ada biaya */
  rasio: number;
  /** F18b: elastisitas biaya yang dipakai (≤ 0) dan statusnya */
  elastisitas: number; statusElastisitas: Status;
  /** F18b: bagian tertangani yang tetap memakai sistem per tahun (0–1), dengan dan tanpa proyek */
  bagianDengan: number[]; bagianTanpa: number[];
  /** F18b: layanan terserap = tertangani × bagian (satuan layanan/tahun); basis kanal "tertangani_tambahan" memakai selisih ini */
  terserapDengan: number[]; terserapTanpa: number[];
}

/**
 * Manfaat pengguna (F17): untuk tiap tahun, biaya pengguna = tertangani·min(c, alt) + tertahan·alt (Rp ribu); manfaat = selisih tanpa − dengan.
 * Satuan: ribu Rp × satuan layanan ÷ 10^6 = Rp miliar. Rasio memakai PV dengan diskonto, tahun pertama tanpa diskon.
 * Tidak ada nilai sisa (FS pelabuhan mencatat nilai sisa, biaya eksternal, waktu sebagai komponen belum terukur).
 * F18b: juga menghitung layanan TERSERAP (tertangani × bagian peka-biaya, lihat `bagianTerserap`); manfaat pengguna tak berubah karena sudah memakai min(c, alt).
 */
export function hitungEkonomi(t: TemplatProyek, dengan: KondisiSistem[], tanpa: KondisiSistem[], ambil: Ambil = ambilDasar): Ekonomi {
  const alt = ambil("biaya:alternatif", t.biaya.alternatifPerSatuanRpRibu);
  const r = ambil(KUNCI_DISKONTO, DISKONTO);
  const nbE = elastisitasTemplat(t), eps = Math.min(0, ambil(KUNCI_ELASTISITAS, nbE));
  const pen: number[] = [], biaya: number[] = [], bagD: number[] = [], bagX: number[] = [], terD: number[] = [], terX: number[] = [];
  let pvM = 0, pvB = 0;
  for (let i = 0; i < dengan.length; i++) {
    const d = dengan[i], x = tanpa[i];
    const bTanpa = x.tertangani * biayaPenggunaSatuan(x, alt) + x.tertahan * alt;
    const bDengan = d.tertangani * biayaPenggunaSatuan(d, alt) + d.tertahan * alt;
    let m = (bTanpa - bDengan) / 1e6;
    if (Math.abs(m) < 1e-9) m = 0; // buang galat pembulatan floating point
    const c = d.biayaKonstruksiMiliar + d.biayaOperasiMiliar;
    pen.push(m); biaya.push(c);
    const sD = bagianTerserap(d.biayaPerSatuanLayanan, alt, eps), sX = bagianTerserap(x.biayaPerSatuanLayanan, alt, eps);
    bagD.push(sD); bagX.push(sX); terD.push(d.tertangani * sD); terX.push(x.tertangani * sX);
    const f = Math.pow(1 + r, -i);
    pvM += m * f; pvB += c * f;
  }
  return {
    penghematanMiliar: pen, biayaMiliar: biaya, diskonto: r, pvManfaat: pvM, pvBiaya: pvB, rasio: pvB > 0 ? pvM / pvB : 0,
    elastisitas: eps, statusElastisitas: nbE.status, bagianDengan: bagD, bagianTanpa: bagX, terserapDengan: terD, terserapTanpa: terX,
  };
}

export type KodeSebabNol = "ada_manfaat" | "kapasitas_tak_berubah" | "kapasitas_tak_terpakai" | "biaya_di_atas_alternatif";
export interface SebabManfaatNol {
  kode: KodeSebabNol;
  /** satu kalimat awam: mengapa manfaat pengguna nol (atau bahwa manfaatnya ada) */ kalimat: string;
  /** tahun acuan angka pada kalimat (tahun dengan perubahan tertangani terbesar; tahun terakhir bila tak ada perubahan) */ tahun: number;
  titikSempitTanpa: string; titikSempitDengan: string;
  biayaTanpa: number; biayaDengan: number; alternatif: number;
}

/**
 * Menjelaskan MENGAPA manfaat pengguna nol (atau bukan nol), dari kondisi dengan/tanpa yang sama dengan yang dipakai `hitungEkonomi`; murni. Urutan: ada manfaat → kapasitas sistem dan biaya tak berubah
 * (proyek menambah tahap yang bukan titik sempit) → kapasitas naik tetapi arus tertangani tak berubah (permintaan di bawah kapasitas semula) → biaya sistem tetap ≥ biaya alternatif di kedua keadaan
 * (pengguna tetap memilih alternatif, jadi min(c, alt) = alt dan tak ada penghematan walau biaya sistem turun). Nol pada ketiga kasus itu BENAR menurut rumus F17, bukan galat.
 */
export function sebabManfaatNol(t: TemplatProyek, dengan: KondisiSistem[], tanpa: KondisiSistem[], ambil: Ambil = ambilDasar): SebabManfaatNol {
  const alt = ambil("biaya:alternatif", t.biaya.alternatifPerSatuanRpRibu);
  const n = Math.min(dengan.length, tanpa.length), sat = t.permintaan.satuanLayanan;
  const label = (id: string) => t.tahap.find(h => h.id === id)?.label ?? id;
  const eko = hitungEkonomi(t, dengan, tanpa, ambil);
  let acuan = Math.max(0, n - 1), terbesar = 0;
  for (let i = 0; i < n; i++) { const d = Math.abs(dengan[i].tertangani - tanpa[i].tertangani); if (d > terbesar + 1e-9) { terbesar = d; acuan = i; } }
  const d = dengan[acuan], x = tanpa[acuan];
  const dasar = { tahun: d?.tahun ?? 0, titikSempitTanpa: x?.titikSempit ?? "", titikSempitDengan: d?.titikSempit ?? "", biayaTanpa: x?.biayaPerSatuanLayanan ?? 0, biayaDengan: d?.biayaPerSatuanLayanan ?? 0, alternatif: alt };
  if (!d || !x) return { kode: "kapasitas_tak_berubah", kalimat: "Tidak ada perbandingan tahun yang dapat dihitung.", ...dasar };
  const puncak = Math.max(...eko.penghematanMiliar.map(Math.abs));
  if (puncak > 0) return { kode: "ada_manfaat", kalimat: `Manfaat pengguna tahunan terbesar Rp${dkGrup(puncak, 2)} miliar (biaya pengguna per ${sat} lebih rendah dari alternatif Rp${dkGrup(alt, 2)} ribu).`, ...dasar };
  const sama = (f: (k: KondisiSistem) => number) => dengan.every((k, i) => i >= n || Math.abs(f(k) - f(tanpa[i])) < 1e-9);
  if (sama(k => k.kapasitasSistem) && sama(k => k.biayaPerSatuanLayanan)) {
    return { kode: "kapasitas_tak_berubah", kalimat: `Kapasitas sistem tidak berubah pada tahun mana pun: ${label(x.titikSempit)} tetap menjadi titik sempit (${dkOrang(x.kapasitasSistem)} ${sat}/tahun), jadi menambah tahap lain tidak menaikkan layanan sampai titik sempit itu diperlebar.`, ...dasar };
  }
  if (sama(k => k.tertangani) && terbesar === 0) {
    return { kode: "kapasitas_tak_terpakai", kalimat: `Kapasitas sistem naik dari ${dkOrang(x.kapasitasSistem)} ke ${dkOrang(d.kapasitasSistem)} ${sat}/tahun, tetapi permintaan (${dkOrang(x.permintaan)}) tidak melebihi kapasitas semula, jadi layanan yang tertangani tidak bertambah.`, ...dasar };
  }
  return { kode: "biaya_di_atas_alternatif", kalimat: `Biaya per ${sat} ${d.biayaPerSatuanLayanan < x.biayaPerSatuanLayanan ? `turun dari Rp${dkGrup(x.biayaPerSatuanLayanan, 2)} ke Rp${dkGrup(d.biayaPerSatuanLayanan, 2)} ribu` : `Rp${dkGrup(d.biayaPerSatuanLayanan, 2)} ribu`}, tetapi tetap di atas biaya alternatif Rp${dkGrup(alt, 2)} ribu, sehingga pengguna tetap memilih alternatif dan tidak ada penghematan walau layanan tertangani bertambah.`, ...dasar };
}

type Pilih = (k: KanalDampak) => number;

/** Nilai kanal per tahun (hanya koefisien dasar/terambil); inti hitungan yang dipakai Monte Carlo. */
export function rantaiKanal(t: TemplatProyek, dengan: KondisiSistem[], tanpa: KondisiSistem[], eko: Ekonomi, ambil: Ambil = ambilDasar): Record<string, number[]> {
  return jalankanRantai(t, dengan, tanpa, eko, k => ambil(`kanal:${k.id}:koefisien`, k.koefisien));
}

function jalankanRantai(t: TemplatProyek, dengan: KondisiSistem[], tanpa: KondisiSistem[], eko: Ekonomi, koef: Pilih): Record<string, number[]> {
  const n = dengan.length;
  const nilai: Record<string, number[]> = {};
  for (const k of t.dampakTurunan) {
    const basis: number[] = new Array(n).fill(0);
    const m = /^(kanal|stok):(.+)$/.exec(k.basis);
    for (let i = 0; i < n; i++) {
      if (m?.[1] === "kanal") basis[i] = nilai[m[2]]?.[i] ?? 0;
      else if (m?.[1] === "stok") { let s = 0; for (let j = 0; j <= i; j++) s += nilai[m[2]]?.[j] ?? 0; basis[i] = s; }
      else if (k.basis === "tertangani_tambahan") basis[i] = eko.terserapDengan[i] - eko.terserapTanpa[i]; // F18b: layanan tambahan yang benar-benar diserap (ε = 0 ⇒ sama dengan dengan.tertangani − tanpa.tertangani)
      else if (k.basis === "penghematan_biaya") basis[i] = eko.penghematanMiliar[i];
      else if (k.basis === "belanja_konstruksi") basis[i] = dengan[i].biayaKonstruksiMiliar - tanpa[i].biayaKonstruksiMiliar;
      else if (k.basis === "opex") basis[i] = dengan[i].biayaOperasiMiliar - tanpa[i].biayaOperasiMiliar;
    }
    const lag = k.lagTahun ?? 0, c = koef(k);
    nilai[k.id] = basis.map((_, i) => (i - lag >= 0 ? c * basis[i - lag] : 0));
  }
  return nilai;
}

/** Status kanal = terlemah dari status koefisien sendiri dan kanal sumber, dan status sistem untuk basis dari simulasi. */
function statusKanal(t: TemplatProyek, k: KanalDampak, statusSistem: Status, memo: Record<string, Status> = {}): Status {
  if (memo[k.id]) return memo[k.id];
  let s = k.koefisien.status;
  const m = /^(kanal|stok):(.+)$/.exec(k.basis);
  if (m) { const sumber = t.dampakTurunan.find(x => x.id === m[2]); if (sumber) s = statusTerlemah(s, statusKanal(t, sumber, statusSistem, memo)); }
  else s = statusTerlemah(s, statusSistem);
  return (memo[k.id] = s);
}

/**
 * Dampak turunan per tahun dengan rentang. Nilai = rantai dengan koefisien dasar (atau yang diambil `ambil`);
 * rentang rendah/tinggi = rantai yang SELURUH koefisien kanalnya di batas rendah/tinggi, basis simulasi tetap (amplop parameter kanal, bukan peluang).
 */
export function hitungDampak(t: TemplatProyek, dengan: KondisiSistem[], tanpa: KondisiSistem[], eko: Ekonomi, ambil: Ambil = ambilDasar): DampakTurunanTahun[] {
  const dasar = jalankanRantai(t, dengan, tanpa, eko, k => ambil(`kanal:${k.id}:koefisien`, k.koefisien));
  const rendah = jalankanRantai(t, dengan, tanpa, eko, k => k.koefisien.rentang.rendah);
  const tinggi = jalankanRantai(t, dengan, tanpa, eko, k => k.koefisien.rentang.tinggi);
  const memo: Record<string, Status> = {};
  const status = dengan[0]?.status ?? "asumsi";
  return dengan.map((d, i) => ({
    tahun: d.tahun,
    kanal: t.dampakTurunan.map((k): NilaiKanal => {
      const dasarV = dasar[k.id][i], lo = Math.min(rendah[k.id][i], dasarV), hi = Math.max(tinggi[k.id][i], dasarV);
      return {
        id: k.id, label: k.label, jenisNilai: k.jenisNilai ?? "aliran", nilai: dasarV, satuan: k.satuan, status: statusKanal(t, k, status, memo),
        rentang: { rendah: lo, dasar: dasarV, tinggi: hi } satisfies Rentang, penjelasanAwam: k.penjelasanAwam, rantaiSebab: k.rantaiSebab,
        dariKanal: /^(kanal|stok):(.+)$/.exec(k.basis)?.[2] ? [/^(kanal|stok):(.+)$/.exec(k.basis)![2]] : [],
      };
    }),
  }));
}

/** Indikator operasional tetap pada perbandingan. */
export const INDIKATOR_TETAP: ReadonlyArray<Omit<MetaIndikator, "status" | "penjelasanAwam"> & { penjelasanAwam: string; ambil: (k: KondisiSistem) => number }> = [
  { id: "tertangani", label: "Layanan yang tertangani", satuan: "satuan layanan/tahun", arah: "naik", jenisNilai: "aliran", penjelasanAwam: "Berapa banyak permintaan yang sanggup dilayani kapasitas; dibatasi oleh tahap berkapasitas terkecil. Yang benar-benar memakai sistem ada pada \"Layanan yang diserap\".", ambil: k => k.tertangani },
  { id: "kapasitas_sistem", label: "Kapasitas sistem", satuan: "satuan layanan/tahun", arah: "naik", jenisNilai: "tingkat", penjelasanAwam: "Kapasitas tahap paling sempit (titik sempit).", ambil: k => k.kapasitasSistem },
  { id: "utilisasi", label: "Utilisasi", satuan: "bagian (0–1)", arah: "turun", jenisNilai: "tingkat", penjelasanAwam: "Seberapa penuh sistem terpakai; di atas ±85% antrean naik tajam.", ambil: k => k.utilisasi },
  { id: "antrean_hari", label: "Waktu tunggu", satuan: "hari", arah: "turun", jenisNilai: "tingkat", penjelasanAwam: "Rata-rata menunggu sebelum dilayani (rumus antrean Kingman).", ambil: k => k.antreanHari },
  { id: "biaya_per_satuan", label: "Biaya per satuan layanan", satuan: "Rp ribu", arah: "turun", jenisNilai: "tingkat", penjelasanAwam: "Biaya yang ditanggung pengguna per satuan, termasuk biaya menunggu.", ambil: k => k.biayaPerSatuanLayanan },
  { id: "faktor_waktu_tempuh", label: "Faktor waktu tempuh koridor", satuan: "pengali", arah: "turun", jenisNilai: "tingkat", penjelasanAwam: "Pengali waktu tempuh koridor (di bawah 1 = lebih cepat); hanya relevan untuk jalan dan jaringan.", ambil: k => k.faktorWaktuTempuh },
];

/** F18b: indikator layanan terserap (tertangani × bagian peka-biaya); satuan dan status diisi saat perbandingan dibangun. */
export const INDIKATOR_TERSERAP: Omit<MetaIndikator, "status" | "satuan"> = {
  id: "terserap", label: "Layanan yang diserap", arah: "naik", jenisNilai: "aliran",
  penjelasanAwam: "Bagian layanan yang benar-benar memakai sistem: bila biaya memakai sistem melebihi biaya alternatif, sebagian pengguna memilih alternatif (peka-biaya, asumsi).",
};

/**
 * Perbandingan dengan vs tanpa. Indikator operasional punya nilai mutlak kedua sisi (status quo tetap bergerak menurut skenario permintaan);
 * kanal dampak turunan adalah TAMBAHAN akibat proyek, sehingga sisi "tanpa" = 0 (arus lain yang tak dimodelkan tidak dihitung).
 * `persentil`: seri selisih Monte Carlo per indikator (opsional).
 */
export function bandingkanDenganTanpa(
  t: TemplatProyek, dengan: KondisiSistem[], tanpa: KondisiSistem[], dampak: DampakTurunanTahun[], eko: Ekonomi,
  persentil: PerbandinganDenganTanpa["rentangPersentil"] = {},
): PerbandinganDenganTanpa {
  const tahun = dengan.map(d => d.tahun);
  const meta: MetaIndikator[] = [];
  const D: Record<string, number[]> = {}, T: Record<string, number[]> = {}, S: Record<string, number[]> = {}, kum: Record<string, number> = {};
  const st = dengan[0]?.status ?? "asumsi";
  for (const f of INDIKATOR_TETAP) {
    if (f.id === "faktor_waktu_tempuh" && t.arketipe !== "ruas_jaringan") continue;
    meta.push({ id: f.id, label: f.label, satuan: f.id === "tertangani" || f.id === "kapasitas_sistem" ? t.permintaan.satuanLayanan + "/tahun" : f.satuan, arah: f.arah, status: st, penjelasanAwam: f.penjelasanAwam, jenisNilai: f.jenisNilai });
    D[f.id] = dengan.map(f.ambil); T[f.id] = tanpa.map(f.ambil);
    S[f.id] = D[f.id].map((v, i) => v - T[f.id][i]);
    if (f.id === "tertangani") { // F18b: tepat setelah "tertangani"; kapasitas fisik vs yang tetap memakai sistem setelah pengguna membandingkan dengan biaya alternatif
      meta.push({ ...INDIKATOR_TERSERAP, satuan: t.permintaan.satuanLayanan + "/tahun", status: statusTerlemah(st, eko.statusElastisitas) });
      D.terserap = eko.terserapDengan.slice(); T.terserap = eko.terserapTanpa.slice(); S.terserap = D.terserap.map((v, i) => v - T.terserap[i]);
    }
  }
  meta.push({ id: "manfaat_pengguna", label: "Manfaat pengguna (penghematan biaya)", satuan: "Rp miliar", arah: "naik", status: st, penjelasanAwam: "Selisih total biaya yang ditanggung pengguna tanpa dan dengan proyek; dasar rasio manfaat-biaya.", jenisNilai: "aliran" });
  D.manfaat_pengguna = eko.penghematanMiliar.slice(); T.manfaat_pengguna = eko.penghematanMiliar.map(() => 0); S.manfaat_pengguna = eko.penghematanMiliar.slice();
  for (const k of t.dampakTurunan) {
    const nilai = dampak.map(y => y.kanal.find(x => x.id === k.id)!.nilai);
    meta.push({ id: k.id, label: k.label, satuan: k.satuan, arah: "naik", status: dampak[0]?.kanal.find(x => x.id === k.id)?.status ?? "asumsi", penjelasanAwam: k.penjelasanAwam, jenisNilai: k.jenisNilai ?? "aliran" });
    D[k.id] = nilai; T[k.id] = nilai.map(() => 0); S[k.id] = nilai.slice();
  }
  for (const m of meta) if (m.jenisNilai === "aliran") kum[m.id] = S[m.id].reduce((a, b) => a + b, 0);
  return { tahun, meta, dengan: D, tanpa: T, selisih: S, rentangPersentil: persentil, kumulatif: kum };
}
