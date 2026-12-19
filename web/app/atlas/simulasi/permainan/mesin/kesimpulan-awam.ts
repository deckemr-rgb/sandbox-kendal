// KESIMPULAN AWAM (agen W). `kesimpulanAwam(masukan)` murni (tanpa efek samping, tanpa bilangan acak): mengubah keluaran mesin (ringkasan keputusan proyek, saran agar layak, dampak bagi daerah)
// menjadi analisis dan kesimpulan yang dapat dipahami perencana non-teknis. Kontrak tipe: saran-dampak-tipe.ts.
// POIN (13 Des 2026, permintaan pengguna): selain `kesimpulan` dan `blok` (tidak berubah), keluaran memuat `poin`: butir-butir yang bila diketuk memperlihatkan perhitungannya (bagian "Poin kesimpulan" di bawah).
// Alur cerita `kesimpulan` (tiga kalimat): (a) vonis + sebab utama; (b) sorotan bagi daerah (pelabuhan: kapal dan muatan yang berpotensi pindah dari Semarang, nilai ekonomi; mal/pasar: potensi perputaran
// transaksi dan bagian yang benar-benar tambahan; jenis lain: tambahan layanan atau warga terlayani); (c) langkah berikut dari saran (satu klausa; ringkasan saran TIDAK disalin).
// Aturan tulis: (1) `kesimpulan` dan `blok` tanpa istilah statistik atau teknis (Φ, p10/p50/p90, rasio manfaat-biaya, skenario, titik sempit, lensa, simulasi, dst.): sebab dan angka
// diterjemahkan ke kata sehari-hari; (2) `rincianTeknis` boleh memuat istilah teknis tetapi tiap butir MENJELASKAN artinya; (3) semua angka berasal dari masukan (tidak ada angka karangan);
// (4) teks dari modul lain (dampak daerah, saran, sebab nol mesin) disisipkan setelah istilah terlarang diganti (`awamkan`), huruf awal kalimat dikapitalkan, dan kalimat panjang dipecah (`pendekkan`);
// (5) masukan `saran` atau `dampak` null tidak membuat hasil rusak: kalimat langkah dan dampak dibangun dari data ringkasan sendiri, atau dilewati dengan jujur;
// (6) tidak kontradiktif: bila mesin menyatakan manfaat dasar nol (biaya di atas alternatif, kapasitas tak berubah atau tak terpakai), kapasitas atau volume "bertambah" tidak disajikan sebagai capaian.
import type { BarisDampakDaerah, BarisHitungPoin, BlokAwam, DampakDaerah, KesimpulanAwam, LangkahSaran, MasukanKesimpulan, PoinKesimpulan, SaranLayak, VonisAwam } from "./saran-dampak-tipe.ts";
import type { RingkasanProyek } from "./ringkasan-proyek.ts";
import type { Status } from "./jenis.ts";
import type { PerbandinganDenganTanpa } from "./dampak-tipe.ts";
import { AMBANG_PANGSA_TERPAKAI, AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK, persenPeluang, teksPeluang } from "./ketidakpastian.ts";
import { dk, dkGrup, dkOrang, dkRasio } from "./rumus.ts";

// ───────────────────────── Bantu teks ─────────────────────────
const kapital = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** huruf kecil di awal, kecuali singkatan (dua huruf besar berurutan: "IGD", "IPA"). */
const kecil = (s: string): string => (!s || /^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const akhiri = (s: string): string => { const t = s.trim(); return /[.!?]$/.test(t) ? t : `${t}.`; };
const tanpaTitik = (s: string): string => s.trim().replace(/[.]+$/, "");
const rapikan = (s: string): string => s.replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").replace(/\bper tahun per tahun\b/g, "per tahun").trim();
const jumlahKata = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);
/** Kapitalkan huruf pertama setiap kalimat (awal teks dan sesudah ". ", "! ", "? "). */
const kapitalKalimat = (s: string): string => s.replace(/([.!?])\s+([a-zà-ý])/g, (_m, t: string, c: string) => `${t} ${c.toUpperCase()}`);
/** Batas kata per kalimat pada `kesimpulan` dan `blok`. */
export const MAKS_KATA_KALIMAT = 28;

/** Pecah teks menjadi kalimat (titik/tanda tanya/seru diikuti spasi dan huruf besar atau angka); angka desimal (koma) dan nilai seperti "Rp1,5" tidak terpecah. */
export function pecahKalimat(teks: string): string[] {
  const hasil: string[] = [];
  let mulai = 0, dalam = 0;
  for (let i = 0; i < teks.length; i++) {
    const c = teks[i];
    if (c === "(") dalam++; else if (c === ")") dalam = Math.max(0, dalam - 1);
    else if (dalam === 0 && (c === "." || c === "!" || c === "?") && /\s/.test(teks[i + 1] ?? "") && /[A-ZÀ-Ý0-9"“(]/.test(teks.slice(i + 1).trimStart()[0] ?? "")) { hasil.push(teks.slice(mulai, i + 1).trim()); mulai = i + 1; }
  }
  const sisa = teks.slice(mulai).trim();
  if (sisa) hasil.push(sisa);
  return hasil.filter(Boolean);
}

/** Ganti istilah teknis yang mungkin terbawa dari teks modul lain dengan padanan awam. Sengaja sempit: hanya istilah yang dilarang pada `kesimpulan` dan `blok`, ditambah "ton ekuivalen" → "ton muatan". */
const PENGGANTI: Array<[RegExp, string]> = [
  [/titik sempit/gi, "penghambat"],
  [/rasio manfaat[- ]biaya/gi, "perbandingan manfaat dan biaya"],
  [/rentang wajar/gi, "kisaran wajar"],
  [/keluarga layanan/gi, "jenis layanan"],
  [/umur ekonomis/gi, "masa pakai"],
  [/selang 95\s?%/gi, "kisaran yang hampir pasti"],
  [/monte carlo/gi, "hitungan berulang"],
  [/simulasi/gi, "perhitungan"],
  [/skenario/gi, "keadaan"],
  [/horizon/gi, "jangka waktu"],
  [/lensa/gi, "cara hitung"],
  [/bobot/gi, "pengaruh"],
  [/ton ekuivalen/gi, "ton muatan"],
];
export function awamkan(teks: string): string {
  let t = teks;
  for (const [pola, ganti] of PENGGANTI) t = t.replace(pola, (m: string) => (m.charAt(0) !== m.charAt(0).toLowerCase() ? kapital(ganti) : ganti));
  return rapikan(t);
}

/** Pecah kalimat yang lebih dari `MAKS_KATA_KALIMAT` kata di sambungan alami (", sehingga", ", dihitung dari", ", padahal", "; ") agar tiap kalimat pendek; kalimat yang sudah pendek tidak diubah. */
export function pendekkan(teks: string): string {
  const keluar: string[] = [];
  for (const k of pecahKalimat(teks)) {
    if (jumlahKata(k) <= MAKS_KATA_KALIMAT) { keluar.push(k); continue; }
    let potong = k
      .replace(/,\s+sehingga\s+/i, ". Akibatnya, ")
      .replace(/,\s+(dihitung dari|berdasarkan)\s+/i, ". Angka ini $1 ")
      .replace(/,\s+padahal\s+/i, ". Padahal ")
      .replace(/;\s+/, ". ");
    potong = kapitalKalimat(potong);
    for (const bagian of pecahKalimat(potong)) {
      if (jumlahKata(bagian) <= MAKS_KATA_KALIMAT + 8) { keluar.push(bagian); continue; }
      // masih panjang sekali: pecah di koma dan menjadi dua bagian bila masing-masing masuk akal sebagai kalimat sendiri
      const kata = bagian.split(/\s+/), tengah = kata.slice(0, MAKS_KATA_KALIMAT).join(" ");
      const i = tengah.lastIndexOf(", ");
      if (i > 20) keluar.push(`${tengah.slice(0, i)}.`, kapital(bagian.slice(i + 2)));
      else keluar.push(bagian);
    }
  }
  return keluar.join(" ");
}
const awam = (teks: string): string => kapitalKalimat(pendekkan(awamkan(teks)));

/** Rupiah dari nilai dalam miliar, ringkas: "Rp215 miliar", "Rp47,3 miliar", "Rp4,25 miliar", "Rp700 juta", "Rp1,25 triliun". */
export function rupiah(miliar: number): string {
  if (!Number.isFinite(miliar)) return "—";
  const a = Math.abs(miliar), tanda = miliar < 0 ? "−" : "";
  const rapi = (x: number, d: number) => { const t = dkGrup(x, d); return t.includes(",") ? t.replace(/0+$/, "").replace(/,$/, "") : t; };
  if (a === 0) return "Rp0";
  if (a >= 1000) return `${tanda}Rp${rapi(a / 1000, 2)} triliun`;
  if (a >= 0.9995) return `${tanda}Rp${rapi(a, a >= 100 ? 0 : a >= 10 ? 1 : 2)} miliar`;
  const juta = Math.round(a * 1000);
  return juta < 1 ? `${tanda}kurang dari Rp1 juta` : `${tanda}Rp${dkOrang(juta)} juta`;
}

const persen = (p: number): string => `${persenPeluang(p)}%`;
const AMBANG_LAYAK_PERSEN = `${dk(100 * AMBANG_PELUANG_LAYAK, 0)}%`;
const AMBANG_BELUM_PERSEN = `${dk(100 * AMBANG_PELUANG_BELUM, 0)}%`;

// ───────────────────────── Kata awam per jenis proyek ─────────────────────────
/** Siapa/apa yang memakai fasilitas, dalam kata awam (diambil dari satuan layanan templat). */
const PEMAKAI: Record<string, string> = {
  pelabuhan: "muatan", rumah_sakit: "pasien", terminal_bus: "penumpang", bandara: "penumpang pesawat", jalan_jembatan: "kendaraan",
  kawasan_industri: "pabrik yang berminat", pasar_rakyat: "pedagang", pusat_perbelanjaan: "pengunjung", air_bersih: "rumah tangga pelanggan",
};
const pemakaiDari = (r: RingkasanProyek): string => (r.templatId ? PEMAKAI[r.templatId] : undefined) ?? "pengguna";

/** "Pelabuhan: Pengerukan alur dan kolam" → { jenis: "Pelabuhan", aksi: "Pengerukan alur dan kolam" }. */
function pecahNama(nama: string): { jenis: string; aksi: string } {
  const i = nama.indexOf(":");
  return i < 0 ? { jenis: "", aksi: nama.trim() } : { jenis: nama.slice(0, i).trim(), aksi: nama.slice(i + 1).trim() };
}
const sebutProyek = (nama: string): string => { const { aksi } = pecahNama(nama); return aksi ? `proyek ${kecil(aksi)}` : "proyek ini"; };

const JUDUL_VONIS: Record<VonisAwam, string> = { layak: "Layak", layak_bersyarat: "Layak bersyarat", belum_layak: "Belum layak", data_kurang: "Data belum cukup" };

/** Kata untuk kemungkinan (0–1) agar pembaca awam menangkap besarnya tanpa harus menafsir persen. */
export function kataPeluang(p: number): string {
  if (p < 0.01) return "hampir tak pernah";
  if (p < AMBANG_PELUANG_BELUM) return "jarang";
  if (p < 0.5) return "kurang dari separuh";
  if (p < AMBANG_PELUANG_LAYAK) return "lebih dari separuh";
  return "hampir selalu";
}

// ───────────────────────── Fakta yang diturunkan dari ringkasan ─────────────────────────
interface Fakta {
  r: RingkasanProyek;
  k: RingkasanProyek["ringkasanKeputusan"];
  vonis: VonisAwam;
  pemakai: string;
  /** label tahap sasaran proyek dan penghambat sesudah proyek (bila ada informasi tahap) */
  sasaran: string | null; penghambatSetelah: string | null;
  sasaranMengena: boolean | null; penghambatBergeser: boolean;
  /** kapasitas layanan penghambat sesudah proyek dan satuannya (mis. 250.000 "ton muatan per tahun"); null bila tak ada */
  kapPenghambat: number | null; satuanLayanan: string | null;
  kodeNol: string | null; kalimatNol: string | null;
  /** manfaat dasar nol karena sebab yang menyangkal "tambahan layanan" sebagai capaian */
  manfaatNol: boolean;
  /** keterpakaian kapasitas pada tahun terakhir tampilan, dengan proyek (0–1); null bila tak ada */
  utilisasi: number | null;
  tahunAkhir: number | null;
}
function ambilAkhir(p: PerbandinganDenganTanpa | null | undefined, id: string, dari: "dengan" | "tanpa" | "selisih"): number | null {
  const a = p?.[dari]?.[id];
  if (!a || !a.length) return null;
  const v = a[a.length - 1];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
const satuanAwam = (s: string): string => awamkan(s).replace(/\s*\/\s*tahun$/i, " per tahun");
function susunFakta(m: MasukanKesimpulan): Fakta {
  const r = m.ringkasan, k = r.ringkasanKeputusan, ts = r.titikSempit;
  const rek = String(k.rekomendasi);
  const vonis: VonisAwam = rek === "layak" ? "layak" : rek === "layak_bersyarat" ? "layak_bersyarat" : rek === "belum_layak" ? "belum_layak" : "data_kurang";
  const turunan = r.dampakDenganTanpa?.turunan ?? null;
  const tahun = turunan?.tahun?.length ? turunan.tahun[turunan.tahun.length - 1] : null;
  const nol = r.sebabNol?.manfaat_pengguna ?? null;
  const kapPenghambat = ts ? (ts.tahap.find(h => h.id === ts.tahapId)?.kapasitasDengan ?? null) : null;
  const sat = turunan?.meta?.find(x => x.id === "kapasitas_sistem")?.satuan ?? null;
  return {
    r, k, vonis, pemakai: pemakaiDari(r),
    sasaran: ts ? (ts.tahapSasaranLabel ?? ts.tahapAwalLabel) : null,
    penghambatSetelah: ts ? ts.tahapLabel : null,
    sasaranMengena: ts ? ts.sasaranAdalahTitikSempit : null,
    penghambatBergeser: ts ? ts.tahapId !== ts.tahapAwalId : false,
    kapPenghambat: kapPenghambat !== null && Number.isFinite(kapPenghambat) ? kapPenghambat : null,
    satuanLayanan: sat ? satuanAwam(sat) : null,
    kodeNol: nol?.kode ?? null, kalimatNol: nol?.kalimat ?? null,
    manfaatNol: nol !== null && ["biaya_di_atas_alternatif", "kapasitas_tak_berubah", "kapasitas_tak_terpakai"].includes(nol.kode),
    utilisasi: ambilAkhir(turunan, "utilisasi", "dengan"), tahunAkhir: tahun,
  };
}

// ───────────────────────── Sebab dalam kata awam ─────────────────────────
const MAKS_BUTIR = 120, MAKS_ANGKA = 90, MAKS_DASAR = 110, KATA_KESIMPULAN_IDEAL = 45, MAKS_KATA_KESIMPULAN = 55;
/** Varian pertama yang muat dalam batas karakter; bila tak ada yang muat, varian terpendek (tidak pernah dipotong di tengah kata). */
const muatKar = (batas: number, ...varian: Array<string | null | undefined>): string => {
  const ada = varian.filter((x): x is string => !!x && !!x.trim()).map(x => rapikan(x));
  return ada.find(x => x.length <= batas) ?? ada.reduce((a, b) => (b.length < a.length ? b : a), ada[0] ?? "");
};
/** Varian pertama yang muat dalam batas kata; null bila tak ada. */
const muatKata = (batas: number, ...varian: Array<string | null | undefined>): string | null =>
  varian.filter((x): x is string => !!x && !!x.trim()).map(x => rapikan(x)).find(x => jumlahKata(x) <= batas) ?? null;
interface Sebab {
  kode: string;
  /** penjelasan lengkap (untuk rincianTeknis) */ kalimat: string;
  /** butir pendek (≤ 120 karakter) untuk blok "Mengapa" */ butir: string;
  /** anak kalimat pendek untuk `kesimpulan`, tanpa titik dan tanpa huruf kapital awal */ ringkas: string;
}

const angkaId = (s: string): number => Number(s.replace(/\./g, "").replace(",", "."));
const ribuRp = (x: number): string => `Rp${dkGrup(x, 1).replace(/,0$/, "")} ribu`;
/** Kalimat mesin "Biaya per … (turun dari Rp438,63 ke) Rp437,06 ribu, tetapi tetap di atas biaya alternatif Rp419,00 ribu, …" ditulis ulang agar satuannya jelas; null bila bentuknya tak dikenali. */
function biayaDiAtasAlternatifAwam(kalimat: string): { butir: string; panjang: string } | null {
  const mm = /Biaya per ([^,]+?)\s+(?:turun dari Rp([\d.,]+) ke )?Rp([\d.,]+) ribu, tetapi tetap di atas biaya alternatif Rp([\d.,]+) ribu/i.exec(kalimat);
  if (!mm) return null;
  const sat = awamkan(mm[1]), awal = mm[2] ? angkaId(mm[2]) : null, kini = angkaId(mm[3]), alt = angkaId(mm[4]);
  const butir = awal !== null ? `Biaya per ${sat} turun dari ${ribuRp(awal)} ke ${ribuRp(kini)}, tetapi masih di atas jalur alternatif (${ribuRp(alt)}).` : `Biaya per ${sat} sekitar ${ribuRp(kini)}, masih di atas jalur alternatif (${ribuRp(alt)}).`;
  return { butir, panjang: `${butir} Karena itu pengguna tetap memilih alternatif dan tidak ada penghematan.` };
}

/** Sebab utama, urut kepentingan (biaya bagi pengguna lebih dulu); kosong bila mesin tak menyediakan petunjuk khusus. */
function sebabSebab(f: Fakta): Sebab[] {
  const out: Sebab[] = [];
  const sas = f.sasaran ? kecil(f.sasaran) : "bagian yang ditambah";
  const ham = f.penghambatSetelah ? kecil(f.penghambatSetelah) : null;
  const pangsa = f.k.pangsaKapasitasTerpakai;
  const alt = f.r.templatId === "pelabuhan" ? "jalur lewat Semarang" : "jalur alternatif";
  if (f.kodeNol === "biaya_di_atas_alternatif") {
    const tulis = f.kalimatNol ? biayaDiAtasAlternatifAwam(f.kalimatNol) : null;
    out.push({ kode: "biaya_layanan_tinggi",
      kalimat: tulis?.panjang ?? (f.kalimatNol ? kapital(awam(f.kalimatNol)) : `Biaya memakai layanan ini setelah proyek masih lebih mahal daripada pilihan lain, sehingga ${f.pemakai} tidak beralih dan tidak ada penghematan.`),
      butir: tulis?.butir ?? `Biaya bagi pengguna masih di atas ${alt}, jadi tidak ada penghematan.`,
      ringkas: `biaya bagi pengguna masih di atas ${alt}` });
  }
  if (f.sasaranMengena === false && ham) {
    out.push({ kode: "bukan_penghambat",
      kalimat: `Proyek ini menambah ${sas}, padahal yang paling membatasi layanan adalah ${ham}. Selama itu belum ditambah, tambahan ini belum menaikkan layanan.`,
      butir: `Yang paling membatasi layanan adalah ${ham}, bukan ${sas}; tambahan ${sas} belum menaikkan layanan.`,
      ringkas: `${ham} masih menjadi penghambat, jadi tambahan ${sas} belum menaikkan layanan` });
  }
  if (f.sasaranMengena !== false && ham && f.penghambatBergeser && typeof pangsa === "number" && pangsa < AMBANG_PANGSA_TERPAKAI) {
    const batas = f.kapPenghambat !== null && f.satuanLayanan ? `, yang hanya sanggup ${dkOrang(f.kapPenghambat)} ${f.satuanLayanan}` : "";
    out.push({ kode: "kapasitas_menganggur",
      kalimat: `Hanya sekitar ${dk(100 * pangsa, 0)}% tambahan ${sas} yang benar-benar terpakai, karena ${ham} menjadi penghambat berikutnya${batas}.`,
      butir: `Baru sekitar ${dk(100 * pangsa, 0)}% tambahan ${sas} terpakai; ${ham} menjadi penghambat berikutnya.`,
      ringkas: `${ham} menjadi penghambat berikutnya` });
  }
  if (f.kodeNol === "kapasitas_tak_terpakai") {
    const u = f.utilisasi !== null ? ` (sesudah proyek, kapasitas baru terpakai sekitar ${dk(100 * f.utilisasi, 0)}%)` : "";
    out.push({ kode: "muatan_kurang",
      kalimat: `${kapital(sas)} bertambah, tetapi ${f.pemakai} yang akan datang belum cukup banyak untuk memakai tambahan itu${u}. Biayanya karena itu sulit tertutup.`,
      butir: f.utilisasi !== null ? `Kapasitas baru terpakai sekitar ${dk(100 * f.utilisasi, 0)}% sesudah proyek: ${f.pemakai} yang datang belum cukup banyak.` : `${kapital(sas)} bertambah, tetapi ${f.pemakai} yang datang belum cukup banyak.`,
      ringkas: `${f.pemakai} yang akan datang belum cukup banyak untuk menutup biayanya` });
  } else if (f.vonis !== "layak" && f.utilisasi !== null && f.utilisasi < 0.5 && f.sasaranMengena !== false && !out.some(s => s.kode === "kapasitas_menganggur")) {
    out.push({ kode: "muatan_kurang",
      kalimat: `Sesudah proyek, kapasitas baru terpakai sekitar ${dk(100 * f.utilisasi, 0)}%: ${f.pemakai} yang akan datang belum cukup banyak untuk menutup biaya.`,
      butir: `Kapasitas baru terpakai sekitar ${dk(100 * f.utilisasi, 0)}% sesudah proyek: ${f.pemakai} yang datang belum cukup banyak.`,
      ringkas: `${f.pemakai} yang akan datang belum cukup banyak untuk menutup biayanya` });
  }
  if (f.sasaranMengena === true && ham && f.penghambatBergeser && !out.some(s => s.kode === "kapasitas_menganggur")) {
    out.push({ kode: "penghambat_berikut",
      kalimat: `Setelah ${sas} ditambah, ${ham} menjadi penghambat berikutnya, sehingga manfaat tambahan terhenti di situ.`,
      butir: `Sesudah ${sas} ditambah, ${ham} menjadi penghambat berikutnya.`,
      ringkas: `${ham} menjadi penghambat berikutnya` });
  }
  return out;
}

// ───────────────────────── Peluang dalam kata awam ─────────────────────────
/** Satu butir kepastian: berapa kali dari sekian hitungan manfaat menutup biaya (≤ 120 karakter). */
function butirKepastian(f: Fakta): string | null {
  const k = f.k;
  if (!(k.sampel > 0)) return null;
  const p = k.peluangRasioMinSatu;
  const akhir = f.vonis === "layak" ? `syarat layak sedikitnya ${AMBANG_LAYAK_PERSEN}` : `agar layak perlu sedikitnya ${AMBANG_LAYAK_PERSEN}`;
  return muatKar(MAKS_BUTIR, `Dari ${dkOrang(k.sampel)} kali hitung, manfaat menutup biaya ${kataPeluang(p)} (${persen(p)}); ${akhir}.`, `Manfaat menutup biaya pada ${persen(p)} dari ${dkOrang(k.sampel)} kali hitung; ${akhir}.`);
}
/** Butir "manfaat jauh lebih kecil daripada biaya" bila perbandingan tengah di bawah 1; null bila tidak. */
function butirManfaatKecil(f: Fakta): string | null {
  const r = f.k.rasioManfaatBiaya;
  if (!r || !Number.isFinite(r.p50) || r.p50 >= 1) return null;
  if (r.p50 < 0.005) return "Manfaat bagi pengguna diperkirakan hampir nol dibanding biaya proyek.";
  return `Manfaat bagi pengguna ${r.p50 < 0.5 ? "jauh lebih kecil" : "lebih kecil"} daripada biayanya: tiap Rp1 biaya hanya menghasilkan sekitar Rp${dkRasio(r.p50)}.`;
}

// ───────────────────────── Syarat "layak bersyarat" ─────────────────────────
interface Syarat { /** anak kalimat pendek untuk `kesimpulan` */ pendek: string; /** butir ≤ 120 karakter untuk blok */ butir: string; /** kalimat lengkap untuk rincian */ panjang: string }
function syaratAwam(f: Fakta): Syarat | null {
  const kd = f.k.kondisi;
  if (!kd) return null;
  const peluang = `Peluang syarat ini terpenuhi ${persen(kd.peluangSyarat)}; bila terpenuhi, manfaat menutup biaya pada ${persen(kd.peluangLayakBilaTerpenuhi)} kemungkinan keadaan, bila tidak hanya ${persen(kd.peluangLayakBilaTidak)}.`;
  let isi: string;
  if (kd.jenis === "titik_sempit") {
    const id = kd.rujukan?.[0];
    const label = id ? f.r.titikSempit?.tahap.find(h => h.id === id)?.label : null;
    isi = label ? `${kecil(label)} memang menjadi bagian yang paling membatasi layanan` : "bagian yang ditambah memang menjadi yang paling membatasi layanan";
  } else {
    // jenis "parameter": kalimat mesin memuat nama parameter dalam tanda kutip dan arah syarat; ambil keduanya, buang angka peluang mesin (diganti peluang terstruktur)
    const kal = awamkan(kd.kalimat);
    const nama = /"([^"]+)"/.exec(kal)?.[1] ?? null;
    const arah = /\bdi (bawah|atas)(?: atau sama dengan)? nilai dasar(?: \([^)]*\))?/i.exec(kal)?.[0] ?? null;
    isi = nama && arah ? `${kecil(nama)} ${arah}` : nama ? `${kecil(nama)} berada di sisi yang menguntungkan` : "angka yang paling menentukan berada di sisi yang menguntungkan";
  }
  return { pendek: isi, butir: muatKar(MAKS_BUTIR, `Syaratnya: ${isi} (peluang terpenuhi ${persen(kd.peluangSyarat)}).`, `Syaratnya: ${isi}.`), panjang: `Syaratnya: ${isi}. ${peluang}` };
}

// ───────────────────────── Dampak bagi daerah ─────────────────────────
const URUT_KELOMPOK: BarisDampakDaerah["kelompok"][] = ["permintaan", "ekonomi", "fiskal", "sosial"];
/** Id baris yang dikenal (pencocokan menurut id, bukan urutan); id lama dan baru dimuat agar tahan terhadap perubahan modul dampak. */
const ID = {
  kapal: ["potensi_kapal", "kapal_beralih"], kapalProyek: ["kapal_beralih"],
  pdrb: ["potensi_pdrb", "pdrb_tambahan"], pdrbPersen: ["potensi_pdrb_persen", "pdrb_persen"], kerja: ["potensi_tenaga_kerja", "tenaga_kerja"],
  pajak: ["potensi_pajak_daerah", "pajak_daerah"], retribusi: ["potensi_retribusi_daerah", "retribusi_daerah"],
  omzet: ["perputaran_proyek"], tambahan: ["perputaran_tambahan"], nilaiTambah: ["nilai_tambah"],
};
/** Jenis dampak "umum" (rumah sakit, bandara, kawasan industri): angka utama menurut urutan; penduduk dalam jangkauan, belanja pembangunan, dan potensi bersyarat tidak pernah menjadi kepala kesimpulan. */
const URUT_UMUM = ["tambahan_terpakai", "warga_terlayani", "perusahaan_masuk", "belanja_pengunjung", "nilai_tambah", "tenaga_kerja", "penerimaan_daerah"];
const LABEL_UMUM: Record<string, string> = {
  tambahan_terpakai: "Tambahan layanan terpakai", warga_terlayani: "Warga tambahan terlayani", perusahaan_masuk: "Perusahaan yang berminat masuk", belanja_pengunjung: "Belanja pengunjung di Kendal",
  nilai_tambah: "Tambahan ekonomi Kendal", tenaga_kerja: "Lapangan kerja", penerimaan_daerah: "Pajak dan retribusi daerah",
};
/** Baris pertama menurut daftar id yang punya angka (p50 > 0 bila `positif`). */
const barisAda = (d: DampakDaerah, ids: string[], positif = true): BarisDampakDaerah | null => {
  for (const id of ids) { const b = d.baris.find(x => x.id === id); if (b && b.angka && (!positif || b.angka.p50 > 0)) return b; }
  return null;
};
/** Bagian awal `teks` sebelum rentang: "sekitar 40 kapal per tahun (kemungkinan 25–70)" → "sekitar 40 kapal per tahun". */
const kepala = (teks: string): string => kecil(awam(teks)).replace(/\s*\(.*$/, "").replace(/[.,;:]+$/, "").trim();
/** Isi rentang "(kemungkinan 25–70)" → "25–70"; null bila tak ada. */
const rentangTeks = (teks: string): string | null => /\(kemungkinan ([^)]+)\)/.exec(awam(teks))?.[1] ?? null;
const tanpaWaktu = (s: string): string => s.replace(/\s+per tahun$/, "");

/** Pilih baris terpenting tiap kelompok bila jenis dampak tak dikenal: baris berangka pertama. */
function pilihBaris(d: DampakDaerah): BarisDampakDaerah[] {
  const hasil: BarisDampakDaerah[] = [];
  for (const kel of URUT_KELOMPOK) { const b = d.baris.filter(x => x.kelompok === kel).find(x => x.angka && x.angka.p50 > 0); if (b) hasil.push(b); }
  return hasil;
}
const butirNilai = (label: string, b: BarisDampakDaerah, tambah = "", rentang = false): string => {
  const kep = kepala(b.angka!.teks).replace(/^menambah ekonomi Kendal\s+/, ""), r = rentang ? rentangTeks(b.angka!.teks) : null;
  return muatKar(MAKS_ANGKA, akhiri(`${label}: ${kep}${tambah ? ` ${tambah}` : ""}${r ? ` (${r})` : ""}`), akhiri(`${label}: ${kep}${r ? ` (${r})` : ""}`), akhiri(`${label}: ${kep}`));
};

/** Satu angka dampak yang dipilih untuk ditampilkan; butir blok dan poin kesimpulan memakai pilihan yang SAMA. `kunci` = jenis angka (kapal, pdrb, pajak, kerja, ...); `ekstra` = baris pendamping (mis. persen PDRB). */
interface PilihanDampak { kunci: string; label: string; b: BarisDampakDaerah; tambah: string; rentang: boolean; ekstra: BarisDampakDaerah | null }
const UMUM_KUNCI: Record<string, string> = { tenaga_kerja: "kerja", nilai_tambah: "nilai_tambah", penerimaan_daerah: "penerimaan" };
/** Angka dampak yang dipilih (paling banyak 5), menurut id baris; pelabuhan: kapal, nilai ekonomi, pajak, retribusi, lapangan kerja; komersial: perputaran transaksi, bagian tambahan, nilai tambah, kerja, penerimaan daerah; umum: urutan `URUT_UMUM`. */
function pilihanDampak(d: DampakDaerah): PilihanDampak[] {
  const hasil: PilihanDampak[] = [];
  const tambah = (kunci: string, label: string, b: BarisDampakDaerah, tambahan = "", rentang = false, ekstra: BarisDampakDaerah | null = null): void => { hasil.push({ kunci, label, b, tambah: tambahan, rentang, ekstra }); };
  const kapal = barisAda(d, ID.kapal);
  if (d.jenis === "pelabuhan" || kapal) {
    const asal = kapal && /Semarang/i.test(kapal.label) ? " pindah dari Semarang" : " pindah ke Kendal";
    if (kapal) tambah("kapal", `Kapal yang berpotensi${asal}`, kapal, "", true);
    const pdrb = barisAda(d, ID.pdrb), persen = barisAda(d, ID.pdrbPersen);
    if (pdrb) tambah("pdrb", "Tambahan ekonomi Kendal", pdrb, persen ? `(${kepala(persen.angka!.teks).replace(/^sekitar\s+/, "")} PDRB)` : "", false, persen);
    const pajak = barisAda(d, ID.pajak), retr = barisAda(d, ID.retribusi), pad = barisAda(d, ["pad_tambahan"]);
    if (pajak || retr) { if (pajak) tambah("pajak", "Pajak daerah", pajak); if (retr) tambah("retribusi", "Retribusi daerah", retr); }
    else if (pad) tambah("pad", "Pajak dan retribusi daerah", pad);
    const kerja = barisAda(d, ID.kerja);
    if (kerja) tambah("kerja", "Lapangan kerja", kerja);
    const proyek = barisAda(d, ID.kapalProyek, false);
    if (proyek && proyek.id !== (kapal?.id ?? "")) tambah("proyek", "Bagian yang ditambah proyek ini saja", proyek);
  } else if (d.jenis === "komersial") {
    const omz = barisAda(d, ID.omzet), tam = barisAda(d, ID.tambahan), va = barisAda(d, ID.nilaiTambah), kerja = barisAda(d, ID.kerja), pad = barisAda(d, ["penerimaan_daerah", "pajak_daerah"]);
    if (omz) tambah("omzet", "Potensi perputaran transaksi", omz, "", true);
    if (tam) tambah("tambahan", "Yang benar-benar tambahan bagi Kendal", tam);
    if (va) tambah("nilai_tambah", "Tambahan ekonomi Kendal", va);
    if (kerja) tambah("kerja", "Lapangan kerja", kerja);
    if (pad) tambah("penerimaan", "Pajak dan retribusi daerah", pad);
  } else {
    for (const id of URUT_UMUM) { const b = barisAda(d, [id]); if (b && hasil.length < 3) tambah(UMUM_KUNCI[id] ?? id, LABEL_UMUM[id] ?? kapital(awam(b.label)), b, "", hasil.length === 0); }
    if (!hasil.length) for (const b of pilihBaris(d).filter(x => !/^(penduduk_jangkauan|potensi_bila_syarat|konstruksi_)/.test(x.id)).slice(0, 3)) tambah("lain", kapital(awam(b.label)), b);
    if (!barisAda(d, ["tambahan_terpakai"])) { const ps = barisAda(d, ["potensi_bila_syarat"]); if (ps) tambah("syarat", "Bila syaratnya terpenuhi", ps); }
    const kons = d.baris.find(b => /^konstruksi_belanja/.test(b.id) && b.angka && b.angka.p50 > 0) ?? d.baris.find(b => /^konstruksi_/.test(b.id) && b.angka && b.angka.p50 > 0);
    if (kons) { const kep = kepala(kons.angka!.teks); tambah("konstruksi", `Belanja pembangunan di Kendal${/sekali/i.test(kep) ? "" : " (sekali)"}`, kons, /selama pembangunan/i.test(kep) ? "" : "selama pembangunan"); }
  }
  return hasil.slice(0, 5);
}
/** Butir angka dampak untuk blok "Yang didapat bila terwujud" (paling banyak 5, pendek, satu angka per butir). */
function butirDampak(d: DampakDaerah): string[] {
  return pilihanDampak(d).map(p => butirNilai(p.label, p.b, p.tambah, p.rentang));
}
/** Butir pembuka: sifat angka (perkiraan kasar, per tahun setelah beroperasi penuh, dasarnya asumsi). */
function pembukaDampak(d: DampakDaerah): string {
  const tahun = /\b(20\d\d)\b/.exec(d.periode)?.[1];
  const dasar = /per tahun/i.test(d.periode) && /beroperasi penuh/i.test(d.periode) ? `per tahun setelah beroperasi penuh${tahun ? ` (≈${tahun})` : ""}` : kecil(awam(d.periode)).replace(/\(kira-kira (\d{4})\)/g, "(≈$1)");
  const asumsi = d.baris.some(b => b.angka?.status === "asumsi");
  return muatKar(MAKS_ANGKA, `Perkiraan kasar, ${dasar}${asumsi ? "; dasar: asumsi" : ""}`, `Perkiraan kasar, ${dasar}`);
}
/** Butir dasar perhitungan dampak (terakhir, ≤ 110 karakter): jumlah perusahaan KEK (pelabuhan) atau sifat potensi (komersial); null bila tak ada. */
function dasarDampak(d: DampakDaerah): string | null {
  const kek = /Dihitung dari sekitar ([\d.,]+) perusahaan KEK yang sudah beroperasi/i.exec(d.kesimpulan);
  if (kek) return `Dihitung dari sekitar ${kek[1]} perusahaan KEK yang sudah beroperasi.`;
  if (d.jenis === "komersial" && /bukan prakiraan penjualan/i.test([d.kesimpulan, ...d.catatan].join(" "))) return "Ini potensi kasar, bukan prakiraan penjualan atau pendapatan pengelola.";
  return null;
}

/**
 * Kalimat potensi untuk `kesimpulan` (kalimat ke-2 bila saran tidak menyediakan langkah): jawaban atas "apa untungnya bagi Kendal", dipilih menurut id baris; varian dari terkaya ke terpendek (masing-masing ≤ 28 kata).
 * Pelabuhan: kapal yang berpotensi pindah dari Semarang; mal/pasar: potensi perputaran transaksi; jenis umum: angka utama menurut `URUT_UMUM`; bila proyek belum menambah kegiatan ekonomi, kalimat pertama kesimpulan modul dampak.
 * `dipakai`: jumlah penghalang yang disebut pada kalimat pertama; `tanpaJalan`: saran menyatakan belum ada langkah yang realistis. Daftar kosong bila tak ada yang layak disebut.
 */
function kalimatPotensi(d: DampakDaerah, vonis: VonisAwam, dipakai: number, tanpaJalan: boolean): string[] {
  const hal = vonis === "belum_layak" ? (dipakai >= 2 ? "kedua hal itu teratasi" : dipakai === 1 ? "hal itu teratasi" : null) : vonis === "layak_bersyarat" ? "syaratnya terpenuhi" : null;
  const tutup = tanpaJalan ? ", tetapi belum ada langkah yang realistis (lihat “Agar bisa layak”)" : hal ? `, tetapi baru terwujud bila ${hal}` : ", tetapi masih perkiraan kasar";
  const hasil: string[] = [];
  const tambah = (...v: Array<string | null>): void => { for (const x of v) if (x && x.trim() && jumlahKata(x) <= MAKS_KATA_KALIMAT) hasil.push(rapikan(x)); };
  const kapal = barisAda(d, ID.kapal);
  if (kapal) {
    const asal = kapal.id.startsWith("potensi_") ? "dari perusahaan KEK" : "yang berpotensi pindah dari Semarang";
    tambah(akhiri(`Potensinya ada, ${kepala(kapal.angka!.teks)} ${asal}${tutup}`), akhiri(`Potensinya ada, ${kepala(kapal.angka!.teks)}${tutup}`));
    return hasil;
  }
  const omz = barisAda(d, ID.omzet), tam = barisAda(d, ID.tambahan);
  if (omz) {
    const o = kepala(omz.angka!.teks), b = tam ? tanpaWaktu(kepala(tam.angka!.teks)) : null;
    tambah(b ? akhiri(`Potensinya ada: perputaran transaksi ${o} (yang benar-benar tambahan bagi Kendal ${b})${tutup}`) : null, akhiri(`Potensinya ada: perputaran transaksi ${o}${tutup}`));
    return hasil;
  }
  if (d.jenis === "umum") {
    for (const id of URUT_UMUM) { const b = barisAda(d, [id]); if (b) { tambah(akhiri(`Potensinya ada: ${kepala(b.angka!.teks)}${tutup}`), akhiri(`Potensinya ada: ${kepala(b.angka!.teks)}`)); return hasil; } }
    const ps = barisAda(d, ["potensi_bila_syarat"]);
    if (ps) tambah(akhiri(`Potensinya ada bila syaratnya terpenuhi: ${kepala(ps.angka!.teks)}`));
    return hasil;
  }
  const pertama = pecahKalimat(kapital(awam(d.kesimpulan)))[0];
  if (pertama && jumlahKata(pertama) <= MAKS_KATA_KALIMAT && !d.baris.some(b => b.angka && b.kelompok !== "permintaan" && b.angka.p50 > 0)) { tambah(akhiri(/^Proyek ini belum menambah/.test(pertama) && !/Kendal/.test(pertama) ? `Bagi Kendal, ${kecil(pertama)}` : pertama)); return hasil; }
  const b = pilihBaris(d).find(x => x.angka && x.angka.p50 > 0);
  if (b) tambah(akhiri(`Potensinya ada, ${kecil(awam(b.label))}: ${kepala(b.angka!.teks)}${tutup}`));
  return hasil;
}

const KUAT_STATUS: Record<Status, number> = { belum_tersedia: 0, asumsi: 1, diestimasi: 2, teramati: 3 };
/** Status data yang paling lemah di antara beberapa (belum_tersedia < asumsi < diestimasi < teramati). */
const terlemah = (...s: Status[]): Status => s.reduce((a, b) => (KUAT_STATUS[b] < KUAT_STATUS[a] ? b : a));
/** Nilai dan satuan dari mesin dampak turunan dalam kata awam: uang → "Rp7,2 miliar"; selain itu "1.234 orang". `satuan` yang memuat "/tahun" ditulis "per tahun". */
function nilaiSatuan(v: number, satuan: string): string {
  const miliar = /^Rp miliar(\/tahun)?$/.exec(satuan);
  if (miliar) return `${rupiah(v)}${miliar[1] ? " per tahun" : ""}`;
  const a = Math.abs(v), t = a >= 100 ? dkOrang(a) : a >= 1 ? dkGrup(a, 1).replace(/,0$/, "") : dk(a, 2);
  const [dasar, per] = awamkan(satuan).split("/");
  return `${v < 0 ? "−" : ""}${t} ${dasar}${per ? ` per ${per}` : ""}`.trim();
}
/**
 * Butir pendek dari mesin dampak turunan templat (tambahan layanan, manfaat pengguna, nilai tambah, tenaga kerja, belanja). Dipakai bila `dampak` daerah tak ada.
 * Bila manfaat dasar nol (biaya di atas alternatif, kapasitas tak berubah/terpakai), tambahan layanan TIDAK disajikan sebagai capaian: hanya belanja dan tenaga kerja saat pembangunan.
 */
function butirDariTurunan(r: RingkasanProyek, nolManfaat: boolean): { butir: string[]; adaEkonomi: boolean; tahun: number | null; rinci: Array<{ id: string; perkiraan: string; kons: boolean; nilai: string; waktu: string; status: Status }> } {
  const t = r.dampakDenganTanpa?.turunan;
  if (!t || !t.tahun?.length) return { butir: [], adaEkonomi: false, tahun: null, rinci: [] };
  const idx = t.tahun.length - 1, tahun = t.tahun[idx];
  const OPERASIONAL = new Set(["tertangani", "terserap", "utilisasi", "antrean_hari", "biaya_per_satuan", "kapasitas_sistem", "faktor_waktu_tempuh"]);
  const KONSTRUKSI = new Set(["belanja_lokal_konstruksi", "tenaga_kerja_konstruksi"]);
  const EKONOMI = new Set(["investasi_industri", "investasi_tertanam", "pdrb_tambahan", "tenaga_kerja", "penerimaan_daerah"]);
  const butir: string[] = [], terlihat = new Set<string>(), indeksRinci = new Map<string, number>(), rinci: Array<{ id: string; perkiraan: string; kons: boolean; nilai: string; waktu: string; status: Status }> = [];
  let adaEkonomi = false;
  const tertangani = ambilAkhir(t, "tertangani", "selisih");
  const sat = t.meta?.find(x => x.id === "tertangani")?.satuan;
  if (!nolManfaat && tertangani !== null && tertangani > 0 && sat) { butir.push(muatKar(MAKS_ANGKA, akhiri(`Layanan bertambah sekitar ${nilaiSatuan(tertangani, sat)} pada ${tahun}`))); terlihat.add(tertangani.toFixed(3)); indeksRinci.set(tertangani.toFixed(3), rinci.length); rinci.push({ id: "layanan", kons: false, status: t.meta?.find(x => x.id === "tertangani")?.status ?? "asumsi", nilai: nilaiSatuan(tertangani, sat), waktu: `pada ${tahun}`, perkiraan: `Layanan bertambah sekitar ${nilaiSatuan(tertangani, sat)} pada ${tahun}` }); }
  for (const mt of t.meta ?? []) {
    if (OPERASIONAL.has(mt.id)) continue;
    const kons = KONSTRUKSI.has(mt.id);
    if (nolManfaat && !kons) continue;
    const v = kons ? t.kumulatif?.[mt.id] : t.selisih?.[mt.id]?.[idx];
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) < 1e-9) continue;
    const kunci = v.toFixed(3);
    if (terlihat.has(kunci)) { const i = indeksRinci.get(kunci); if (i !== undefined) rinci[i].status = terlemah(rinci[i].status, mt.status); continue; } // dua jalur yang bernilai sama (mis. layanan diserap dan volume tambahan) cukup disebut sekali
    terlihat.add(kunci);
    if (EKONOMI.has(mt.id)) adaEkonomi = true;
    const waktu = kons ? "selama pembangunan" : `pada ${tahun}`;
    const label = kapital(awam(mt.label)).replace(/\s*\([^)]*\)\s*$/, "");
    butir.push(muatKar(MAKS_ANGKA, akhiri(`${label}: sekitar ${nilaiSatuan(v, mt.satuan)} ${waktu}`), akhiri(`${label}: sekitar ${nilaiSatuan(v, mt.satuan)}`)));
    indeksRinci.set(kunci, rinci.length);
    rinci.push({ id: mt.id, kons, status: mt.status, nilai: nilaiSatuan(v, mt.satuan), waktu, perkiraan: `${label} sekitar ${nilaiSatuan(v, mt.satuan)} ${waktu}` });
  }
  return { butir, adaEkonomi, tahun, rinci };
}

/** Jalur ekonomi yang bernilai nol karena manfaat dasarnya nol (mesin: `bergantung_kanal_nol`), disebut sekali agar pembaca tahu angkanya bukan hilang melainkan nol. */
function kalimatEkonomiNol(r: RingkasanProyek): string | null {
  const nol = r.sebabNol;
  const t = r.dampakDenganTanpa?.turunan;
  if (!nol || !t) return null;
  const EKONOMI = ["pdrb_tambahan", "tenaga_kerja", "penerimaan_daerah", "investasi_industri", "investasi_tertanam"];
  if (!EKONOMI.some(id => nol[id])) return null;
  return "Dampak ekonomi daerah (nilai tambah, lapangan kerja, penerimaan daerah) ikut nol karena manfaat dasarnya nol.";
}

/** Butir dampak bagi warga dari mesin akses (proyek layanan/ruas): pendek. */
function butirDariAkses(r: RingkasanProyek): string[] {
  const a = r.ringkasanKeputusan.akses;
  if (!a) return [];
  const hasil: string[] = [];
  if (a.dTerlayani > 0.5) hasil.push(muatKar(MAKS_ANGKA, akhiri(`Warga tambahan terlayani: sekitar ${dkOrang(a.dTerlayani)}${r.nDesaBerubah ? ` di ${dkOrang(r.nDesaBerubah)} desa` : ""}`), akhiri(`Warga tambahan terlayani: sekitar ${dkOrang(a.dTerlayani)}`)));
  if (a.dMenit > 0.05) hasil.push(akhiri(`Perjalanan ke layanan lebih singkat sekitar ${dk(a.dMenit, 1)} menit`));
  return hasil;
}

// ───────────────────────── Saran ─────────────────────────
const NOMOR_ID = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g;
/** Nilai target biaya dari langkah saran ("Rp16,7 miliar"): diambil dari kalimat saran (apa adanya); bila tak ada, dari `nilaiTarget`. Semua angka target di kesimpulan/blok berasal dari saran, bukan dari biaya impas. */
function targetBiaya(l: LangkahSaran): string | null {
  const mm = /paling banyak (Rp[\d.,]+ (?:miliar|juta|triliun|ribu))/i.exec(l.kalimat);
  if (mm) return mm[1];
  return l.satuan === "Rp miliar" && typeof l.nilaiTarget === "number" && Number.isFinite(l.nilaiTarget) ? rupiah(l.nilaiTarget) : null;
}
/**
 * Kalimat ke-2 bila saran menyediakan jalan (vonis belum layak): langkah utama dalam bahasa ringkas, memuat judul langkah dan angka biayanya; varian dari terkaya ke terpendek (masing-masing ≤ 28 kata).
 * Angka diambil dari langkah saran (kalimat dan nilai target), tidak dari biaya impas.
 */
function varianLangkah(l: LangkahSaran): string[] {
  const awal = "Cara tercepat agar layak:";
  const judul = tanpaTitik(awamkan(l.judul)).trim();
  const pertama = pecahKalimat(awamkan(l.kalimat))[0] ?? "";
  const biayaTambah = /tambahan biaya sekitar (Rp[\d.,]+ (?:miliar|juta|triliun|ribu))/i.exec(pertama)?.[1] ?? null;
  const target = l.tuas === "biaya" ? targetBiaya(l) : null;
  const kini = l.satuan === "Rp miliar" && typeof l.nilaiKini === "number" && Number.isFinite(l.nilaiKini) ? rupiah(l.nilaiKini) : null;
  const detail = target ? `${kini ? `dari ${kini} ` : ""}menjadi paling banyak ${target}` : biayaTambah ? `tambahan biaya sekitar ${biayaTambah}` : "";
  const desk = l.tuas === "biaya" ? "" : tanpaTitik(pertama.split(";")[0]).replace(/^[^:]{0,60}:\s*/, "").trim();
  const hasil: string[] = [];
  if (judul && desk && jumlahKata(desk) <= 14 && desk.toLowerCase() !== judul.toLowerCase()) hasil.push(akhiri(`${awal} ${judul}, yaitu ${kecil(desk)}${detail ? ` (${detail})` : ""}`));
  if (judul) hasil.push(akhiri(`${awal} ${judul}${detail ? ` (${detail})` : ""}`), akhiri(`${awal} ${judul}`));
  else if (detail) hasil.push(akhiri(`${awal} ${detail}`));
  return hasil.map(rapikan).filter(x => jumlahKata(x) <= MAKS_KATA_KALIMAT);
}
/** Kalimat ke-2 bila tak ada kalimat potensi dan tak ada langkah dari saran (tanpa angka target kecuali dari saran). */
function kalimatLangkah(f: Fakta, saran: SaranLayak | null): string {
  if (saran && !saran.adaJalan && f.vonis !== "layak") return "Belum ada langkah tunggal yang realistis agar layak; lihat bagian “Agar bisa layak”.";
  if (f.vonis === "data_kurang") return "Lengkapi dulu biaya, lokasi, dan besar proyeknya agar bisa dinilai.";
  if (f.vonis === "layak") return "Langkah berikut: lanjutkan ke perencanaan rinci dan ganti angka asumsi dengan data lapangan.";
  if (f.vonis === "layak_bersyarat") return "Langkah berikut: pastikan syaratnya terpenuhi, lalu uji angka asumsinya dengan data lapangan.";
  return "Langkah berikut: kaji ulang biaya proyek dan jumlah pemakai yang diharapkan.";
}

// ───────────────────────── Kesimpulan ─────────────────────────
/** Kalimat pertama: vonis + sebab utama. `dipakai`: berapa sebab yang disebut (dipakai kalimat kedua: "hal itu" atau "kedua hal itu"). */
function kalimatVonis(f: Fakta, nama: string, sebab: Sebab[]): { teks: string; dipakai: number } {
  const Pr = kapital(sebutProyek(nama));
  const k = f.k;
  if (f.vonis === "data_kurang") return { teks: akhiri(`${Pr} belum bisa dinilai: ${kecil(tanpaTitik(awam(k.alasan[0] ?? "datanya belum cukup untuk dihitung")))}`), dipakai: 0 };
  if (f.vonis === "layak") return { teks: akhiri(`${Pr} layak dilanjutkan: manfaatnya diperkirakan melebihi biayanya pada sebagian besar kemungkinan yang dicoba (peluang ${persen(k.peluangRasioMinSatu)})`), dipakai: 0 };
  if (f.vonis === "layak_bersyarat") {
    const s = syaratAwam(f);
    const penuh = akhiri(`${Pr} bisa layak, tetapi bersyarat: manfaatnya baru menutup biaya bila ${s ? s.pendek : "syarat yang dijelaskan di bawah terpenuhi"}`);
    return { teks: jumlahKata(penuh) <= 26 ? penuh : akhiri(`${Pr} bisa layak, tetapi bersyarat; syaratnya dijelaskan di bawah`), dipakai: 0 };
  }
  const rasio = k.rasioManfaatBiaya;
  const sendiri = rasio && Number.isFinite(rasio.p50) && rasio.p50 >= 0.005 ? "manfaatnya diperkirakan jauh lebih kecil daripada biayanya" : "manfaatnya diperkirakan hampir nol dibanding biayanya";
  const dua = sebab.length >= 2 ? akhiri(`${Pr} belum layak: ${sebab[0].ringkas}, dan ${sebab[1].ringkas}`) : null;
  if (dua && jumlahKata(dua) <= 26) return { teks: dua, dipakai: 2 };
  const satu = sebab[0] ? akhiri(`${Pr} belum layak: ${sebab[0].ringkas}`) : null;
  if (satu && jumlahKata(satu) <= 26) return { teks: satu, dipakai: 1 };
  return { teks: akhiri(`${Pr} belum layak: ${sendiri}`), dipakai: 0 };
}

function susunKesimpulan(f: Fakta, m: MasukanKesimpulan, sebab: Sebab[]): string {
  const v = kalimatVonis(f, m.namaProyek, sebab);
  const saran = m.saran, l = saran?.langkah?.[0];
  const adaLangkah = !!(saran && saran.adaJalan && l && f.vonis !== "layak");
  const tanpaJalan = !!(saran && !saran.adaJalan && f.vonis !== "layak");
  let kedua: string[] = [];
  if (adaLangkah) kedua = varianLangkah(l!);
  if (!kedua.length && m.dampak) kedua = kalimatPotensi(m.dampak, f.vonis, v.dipakai, tanpaJalan);
  if (!kedua.length) kedua = [kalimatLangkah(f, saran)];
  const pertamaPendek = f.vonis === "belum_layak" && sebab[0] ? akhiri(`${kapital(sebutProyek(m.namaProyek))} belum layak: ${sebab[0].ringkas}`) : null;
  const kandidat = [...kedua.map(k => `${v.teks} ${k}`), ...(pertamaPendek && pertamaPendek !== v.teks ? kedua.map(k => `${pertamaPendek} ${k}`) : [])];
  return kandidat.find(x => jumlahKata(x) <= KATA_KESIMPULAN_IDEAL) ?? kandidat.find(x => jumlahKata(x) <= MAKS_KATA_KESIMPULAN) ?? kandidat.reduce((a, b) => (jumlahKata(b) < jumlahKata(a) ? b : a));
}

// ───────────────────────── Blok ─────────────────────────
function blokDidapat(f: Fakta, m: MasukanKesimpulan): BlokAwam {
  const isi: string[] = [];
  const d = m.dampak;
  if (d) {
    const butir = butirDampak(d);
    if (butir.length) { isi.push(pembukaDampak(d), ...butir); const dasar = dasarDampak(d); if (dasar && dasar.length <= MAKS_DASAR) isi.push(dasar); }
    else { const ks = pecahKalimat(kapital(awam(d.kesimpulan))); const kedua = ks[1] ? (ks[1].length <= MAKS_DASAR ? ks[1] : ks[1].replace(/\s*\([^)]*\)/g, "")) : ""; const pilih = /^Proyek ini belum menambah/.test(ks[0] ?? "") && kedua && kedua.length <= MAKS_DASAR ? kedua : ks[0]; if (pilih) isi.push(pilih); }
  } else {
    const turunan = butirDariTurunan(f.r, f.manfaatNol), akses = butirDariAkses(f.r);
    const semua = [...turunan.butir.slice(0, 3), ...akses.slice(0, 2)].slice(0, 5);
    if (f.manfaatNol) isi.push("Pada hitungan dasar, belum ada tambahan layanan terpakai atau penghematan biaya bagi pengguna.");
    if (semua.length) isi.push(`Perkiraan kasar${turunan.tahun ? ` pada ${turunan.tahun}` : ""}, dibanding tanpa proyek`, ...semua);
    else if (!f.manfaatNol) isi.push("Belum ada tambahan layanan yang berarti pada tahun yang dinilai.");
    const nolEkonomi = kalimatEkonomiNol(f.r);
    if (nolEkonomi) isi.push(nolEkonomi);
    else if (!turunan.adaEkonomi) isi.push("Dampak ekonomi daerah belum tersedia untuk jenis proyek ini.");
  }
  return { judul: "Yang didapat bila terwujud", isi: isi.map(s => s.trim()).filter(Boolean) };
}

/** Paling banyak tiga butir pendek: sebab atau syarat, lalu satu butir kepastian. Angka target (biaya, besaran) tidak dimuat di sini; ia hanya berasal dari saran. */
function blokMengapa(f: Fakta, sebab: Sebab[]): BlokAwam {
  const judul = f.vonis === "layak" ? "Mengapa layak" : f.vonis === "layak_bersyarat" ? "Mengapa layak bersyarat" : f.vonis === "belum_layak" ? "Mengapa belum layak" : "Mengapa belum bisa dinilai";
  const k = f.k;
  if (f.vonis === "data_kurang") return { judul, isi: k.alasan.slice(0, 2).map(a => muatKar(MAKS_BUTIR, kapital(akhiri(awam(a))))) };
  const isi: string[] = [];
  const syarat = f.vonis === "layak_bersyarat" ? syaratAwam(f) : null;
  if (syarat) isi.push(syarat.butir);
  for (const s of sebab) { if (isi.length >= 2) break; isi.push(s.butir); }
  if (!sebab.length && f.vonis !== "layak") {
    const kecilM = butirManfaatKecil(f);
    if (kecilM && isi.length < 2) isi.push(kecilM);
    const b = k.biayaImpas;
    if (b && b.sebab === "manfaat_kurang_sering" && isi.length < 2) isi.push(muatKar(MAKS_BUTIR, `Menurunkan biaya saja tidak cukup: bahkan bila biayanya nol, manfaat baru muncul pada ${persen(b.pangsaManfaatPositif)} kemungkinan.`));
  }
  const pasti = butirKepastian(f);
  if (pasti) isi.push(pasti);
  return { judul, isi: isi.slice(0, 3) };
}

function kalimatKeyakinan(f: Fakta): string {
  const k = f.k, p = `${dk(100 * k.pangsaAsumsiTakBersumber, 0)}%`;
  if (k.keyakinanData === "rendah") return `Banyak angka dasar masih asumsi (sekitar ${p} pengaruhnya pada hasil); uji dengan data lapangan.`;
  if (k.keyakinanData === "sedang") return `Sebagian angka dasar masih asumsi (sekitar ${p} pengaruhnya pada hasil); hasilnya masih perkiraan.`;
  return `Sebagian besar angka dasar sudah bersumber (asumsi sekitar ${p}), tetapi hasilnya tetap perkiraan.`;
}

function blokPerhatian(f: Fakta, m: MasukanKesimpulan): BlokAwam {
  const isi: string[] = [kalimatKeyakinan(f)];
  // dasar vonis: pelabuhan dan jenis komersial dinilai dari penghematan biaya pengguna; jenis layanan lain dari manfaat bagi pengguna layanan
  const biaya = f.r.templatId === "pelabuhan" || m.dampak?.jenis === "komersial" || m.dampak?.jenis === "pelabuhan";
  const dasar = biaya ? "penghematan biaya bagi pengguna" : "manfaat bagi pengguna layanan";
  isi.push(m.dampak ? `Vonis dihitung dari ${dasar}; dampak ekonomi daerah tidak ikut menentukannya.` : `Vonis dihitung dari ${dasar}; dampak lingkungan dan nilai waktu belum ikut.`);
  const l = f.k.lensa;
  if (l && l.kedua && l.bertentangan) isi.push("Dua cara hitung manfaat berbeda kesimpulan (satu layak, satu belum); hasilnya belum pasti.");
  else if (l && l.kedua && !l.sepakat) isi.push("Dua cara hitung manfaat memberi hasil agak berbeda; angka di sini memakai cara utama.");
  else if (f.k.pratinjau) isi.push("Ini pratinjau cepat dengan sedikit hitungan; angka bisa berubah pada hitungan penuh.");
  else if (m.saran && m.saran.langkah.length) isi.push("Langkah agar layak ada di bagian “Agar bisa layak” di bawah.");
  return { judul: "Yang perlu diperhatikan", isi: isi.slice(0, 3).map(s => muatKar(MAKS_BUTIR, s)) };
}

// ───────────────────────── Rincian teknis ─────────────────────────
function rincianDasar(f: Fakta): { label: string; teks: string }[] {
  const out: { label: string; teks: string }[] = [];
  const k = f.k, r = k.rasioManfaatBiaya;
  if (r && Number.isFinite(r.p50)) {
    out.push({ label: "Perbandingan manfaat dan biaya", teks: `${dkRasio(r.p50)}. Artinya tiap Rp1 biaya menghasilkan manfaat sekitar Rp${dkRasio(r.p50)}; sehat bila di atas 1 (manfaat melebihi biaya). Dari 10 kemungkinan keadaan, 8 menghasilkan angka antara ${dkRasio(r.p10)} dan ${dkRasio(r.p90)}. Istilah teknisnya rasio manfaat-biaya (B/C): nilai kini manfaat dibagi nilai kini biaya. Angka ${dkRasio(r.p10)}, ${dkRasio(r.p50)}, dan ${dkRasio(r.p90)} adalah persentil ke-10, ke-50 (tengah), dan ke-90 (p10, p50, p90).` });
  }
  if (k.sampel > 0) {
    const tepi = k.peluangTeks || teksPeluang(k.peluangRasioMinSatu, k.sampel);
    out.push({ label: "Kemungkinan manfaat menutup biaya", teks: `${tepi} dari ${dkOrang(k.sampel)} simulasi. Artinya, dari ${dkOrang(k.sampel)} kali hitung dengan angka asumsi yang digeser-geser (simulasi Monte Carlo), manfaat menutup biaya pada ${persen(k.peluangRasioMinSatu)} di antaranya. Selang 95% adalah kisaran yang hampir pasti memuat angka sebenarnya bila hitungan diulang tanpa batas; tanda ± menunjukkan galat karena jumlah hitungan terbatas. Layak bila sedikitnya ${AMBANG_LAYAK_PERSEN}; belum layak bila di bawah ${AMBANG_BELUM_PERSEN}.` });
  }
  if (k.horizonEkonomiTahun > 0) {
    const umur = k.umurEkonomis?.rentang?.dasar;
    if (k.horizonDariUmurEkonomis && typeof umur === "number" && Number.isFinite(umur)) {
      const jeda = k.horizonEkonomiTahun - umur;
      out.push({ label: "Lama perhitungan", teks: `${dk(k.horizonEkonomiTahun, 0)} tahun = ${dk(Math.max(0, jeda), 0)} tahun sampai beroperasi + ${dk(umur, 0)} tahun pemakaian aset (umur ekonomis, ${k.umurEkonomis.status}). Manfaat dan biaya dihitung sepanjang masa itu, bukan hanya 10 tahun pertama; istilah teknisnya horizon penilaian.` });
    } else out.push({ label: "Lama perhitungan", teks: `${dk(k.horizonEkonomiTahun, 0)} tahun, ditetapkan oleh pengguna, bukan dari umur ekonomis (lama aset dapat dipakai); istilah teknisnya horizon penilaian.` });
  }
  out.push({ label: "Kepercayaan pada data", teks: `${k.keyakinanData}. Sekitar ${dk(100 * k.pangsaAsumsiTakBersumber, 0)}% ayunan hasil berasal dari angka asumsi yang belum bersumber (rendah bila lebih dari 50%, tinggi bila 20% atau kurang). Artinya: makin tinggi, makin kuat hasilnya bersandar pada data nyata.` });
  const b = k.biayaImpas;
  if (b) {
    const isi = b.biayaMaksMiliar !== null
      ? `${b.sudahLayak ? "Proyek sudah layak pada biaya kini; batas atas biayanya" : "Batas biaya agar layak"}: ${rupiah(b.biayaMaksMiliar)} (biaya kini ${rupiah(b.biayaKiniMiliar)}${b.pengali !== null ? `, ${dk(b.pengali, 2)} kali biaya kini` : ""}).`
      : b.sebab === "manfaat_kurang_sering" ? `Tidak ada batas biaya yang membuatnya layak: bahkan bila biayanya nol, manfaat pengguna positif pada ${persen(b.pangsaManfaatPositif)} simulasi (perlu sedikitnya ${AMBANG_LAYAK_PERSEN}). Biaya kini ${rupiah(b.biayaKiniMiliar)}.` : `Belum dapat dihitung. Biaya kini ${rupiah(b.biayaKiniMiliar)}.`;
    out.push({ label: "Biaya impas (batas biaya agar layak)", teks: `${isi} Biaya impas adalah biaya tertinggi yang masih membuat proyek berstatus layak, dengan angka lain dianggap tetap.` });
  }
  const l = k.lensa;
  if (l) {
    const nm = (x: { label: string; rekomendasi: string; peluangRasioMinSatu: number; rasioP50: number }) => `${x.label} menghasilkan ${x.rekomendasi.replace("_", " ")} (peluang ${persen(x.peluangRasioMinSatu)}, perbandingan tengah ${dkRasio(x.rasioP50)})`;
    out.push({ label: "Cara menghitung manfaat (lensa)", teks: l.kedua
      ? `Cara utama, ${nm(l.utama)}. Cara pembanding, ${nm(l.kedua)}. Keduanya menilai manfaat yang sama dari sudut berbeda dan tidak dijumlahkan. ${l.sepakat ? "Kesimpulannya sama." : l.bertentangan ? "Kesimpulannya bertentangan, jadi hasilnya belum pasti." : "Kesimpulannya agak berbeda."}`
      : `Cara menghitung: ${nm(l.utama)}. Proyek ini hanya punya satu cara menghitung manfaat; istilah teknisnya lensa penilaian.` });
  }
  const a = k.akses;
  if (a) out.push({ label: "Warga tambahan yang terlayani (ΔΦ)", teks: `${dkOrang(a.dTerlayani)} warga (kemungkinan ${dkOrang(a.rentangDeltaPhi.p10)} sampai ${dkOrang(a.rentangDeltaPhi.p90)}). Φ adalah jumlah warga yang terlayani menurut jarak dan kapasitas; ΔΦ adalah selisihnya dengan dan tanpa proyek ini.` });
  if (k.rasioManfaatBiayaH10) out.push({ label: "Pembanding 10 tahun pertama", teks: `Perbandingan tengah ${dkRasio(k.rasioManfaatBiayaH10.p50)} bila hanya 10 tahun pertama dinilai (cara lama, memotong manfaat sebelum aset habis dipakai). Tidak dipakai untuk keputusan.` });
  out.push({ label: "Aturan keputusan", teks: `Layak bila peluang manfaat menutup biaya sedikitnya ${AMBANG_LAYAK_PERSEN} dan perbandingan tengah sedikitnya 1; belum layak bila peluang di bawah ${AMBANG_BELUM_PERSEN} atau 9 dari 10 hasil di bawah 1; selain itu layak bersyarat. Aturan versi ${k.versiAturan}.` });
  return out;
}

/** Rincian lengkap (dilipat di antarmuka): penjelasan sebab dan syarat, narasi dampak bagi daerah, lalu angka teknis dengan artinya. Angka biaya impas hanya di sini (angka target di kesimpulan/blok berasal dari saran). */
function rincian(f: Fakta, m: MasukanKesimpulan, sebab: Sebab[]): { label: string; teks: string }[] {
  const depan: { label: string; teks: string }[] = [];
  if (m.dampak) depan.push({ label: "Penjelasan dampak bagi daerah", teks: [m.dampak.kesimpulan, ...m.dampak.catatan].map(x => kapital(akhiri(awam(x)))).join(" ") });
  if (sebab.length) depan.push({ label: "Penjelasan rinci penyebab", teks: sebab.map(x => x.kalimat).join(" ") });
  const sy = f.vonis === "layak_bersyarat" ? syaratAwam(f) : null;
  if (sy) depan.push({ label: "Syarat dan peluangnya", teks: sy.panjang });
  return [...depan, ...rincianDasar(f)];
}

// ───────────────────────── Poin kesimpulan ─────────────────────────
// Kesimpulan kartu dalam bentuk butir: tiap poin = satu kalimat awam berangka (`ringkas`) + perhitungannya (`hitung`, tampil saat diketuk). Dua kelompok:
// "didapat" (1–5 poin): angka dampak bagi daerah dari baris YANG SAMA dengan blok "Yang didapat bila terwujud" (pilihan `pilihanDampak`); "penilaian": satu poin vonis (ringkas diawali "<judul vonis>: ") lalu 1–3 poin sebab.
// Tidak ada angka baru (semua dari masukan); id stabil dan tanpa angka agar poin yang sedang dibuka tidak menutup ketika kartu dihitung ulang (saran tiba belakangan); murni dan deterministik.
const MAKS_KATA_POIN = 24, MAKS_POIN = 9;
/** Kalimat poin: varian pertama yang muat dalam batas kata, selalu berakhir titik; bila tak ada yang muat, varian terpendek. */
const satuKalimat = (...varian: Array<string | null | undefined>): string => {
  const ada = varian.filter((x): x is string => !!x && !!x.trim()).map(x => akhiri(rapikan(x)));
  return ada.find(x => jumlahKata(x) <= MAKS_KATA_POIN) ?? ada.reduce((a, b) => (jumlahKata(b) < jumlahKata(a) ? b : a), ada[0] ?? "");
};
/** Isi perhitungan: istilah diganti kata sehari-hari, huruf awal kapital, berakhir titik; kalimat tidak dipotong. */
const teksHitung = (s: string): string => akhiri(kapital(awamkan(s).replace(/(\d)\s?% perhitungan/g, "$1% hitungan")));
const hitungBaris = (label: string, teks: string | null | undefined): BarisHitungPoin[] => (teks && teks.trim() ? [{ label, teks: teksHitung(teks) }] : []);

/** Peluang untuk dibaca pada poin: ujung rentang tidak ditulis "0%" atau "100%" (hitungan berulang tak pernah memberi kepastian mutlak); ambang sama dengan teksPeluang di panel (≤ 0,5% → "kurang dari 1%", ≥ 99,5% → "lebih dari 99%"). */
const persenAwam = (p: number): string => (p <= 0.005 ? "kurang dari 1%" : p >= 0.995 ? "lebih dari 99%" : persen(p));
const rentangAwam = (b: BarisDampakDaerah): string => { const r = rentangTeks(b.angka!.teks); return r ? ` (kemungkinan ${r})` : ""; };
const kepalaAngka = (b: BarisDampakDaerah): string => kepala(b.angka!.teks).replace(/^menambah ekonomi Kendal\s+/, "");
const tempatDariLabel = (label: string): string => { const t = /di dalam ([^()]+?) ini\b/i.exec(label)?.[1]; return t ? `${kecil(awamkan(t))} ini` : "proyek ini"; };

/** Satu kalimat poin dari satu angka dampak (kapal, PDRB, pajak, kerja, perputaran, ...); selalu memuat rentang "(kemungkinan X–Y)" bila ada dan muat. */
function ringkasPilihan(p: PilihanDampak, adaOmzet: boolean): string {
  const b = p.b, kep = kepalaAngka(b), r = rentangAwam(b), Kep = kapital(kep);
  const dengan = (awal: string): string => satuKalimat(`${awal} ${kep}${r}`, `${awal} ${kep}`);
  switch (p.kunci) {
    case "kapal": { const asal = /Semarang/i.test(b.label) ? "dari Semarang ke Kendal" : "ke Kendal"; return satuKalimat(`${Kep} berpotensi pindah ${asal}${r}`, `${Kep} berpotensi pindah ${asal}`); }
    case "pdrb": return dengan("Menambah ekonomi Kendal");
    case "pajak": { const e = p.ekstra?.angka; return e ? satuKalimat(`Pajak daerah ${tanpaWaktu(kep)} dan retribusi daerah ${kepala(e.teks)}`) : dengan("Pajak daerah"); }
    case "retribusi": return dengan("Retribusi daerah");
    case "pad": return dengan("Pajak dan retribusi daerah");
    case "penerimaan": return dengan("Menambah pajak dan retribusi daerah");
    case "kerja": return dengan("Menopang lapangan kerja bagi");
    case "omzet": return dengan(`Perputaran transaksi di dalam ${tempatDariLabel(b.label)} berpotensi`);
    case "tambahan": return dengan(adaOmzet ? "Dari perputaran itu, yang benar-benar tambahan bagi Kendal" : "Yang benar-benar tambahan bagi Kendal");
    case "nilai_tambah": return dengan("Menambah ekonomi Kendal");
    case "proyek": return dengan("Bagian yang ditambah proyek ini saja:");
    case "tambahan_terpakai": return dengan("Tambahan layanan yang terpakai");
    case "warga_terlayani": return dengan("Warga tambahan yang terlayani");
    case "perusahaan_masuk": return dengan("Perusahaan yang berminat masuk");
    case "belanja_pengunjung": return dengan("Belanja pengunjung di Kendal");
    case "syarat": return dengan("Bila syaratnya terpenuhi, potensinya");
    case "konstruksi": { const sp = /selama pembangunan/i.test(kep) ? "" : " selama pembangunan", sk = /sekali/i.test(kep) ? "" : ", sekali saja"; return satuKalimat(`Belanja pembangunan di Kendal ${kep}${sp}${sk}${r}`, `Belanja pembangunan di Kendal ${kep}${sp}${sk}`); }
    default: return satuKalimat(`${kapital(awam(b.label))}: ${kep}${r}`, `${kapital(awam(b.label))}: ${kep}`);
  }
}
/** Perhitungan satu poin dampak: angka dengan rentangnya, cara menghitung dari modul dampak, baris pendukung (persen PDRB, syarat potensi), periode berlaku, dan dasar perhitungan (poin pertama). */
function hitungPilihan(p: PilihanDampak, d: DampakDaerah, pertama: boolean): BarisHitungPoin[] {
  const a = p.b.angka!;
  const baris: BarisHitungPoin[] = [];
  if (p.kunci === "pajak" && p.ekstra?.angka) baris.push(...hitungBaris("Perkiraan pajak daerah", a.teks), ...hitungBaris("Cara menghitung pajak", a.cara), ...hitungBaris("Perkiraan retribusi daerah", p.ekstra.angka.teks), ...hitungBaris("Cara menghitung retribusi", p.ekstra.angka.cara));
  else {
    baris.push(...hitungBaris("Perkiraan", a.teks.replace(/^\s*menambah ekonomi Kendal\s+/i, "")), ...hitungBaris("Cara menghitung", a.cara));
    if (p.kunci === "pdrb" && p.ekstra?.angka) baris.push(...hitungBaris("Setara berapa persen PDRB", p.ekstra.angka.teks), ...hitungBaris("Cara menghitung persen", p.ekstra.angka.cara));
    const syarat = /\(([^()]{8,})\)\s*$/.exec(p.b.label)?.[1];
    if (p.kunci === "kapal" && syarat) baris.push(...hitungBaris("Syarat potensi ini", syarat));
  }
  if (p.kunci !== "konstruksi") baris.push(...hitungBaris("Berlaku untuk", d.periode));
  if (pertama) baris.push(...hitungBaris("Dasar perhitungan", dasarDampak(d)));
  return baris;
}
/** Poin "didapat" dari baris dampak daerah (pilihan yang sama dengan blok); pajak dan retribusi yang berurutan digabung menjadi satu poin. */
function poinDariDampak(d: DampakDaerah): PoinKesimpulan[] {
  const pil = pilihanDampak(d), adaOmzet = pil.some(x => x.kunci === "omzet");
  const hasil: PoinKesimpulan[] = [];
  for (let i = 0; i < pil.length; i++) {
    let p = pil[i], gabung = false;
    const lanjut = pil[i + 1];
    if (p.kunci === "pajak" && lanjut?.kunci === "retribusi" && lanjut.b.angka) { p = { ...p, ekstra: lanjut.b }; gabung = true; i++; }
    if (!p.b.angka) continue;
    hasil.push({ id: gabung ? "didapat-penerimaan" : `didapat-${p.b.id}`, kelompok: "didapat", ringkas: ringkasPilihan(p, adaOmzet), hitung: hitungPilihan(p, d, hasil.length === 0), status: p.b.angka.status });
  }
  return hasil;
}
/** Dampak daerah tanpa angka (mis. proyek belum menambah kegiatan ekonomi): kalimat pertama narasi modul dampak, dengan penjelasan dan catatannya sebagai perhitungan. */
function poinNarasiDampak(d: DampakDaerah): PoinKesimpulan | null {
  const ks = pecahKalimat(kapital(awam(d.kesimpulan)));
  const kandidat = ks.flatMap(s => [s, s.replace(/\s*\([^)]*\)/g, "")]).map(s => akhiri(rapikan(s))).filter(s => jumlahKata(s) <= MAKS_KATA_POIN && jumlahKata(s) >= 5);
  if (!kandidat.length) return null;
  const k0 = kandidat[0], ringkas = /^Proyek ini belum menambah/.test(k0) && !/Kendal/.test(k0) ? `Bagi Kendal, ${kecil(k0)}` : k0;
  return { id: "didapat-ringkasan-dampak", kelompok: "didapat", ringkas: satuKalimat(ringkas, k0), hitung: [...hitungBaris("Penjelasan", d.kesimpulan), ...d.catatan.slice(0, 3).flatMap(c => hitungBaris("Catatan", c))] };
}
/** Poin warga terlayani dan waktu tempuh dari mesin akses (proyek layanan atau ruas). */
function poinAkses(r: RingkasanProyek): PoinKesimpulan[] {
  const a = r.ringkasanKeputusan.akses;
  if (!a) return [];
  const hasil: PoinKesimpulan[] = [];
  const rentang = Number.isFinite(a.rentangDeltaPhi.p10) && Number.isFinite(a.rentangDeltaPhi.p90) && dkOrang(a.rentangDeltaPhi.p10) !== dkOrang(a.rentangDeltaPhi.p90) ? ` (kemungkinan ${dkOrang(a.rentangDeltaPhi.p10)}–${dkOrang(a.rentangDeltaPhi.p90)})` : "";
  if (a.dTerlayani > 0.5) {
    const desa = r.nDesaBerubah ? ` di ${dkOrang(r.nDesaBerubah)} desa` : "";
    hasil.push({ id: "didapat-warga-terlayani", kelompok: "didapat", status: "diestimasi", ringkas: satuKalimat(`Warga tambahan yang terlayani sekitar ${dkOrang(a.dTerlayani)} orang${desa}${rentang}`, `Warga tambahan yang terlayani sekitar ${dkOrang(a.dTerlayani)} orang${desa}`, `Warga tambahan yang terlayani sekitar ${dkOrang(a.dTerlayani)} orang`),
      hitung: [...hitungBaris("Perkiraan", `Sekitar ${dkOrang(a.dTerlayani)} warga tambahan terlayani${rentang}`), ...hitungBaris("Cara menghitung", "Jumlah warga yang terlayani menurut jarak dan kapasitas layanan, dibandingkan antara dengan proyek dan tanpa proyek"), ...hitungBaris("Desa yang terpengaruh", r.nDesaBerubah ? `${dkOrang(r.nDesaBerubah)} desa mengalami perubahan layanan` : null)] });
  }
  if (a.dMenit > 0.05) hasil.push({ id: "didapat-waktu-tempuh", kelompok: "didapat", status: "diestimasi", ringkas: satuKalimat(`Perjalanan ke layanan lebih singkat sekitar ${dk(a.dMenit, 1)} menit`), hitung: [...hitungBaris("Perkiraan", `Sekitar ${dk(a.dMenit, 1)} menit lebih singkat`), ...hitungBaris("Cara menghitung", "Selisih waktu tempuh ke layanan antara dengan proyek dan tanpa proyek")] });
  return hasil;
}
/** Poin "didapat" bila dampak daerah tidak ada: fakta dari ringkasan proyek (tambahan layanan, belanja pembangunan, warga terlayani, dst.), atau pernyataan nol yang jujur. */
function poinDariRingkasan(f: Fakta, tanpaEkonomiBelum: boolean, d: DampakDaerah | null): PoinKesimpulan[] {
  const hasil: PoinKesimpulan[] = [];
  const turunan = butirDariTurunan(f.r, f.manfaatNol);
  const sebabNol = f.kalimatNol ? (biayaDiAtasAlternatifAwam(f.kalimatNol)?.panjang ?? f.kalimatNol) : null;
  if (f.manfaatNol) hasil.push({ id: "didapat-nol", kelompok: "didapat", ringkas: "Pada hitungan dasar, belum ada tambahan layanan terpakai atau penghematan biaya bagi pengguna.", hitung: hitungBaris("Sebabnya", sebabNol ?? "Manfaat dasarnya nol menurut perhitungan") });
  for (const x of turunan.rinci.slice(0, 3)) {
    hasil.push({ id: `didapat-${x.id}`, kelompok: "didapat", status: x.status, ringkas: satuKalimat(x.perkiraan),
      hitung: [...hitungBaris("Perkiraan", `Sekitar ${x.nilai} ${x.waktu}`), ...hitungBaris("Cara menghitung", x.kons ? "Jumlah selama masa pembangunan, dari perhitungan dampak proyek" : `Selisih antara keadaan dengan proyek dan tanpa proyek pada ${turunan.tahun ?? "tahun yang dinilai"}, dari perhitungan dampak proyek`)] });
  }
  hasil.push(...poinAkses(f.r));
  const nolEkonomi = kalimatEkonomiNol(f.r);
  if (hasil.length < 5) {
    if (nolEkonomi) hasil.push({ id: "didapat-ekonomi-nol", kelompok: "didapat", ringkas: nolEkonomi, hitung: hitungBaris("Sebabnya", sebabNol ?? nolEkonomi) });
    else if (!turunan.adaEkonomi && !tanpaEkonomiBelum) hasil.push(hasil.length ? { id: "didapat-ekonomi-belum", kelompok: "didapat", ringkas: "Dampak ekonomi daerah belum tersedia untuk jenis proyek ini.", status: "belum_tersedia", hitung: hitungBaris("Yang diperlukan", "Perlu data ekonomi dari dinas terkait di Kendal agar dampak ekonomi bisa dihitung") } : poinBelumAda(d));
  }
  return hasil;
}
/** Satu poin jujur bila tak ada apa pun yang dapat dihitung; instansi disebut bila modul dampak menuliskannya pada catatan (tidak dikarang). */
function poinBelumAda(d: DampakDaerah | null): PoinKesimpulan {
  const perlu = d ? d.catatan.flatMap(c => pecahKalimat(awam(c))).find(s => /perlu data/i.test(s)) : null;
  return { id: "didapat-belum-ada", kelompok: "didapat", ringkas: "Dampak bagi daerah belum dapat dihitung dari data yang ada.", status: "belum_tersedia",
    hitung: hitungBaris("Yang diperlukan", perlu ?? "Perlu data dari dinas terkait di Kendal agar dampak bagi daerah bisa dihitung") };
}
function poinDidapat(f: Fakta, m: MasukanKesimpulan): PoinKesimpulan[] {
  const d = m.dampak;
  let hasil: PoinKesimpulan[] = d ? poinDariDampak(d) : [];
  if (!hasil.length) {
    const narasi = d ? poinNarasiDampak(d) : null;
    hasil = [...(narasi ? [narasi] : []), ...poinDariRingkasan(f, !!narasi, d)];
  }
  if (!hasil.length) hasil = [poinBelumAda(d)];
  const lihat = new Set<string>();
  return hasil.filter(x => (lihat.has(x.id) ? false : (lihat.add(x.id), true))).slice(0, 5);
}

/** Perbandingan manfaat dan biaya dalam kata sehari-hari (tengah dan kisaran); null bila angkanya tak ada. */
function teksManfaatBiaya(f: Fakta): string | null {
  const r = f.k.rasioManfaatBiaya;
  if (!r || !Number.isFinite(r.p50) || !Number.isFinite(r.p10) || !Number.isFinite(r.p90)) return null;
  if (r.p50 < 0.005) return `Manfaat bagi pengguna diperkirakan hampir nol dibanding biaya proyek (nilai tengah). Pada 80% keadaan yang dicoba, tiap Rp1 biaya menghasilkan manfaat antara Rp${dkRasio(r.p10)} dan Rp${dkRasio(r.p90)}. Proyek sehat bila manfaat melebihi biaya, yaitu di atas Rp1 untuk tiap Rp1 biaya.`;
  return `Tiap Rp1 biaya menghasilkan manfaat sekitar Rp${dkRasio(r.p50)} (nilai tengah). Pada 80% keadaan yang dicoba, angkanya antara Rp${dkRasio(r.p10)} dan Rp${dkRasio(r.p90)}. Proyek sehat bila manfaat melebihi biaya, yaitu di atas Rp1 untuk tiap Rp1 biaya.`;
}
/** "Yang perlu berubah": langkah pertama saran (angka apa adanya dari saran), atau ringkasan saran bila belum ada jalan; kosong bila tak ada saran atau vonis sudah layak. */
function barisPerubahan(m: MasukanKesimpulan, f: Fakta): BarisHitungPoin[] {
  const s = m.saran, l = s?.langkah?.[0];
  if (!s || f.vonis === "layak") return [];
  if (s.adaJalan && l) return hitungBaris("Yang perlu berubah", `${tanpaTitik(awamkan(l.judul))}. ${l.kalimat}`);
  return hitungBaris("Yang perlu berubah", s.ringkas);
}
/** Satu sebab atau syarat sebagai poin: kalimat pendek dan perhitungannya (angka yang dibandingkan, akibatnya). */
interface ItemSebab { ringkas: string; hitung: BarisHitungPoin[] }
function itemSebab(s: Sebab, f: Fakta): ItemSebab {
  const [pertama, ...sisa] = pecahKalimat(s.kalimat);
  const LABEL: Record<string, string> = { biaya_layanan_tinggi: "Biaya bagi pengguna", bukan_penghambat: "Yang ditambah dan yang membatasi", kapasitas_menganggur: "Yang terpakai", muatan_kurang: "Pemakaian kapasitas", penghambat_berikut: "Penghambat berikutnya" };
  const ringkas = satuKalimat(s.butir, kapital(s.ringkas));
  // bila kalimat pertama sama dengan ringkas, perhitungannya memakai kalimat lengkap (angka dan akibatnya) agar baris pertama bukan salinan ringkas
  const sama = !!pertama && akhiri(rapikan(pertama)).toLowerCase() === ringkas.toLowerCase();
  const label = LABEL[s.kode] ?? "Angka dasarnya";
  const hitung = sama || !sisa.length ? hitungBaris(label, sama ? s.kalimat : pertama) : [...hitungBaris(label, pertama), ...hitungBaris("Penjelasan", sisa.join(" "))];
  if (s.kode === "bukan_penghambat" && f.kapPenghambat !== null && f.satuanLayanan) hitung.push(...hitungBaris("Kapasitas bagian yang membatasi", `Sekitar ${dkOrang(f.kapPenghambat)} ${f.satuanLayanan} setelah proyek`));
  return { ringkas, hitung };
}
function itemManfaat(f: Fakta): ItemSebab | null {
  const r = f.k.rasioManfaatBiaya, teks = teksManfaatBiaya(f);
  if (!r || !teks) return null;
  const ringkas = r.p50 < 0.005 ? "Manfaat bagi pengguna diperkirakan hampir nol dibanding biaya proyek." : r.p50 < 1 ? butirManfaatKecil(f) : `Tiap Rp1 biaya menghasilkan manfaat sekitar Rp${dkRasio(r.p50)} (nilai tengah).`;
  return { ringkas: satuKalimat(ringkas, `Tiap Rp1 biaya menghasilkan manfaat sekitar Rp${dkRasio(r.p50)}`), hitung: hitungBaris("Perbandingan manfaat dan biaya", teks) };
}
/** Poin sebab (1–3) dari alasan keputusan: sama dengan isi blok "Mengapa ...", tanpa butir kepastian (sudah di poin vonis). */
function poinSebab(f: Fakta, m: MasukanKesimpulan, sebab: Sebab[]): PoinKesimpulan[] {
  const k = f.k, item: ItemSebab[] = [];
  if (f.vonis === "data_kurang") {
    for (const a of k.alasan.slice(0, 2)) { const t = kapital(akhiri(awam(a))); item.push({ ringkas: satuKalimat(t, pecahKalimat(t)[0], "Datanya belum cukup untuk dinilai."), hitung: [...hitungBaris("Yang diperlukan", "Lengkapi dulu biaya, lokasi, dan besar proyeknya agar bisa dinilai"), ...hitungBaris("Alasan dari penilaian", `Penilaian belum bisa dilanjutkan karena ${kecil(tanpaTitik(awam(a)))}`)] }); }
  } else if (f.vonis === "layak") {
    const man = itemManfaat(f);
    if (man) item.push(man);
    item.push({ ringkas: satuKalimat(kalimatKeyakinan(f)), hitung: hitungBaris("Seberapa kuat datanya", `Keyakinan data ${k.keyakinanData}: sekitar ${dk(100 * k.pangsaAsumsiTakBersumber, 0)}% ayunan hasil berasal dari angka asumsi yang belum bersumber`) });
  } else {
    const sy = f.vonis === "layak_bersyarat" ? syaratAwam(f) : null;
    const kd = f.k.kondisi;
    if (sy && kd) item.push({ ringkas: satuKalimat(`Syaratnya: ${sy.pendek} (peluang terpenuhi ${persenAwam(kd.peluangSyarat)})`, sy.butir), hitung: hitungBaris("Syarat dan peluangnya", `Syaratnya: ${sy.pendek}. Peluang syarat ini terpenuhi ${persenAwam(kd.peluangSyarat)}. Bila terpenuhi, peluang manfaat menutup biaya ${persenAwam(kd.peluangLayakBilaTerpenuhi)}; bila tidak, ${persenAwam(kd.peluangLayakBilaTidak)}`) });
    for (const s of sebab) { if (item.length >= 3) break; item.push(itemSebab(s, f)); }
    if (!item.length) {
      const man = itemManfaat(f);
      if (man && f.k.rasioManfaatBiaya && f.k.rasioManfaatBiaya.p50 < 1) item.push(man);
      const b = k.biayaImpas;
      if (b && b.sebab === "manfaat_kurang_sering") { const t = `Bahkan bila biayanya nol, manfaat baru muncul pada ${persen(b.pangsaManfaatPositif)} kemungkinan; syarat layak sedikitnya ${AMBANG_LAYAK_PERSEN}`; item.push({ ringkas: satuKalimat(t), hitung: hitungBaris("Peluang manfaat positif", `Bahkan bila biayanya nol, manfaat bagi pengguna positif pada ${persen(b.pangsaManfaatPositif)} kemungkinan, sedangkan syarat layak sedikitnya ${AMBANG_LAYAK_PERSEN}. Karena itu menurunkan biaya saja tidak cukup untuk membuatnya layak`) }); }
    }
  }
  const perubahan = barisPerubahan(m, f);
  if (item.length && perubahan.length) item[0] = { ...item[0], hitung: [...item[0].hitung, ...perubahan] };
  return item.slice(0, 3).map((x, i) => ({ id: `penilaian-sebab-${i + 1}`, kelompok: "penilaian", ringkas: x.ringkas, hitung: x.hitung.length ? x.hitung : hitungBaris("Penjelasan", x.ringkas) }));
}
/** Poin vonis: ringkas diawali "<judul vonis>: " lalu satu alasan berangka; perhitungan: kesimpulan, perbandingan manfaat dan biaya, peluang, aturan keputusan, masa penilaian, kepercayaan pada data. */
function poinVonis(f: Fakta, m: MasukanKesimpulan, kesimpulan: string, tanpaSebab: boolean): PoinKesimpulan {
  const k = f.k, judul = JUDUL_VONIS[f.vonis], p = k.peluangRasioMinSatu, adaPeluang = k.sampel > 0 && Number.isFinite(p);
  const alasanAlt = kecil(tanpaTitik(awam(k.alasan[0] ?? "datanya belum cukup untuk dinilai")));
  let ringkas: string;
  if (f.vonis === "data_kurang" || !adaPeluang) ringkas = satuKalimat(`${judul}: ${alasanAlt}`, `${judul}: datanya belum cukup untuk dinilai`);
  else if (f.vonis === "belum_layak") ringkas = satuKalimat(`${judul}: peluang manfaat menutup biaya ${p <= 0.005 ? "kurang dari 1%" : `baru ${persenAwam(p)}`} (syarat layak: ${AMBANG_LAYAK_PERSEN})`);
  else if (f.vonis === "layak") ringkas = satuKalimat(`${judul}: peluang manfaat menutup biaya ${persenAwam(p)} (syarat layak: ${AMBANG_LAYAK_PERSEN})`);
  else ringkas = satuKalimat(p >= AMBANG_PELUANG_LAYAK ? `${judul}: peluang manfaat menutup biaya ${persenAwam(p)}, tetapi masih ada syarat yang harus dipenuhi` : `${judul}: peluang manfaat menutup biaya ${persenAwam(p)}; layak penuh bila sedikitnya ${AMBANG_LAYAK_PERSEN}`);
  const hitung: BarisHitungPoin[] = [{ label: "Kesimpulan", teks: kesimpulan }];
  if (f.vonis === "data_kurang") hitung.push(...hitungBaris("Yang kurang", k.alasan[0] ?? "datanya belum cukup untuk dinilai"));
  else {
    hitung.push(...hitungBaris("Manfaat dibanding biaya", teksManfaatBiaya(f)));
    if (adaPeluang) hitung.push(...hitungBaris("Peluang manfaat menutup biaya", `Dari ${dkOrang(k.sampel)} kali hitung dengan angka asumsi yang digeser-geser, peluang manfaat menutup biaya ${persenAwam(p)} (${kataPeluang(p)}). Syarat layak: sedikitnya ${AMBANG_LAYAK_PERSEN}`));
    hitung.push(...hitungBaris("Aturan keputusan", `Layak bila peluang itu sedikitnya ${AMBANG_LAYAK_PERSEN} dan nilai tengah manfaat melebihi biaya. Belum layak bila peluangnya di bawah ${AMBANG_BELUM_PERSEN} atau hampir semua hasil menunjukkan manfaat di bawah biaya. Di antaranya layak bersyarat`));
    const umur = k.umurEkonomis?.rentang?.dasar;
    if (k.horizonEkonomiTahun > 0) hitung.push(...hitungBaris("Lama penilaian", `Manfaat dan biaya dihitung sepanjang ${dk(k.horizonEkonomiTahun, 0)} tahun${k.horizonDariUmurEkonomis && typeof umur === "number" && Number.isFinite(umur) ? `, mencakup masa pakai aset sekitar ${dk(umur, 0)} tahun setelah beroperasi` : ""}`));
    hitung.push(...hitungBaris("Kepercayaan pada data", kalimatKeyakinan(f)));
  }
  if (tanpaSebab) hitung.push(...barisPerubahan(m, f));
  return { id: "penilaian-vonis", kelompok: "penilaian", ringkas, tanda: f.vonis, hitung };
}
/** Poin kesimpulan: semua poin "didapat" lebih dulu, lalu "penilaian" (vonis, lalu sebab); paling banyak 9; id unik. */
function susunPoin(f: Fakta, m: MasukanKesimpulan, sebab: Sebab[], kesimpulan: string): PoinKesimpulan[] {
  const didapat = poinDidapat(f, m), sebabPoin = poinSebab(f, m, sebab);
  const semua = [...didapat, poinVonis(f, m, kesimpulan, sebabPoin.length === 0), ...sebabPoin];
  const lihat = new Set<string>();
  return semua.filter(x => (lihat.has(x.id) ? false : (lihat.add(x.id), true))).slice(0, MAKS_POIN);
}

// ───────────────────────── Titik masuk ─────────────────────────
export function kesimpulanAwam(m: MasukanKesimpulan): KesimpulanAwam {
  const f = susunFakta(m);
  const sebab = sebabSebab(f);
  const blok = [blokDidapat(f, m), blokMengapa(f, sebab), blokPerhatian(f, m)].map(b => ({ judul: b.judul, isi: b.isi.map(rapikan).filter(Boolean) }));
  const kesimpulan = rapikan(susunKesimpulan(f, m, sebab));
  return { vonis: f.vonis, judulVonis: JUDUL_VONIS[f.vonis], kesimpulan, blok, rincianTeknis: rincian(f, m, sebab), poin: susunPoin(f, m, sebab, kesimpulan) };
}
