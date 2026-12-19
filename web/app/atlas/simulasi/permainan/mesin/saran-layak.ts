// SARAN AGAR LAYAK (E1-c). `saranAgarLayak(ctx, scn, proyekId, { sampel? })` menghitung ULANG keputusan sebuah proyek berbasis templat dengan mengubah satu tuas pada satu waktu lalu kombinasinya,
// dan hanya melaporkan langkah yang BENAR-BENAR menaikkan vonis menurut mesin (bukan tebakan). Tuas: biaya (batas biaya impas), permintaan (skala pendorong permintaan templat, `skalaPermintaan`),
// perbesar proyek sendiri (kapasitas), aksi pendamping templat yang sama dipasang bersama, dan kombinasi biaya turun + permintaan naik. Semua evaluasi memakai simulasi yang SAMA dengan kartu keputusan
// (benih tetap BENIH_BAWAAN; bilangan acak bersama: sampel ke-i memakai undian yang sama pada setiap tuas) dan aturan keputusan yang sama (`tentukanRekomendasi`; ambang TIDAK diubah). Deterministik.
// Pencarian memakai `sampel` (bawaan 200, cepat); setiap langkah yang dilaporkan lalu DISAHKAN ulang pada paling sedikit 400 simulasi (resolusi kartu), dan angka target diperketat bila perlu, sehingga
// mengikuti saran persis memberi vonis yang tertulis pada kartu. Target dibulatkan KE ARAH YANG AMAN (biaya ke bawah, permintaan ke atas).
// Kejujuran: langkah yang secara hitungan bisa tetapi sangat berat (biaya harus turun lebih dari separuh, permintaan lebih dari dua kali lipat, dst.) ditandai berat; bila hanya itu yang ada,
// `adaJalan = false` dan alasan awam (mis. biaya pengguna masih di atas jalur alternatif, muatan kurang) ditulis. Kontrak tipe: saran-dampak-tipe.ts. Dipanggil UI SETELAH kartu tampil.
import type { Scenario, Status } from "./jenis.ts";
import type { MasukanSistem, ProyekUmum, Rekomendasi, TemplatProyek } from "./dampak-tipe.ts";
import type { Konteks } from "./simulasi.ts";
import type { HasilLangkah, LangkahSaran, SaranLayak } from "./saran-dampak-tipe.ts";
import { keProyekUmum } from "./konversi.ts";
import { templatDariUmum } from "./templat-proyek.ts";
import { ambilSkenario, biayaBawaan, kelompokkanSistem, simulasiSistem, statusTerlemah } from "./proyek-umum.ts";
import { masukanProyek } from "./hasil-sistem.ts";
import { nilaiEkonomi } from "./ekonomi-proyek.ts";
import { sebabManfaatNol } from "./dampak-turunan.ts";
import { AMBANG_PELUANG_LAYAK, BENIH_BAWAAN, ambilSampel, bagianRasioMencapai, cariPengaliImpas, hitungBiayaImpas, p103090, persenPeluang, rasioDenganPengaliBiaya, tentukanRekomendasi } from "./ketidakpastian.ts";
import { dk, dkGrup } from "./rumus.ts";

export interface OpsiSaran { sampel?: number }

/** Jumlah simulasi bawaan untuk MENCARI langkah (cepat); langkah yang dilaporkan disahkan pada paling sedikit SAMPEL_PENGESAHAN. */
export const SAMPEL_SARAN = 200;
export const SAMPEL_PENGESAHAN = 400;
/** Permintaan paling banyak sekian kali perkiraan kini yang masih dicoba; di atas itu dianggap tak masuk akal sebagai syarat. */
export const SKALA_PERMINTAAN_MAKS = 8;
const GRID_SKALA = [1.1, 1.25, 1.5, 2, 3, 4, 6, 8];
const KELIPATAN_PERBESAR = [1.5, 2, 3, 5];
/** Paket pendamping paling banyak sekian pekerjaan lain (saran yang masih bisa dijalankan; dan menjaga waktu hitung). */
const MAKS_PENDAMPING = 2;
/** Dalam kombinasi biaya tidak diminta turun lebih dari ini (sisa biaya paling sedikit 25% dari kini). */
const SISA_BIAYA_MIN = 0.25;
/**
 * Di atas ini sebuah langkah ditandai "berat" (secara hitungan bisa, tetapi sangat sulit): biaya turun > 50%, permintaan naik > 100%, perbesar ≥ 3 kali, tambahan biaya paket pendamping > 400% dari biaya kini
 * (pekerjaan pendamping yang saling melengkapi wajar lebih mahal daripada satu pekerjaan; biayanya selalu ditulis pada kalimat langkah).
 */
const BATAS_BERAT = { biayaTurun: 0.5, permintaanNaik: 1, perbesar: 3, tambahanBiaya: 4 };

type Sasaran = "layak" | "bersyarat";
const URUT: Record<Rekomendasi, number> = { data_kurang: -1, belum_layak: 0, layak_bersyarat: 1, layak: 2 };

interface Evaluasi { peluang: number; rek: Rekomendasi; p50: number; pvM: number[]; pvB: number[] }

/** Satu evaluasi keputusan: n simulasi berbenih tetap (undian sampel ke-i sama pada setiap evaluasi), aturan keputusan v2 yang sama dengan kartu. */
function evaluasi(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, n: number): Evaluasi {
  const rasio: number[] = [], pvM: number[] = [], pvB: number[] = [];
  for (let s = 0; s < n; s++) {
    const ev = nilaiEkonomi(t, proyek, m, ambilSampel(BENIH_BAWAAN, s, m.skenario));
    rasio.push(ev.utama.rasio); pvM.push(ev.utama.pvManfaat); pvB.push(ev.utama.pvBiaya);
  }
  const peluang = bagianRasioMencapai(rasio), q = p103090(rasio);
  return { peluang, rek: tentukanRekomendasi(q, peluang), p50: q.p50, pvM, pvB };
}

/** Keputusan bila seluruh biaya dikali `pengali` (manfaat tak bergantung pada biaya; biaya berskala linear): sama dengan `cariPengaliImpas`. */
function padaPengali(e: Evaluasi, pengali: number): { peluang: number; rek: Rekomendasi } {
  const r = rasioDenganPengaliBiaya(e.pvM, e.pvB, pengali);
  const peluang = bagianRasioMencapai(r);
  return { peluang, rek: tentukanRekomendasi(p103090(r), peluang) };
}

const capai = (e: { rek: Rekomendasi }, sasaran: Sasaran) => (sasaran === "layak" ? e.rek === "layak" : URUT[e.rek] >= URUT.layak_bersyarat);

// ───────────────────────── format awam ─────────────────────────
const lantai = (x: number, d: number) => Math.floor(x * 10 ** d + 1e-9) / 10 ** d;
/** Rupiah dari miliar: Rp200 miliar, Rp20,6 miliar, Rp7,25 miliar, Rp450 juta. */
const rp = (miliar: number): string => {
  const a = Math.abs(miliar);
  if (a === 0) return "Rp0";
  if (a >= 0.9995) return `Rp${dkGrup(a, a >= 100 ? 0 : a >= 10 ? 1 : 2).replace(/,0+$/, "")} miliar`;
  const juta = Math.round(a * 1000);
  return juta < 1 ? "kurang dari Rp1 juta" : `Rp${dkGrup(juta, 0)} juta`;
};
/** Rupiah dari ribu rupiah: Rp432 ribu, Rp4,8 juta. */
const rpRibu = (ribu: number): string => (ribu >= 1000 ? `Rp${dkGrup(ribu / 1000, 1)} juta` : `Rp${dkGrup(ribu, 0)} ribu`);
/** Desimal yang cukup untuk dua angka bermakna pada nilai biaya (miliar). */
const desimalBiaya = (a: number): number => (a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3);
/** Bilangan besar (permintaan): "1,1 juta", "250.000", "353". */
const banyak = (x: number): string => {
  const a = Math.abs(x);
  if (a >= 1e6) return `${dkGrup(a / 1e6, a >= 1e7 ? 0 : 1)} juta`;
  if (a >= 1e4) return dkGrup(Math.round(a / 100) * 100, 0);
  if (a >= 100) return dkGrup(Math.round(a), 0);
  if (a >= 10) return dk(a, 0);
  return dk(a, 1);
};
const bulatAtas2 = (x: number): number => { if (!(x > 0)) return 0; const e = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.ceil(x / e - 1e-9) * e; };
const persen = (bagian: number) => `${dk(Math.round(100 * bagian), 0)}%`;
const pl = (p: number) => `${persenPeluang(p)}%`;
const angkaUkuran = (x: number) => dkGrup(x, Math.abs(x - Math.round(x)) < 1e-9 ? 0 : x < 10 ? 1 : 0);
/**
 * Besaran aksi templat dalam satuannya, siap tampil dan tidak berdempet: satuan yang diawali bilangan dikalikan ("3" × "1.000 m²" → "3.000 m²", bukan "3 1.000 m²"), keterangan dalam kurung dibuang
 * ("2" × "paket (1 STS + 2,5 RTG + alat pendukung)" → "2 paket"). `nilai` dan `satuan` adalah bentuk ternormalisasi (3000 dan "m²") untuk bidang angka langkah.
 */
export function ukuranAksi(besaran: number, satuanBesaran: string): { nilai: number; satuan: string; teks: string; satuanAngka: string } {
  const s = satuanBesaran.trim(), m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s+(.+)$/.exec(s);
  const pengali = m ? Number(m[1].replace(/\./g, "") + (m[2] ? `.${m[2]}` : "")) : 1;
  const satuan = (m ? m[3] : s).replace(/\s*\([^)]*\)/g, "").trim();
  const nilai = besaran * pengali;
  // `satuanAngka`: satuan untuk besaran MENTAH (bidang nilaiKini/nilaiTarget tetap dalam besaran templat); bila satuan berawalan bilangan diberi tanda kali agar "3" dan "1.000 m²" tak berdempet menjadi "3 1.000 m²"
  return { nilai, satuan, teks: `${angkaUkuran(nilai)} ${satuan}`, satuanAngka: m ? `× ${m[1]}${m[2] ? `,${m[2]}` : ""} ${satuan}` : satuan };
}
const besarAwal = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Kalimat langkah "Perbesar proyek" (dipisah agar dapat diuji sendiri: langkah ini jarang terpilih di katalog bawaan). Tidak mengulang judul dan tanpa titik dua. */
export function kalimatPerbesar(baru: string, lama: string, f: number, tambahBiaya: number, hasil: HasilLangkah, peluangLama: number, peluangBaru: number): string {
  return `Ukuran menjadi ${baru} (${dk(f, 1)} kali dari ${lama}), tambahan biaya sekitar ${rp(tambahBiaya)}. Peluang manfaat melebihi biaya naik dari ${pl(peluangLama)} menjadi ${pl(peluangBaru)}${hasil === "layak" ? ", dan proyek ini dinilai layak." : hasil === "layak_bersyarat" ? ", sehingga proyek ini bisa dipertimbangkan (layak bersyarat)." : ", tetapi itu belum cukup untuk layak."}`;
}
const kecilAwal = (s: string): string => (s && !/^[A-Z]{2}/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

function kataPermintaan(t: TemplatProyek): { nama: string; satuan: string } {
  const s = t.permintaan.satuanLayanan;
  const nama = /ton/.test(s) ? "Muatan" : /kunjungan/.test(s) ? "Jumlah kunjungan" : /penumpang/.test(s) ? "Jumlah penumpang" : /kendaraan/.test(s) ? "Lalu lintas" : /^ha$/.test(s) ? "Minat atas lahan" : /sambungan/.test(s) ? "Permintaan sambungan" : /lapak/.test(s) ? "Kebutuhan lapak" : "Permintaan";
  return { nama, satuan: s };
}

interface Kandidat {
  langkah: LangkahSaran; usaha: number; berat: boolean;
  /** satu klausa pendek untuk kalimat ringkas ("turunkan biaya dari Rp200 miliar menjadi paling banyak Rp20 miliar") */ singkat: string;
  /** susun ulang langkah ini pada n simulasi (pengesahan resolusi kartu); null bila tak lagi menaikkan vonis */
  ulang: (n: number) => Kandidat | null;
}

// ───────────────────────── fungsi utama ─────────────────────────
/**
 * Saran agar sebuah proyek berbasis templat (pelabuhan, rumah sakit, pasar, bandara, dst.) naik vonis. null bila proyek tak ada atau bukan proyek templat (tak ada model keputusan untuk dihitung ulang).
 * Bila proyek sudah layak: `langkah` kosong dan `ringkas` menyatakannya (`adaJalan` true). Maksimum empat langkah, urut dari yang paling berpengaruh atau mudah; langkah berat (lihat BATAS_BERAT) diurutkan terakhir.
 */
export function saranAgarLayak(ctx: Konteks, scn: Scenario, proyekId: string, opsi: OpsiSaran = {}): SaranLayak | null {
  const p = scn.proyek.find(x => x.id === proyekId);
  const u = p ? keProyekUmum(p) : null;
  if (!p || !u) return null;
  const umum = scn.proyek.map(keProyekUmum).filter((x): x is ProyekUmum => x !== null);
  const g = kelompokkanSistem(umum).find(x => x.proyek.some(q => q.id === u.id));
  const t = g ? templatDariUmum(g.proyek[0]) : undefined;
  if (!g || !t) return null;
  const aksi = t.aksi.find(a => a.id === u.aksiId);
  if (!aksi) return null;
  const n = Math.max(20, Math.round(opsi.sampel ?? SAMPEL_SARAN)), nn = Math.max(n, SAMPEL_PENGESAHAN);
  const m0 = masukanProyek(ctx.world, t, g.proyek, { tahunAwal: scn.tahunAwal, horizon: scn.horizon, skenario: "dasar" }, ctx.asumsi);
  const skala = (s: number): MasukanSistem => ({ ...m0, skalaPermintaan: (m0.skalaPermintaan ?? 1) * s });
  const cacheDasar = new Map<number, Evaluasi>();
  const dasarDi = (k: number): Evaluasi => { let e = cacheDasar.get(k); if (!e) { e = evaluasi(t, g.proyek, m0, k); cacheDasar.set(k, e); } return e; };
  const dasar = dasarDi(n);
  if (!dasar.pvB.some(x => x > 0)) return null;
  if (dasar.rek === "layak") {
    return { ringkas: "Proyek ini sudah layak menurut simulasi, jadi tidak ada langkah yang perlu ditambahkan agar layak.", langkah: [], adaJalan: true, alasanTakAdaJalan: null, sampel: n };
  }
  const biayaKini = g.proyek.reduce((a, q) => a + q.biayaMiliar, 0);
  const kataBiaya = g.proyek.length > 1 ? "Biaya seluruh paket proyek di tempat ini" : "Biaya";
  const kata = kataPermintaan(t);
  const statusDasar: Status = statusTerlemah(u.statusBiaya === "asumsi" ? "asumsi" : "diestimasi", t.permintaan.awal.status);
  const sudahBersyarat = dasar.rek === "layak_bersyarat";
  /** hasil relatif terhadap vonis awal: hanya "layak" atau naik ke "layak bersyarat" yang menaikkan vonis; selain itu perbaikan sebagian ("belum cukup") */
  const hasilRel = (dari: Rekomendasi, ke: Rekomendasi): HasilLangkah => (ke === "layak" ? "layak" : ke === "layak_bersyarat" && URUT[dari] < URUT.layak_bersyarat ? "layak_bersyarat" : "belum_cukup");
  const akibat = (hasil: HasilLangkah, peluang: number) => (hasil === "layak" ? `Dengan begitu manfaat melebihi biaya pada ${pl(peluang)} simulasi, dan proyek ini dinilai layak.`
    : hasil === "layak_bersyarat" ? `Dengan begitu manfaat melebihi biaya pada ${pl(peluang)} simulasi, sehingga proyek ini bisa dipertimbangkan (layak bersyarat), tetapi belum layak penuh.`
      : `Dengan begitu manfaat melebihi biaya pada ${pl(peluang)} simulasi, tetapi itu belum cukup untuk layak.`);

  // ─── 1. biaya ───────────────────────────────────────────────────────────────────────────────────
  const bangunBiaya = (target0: number, sasaran: Sasaran, k: number): Kandidat | null => {
    const e = dasarDi(k);
    let target = target0;
    for (let i = 0; i < 16 && target > 0; i++) {
      const cek = padaPengali(e, target / biayaKini);
      if (capai(cek, sasaran) && URUT[cek.rek] > URUT[dasarDi(k).rek]) {
        const turun = 1 - target / biayaKini, hasil = hasilRel(dasarDi(k).rek, cek.rek), berat = turun > BATAS_BERAT.biayaTurun;
        return {
          usaha: turun, berat, ulang: (k2: number) => bangunBiaya(target, sasaran, k2), singkat: `turunkan biaya dari ${rp(biayaKini)} menjadi paling banyak ${rp(target)}`,
          langkah: {
            tuas: "biaya", judul: "Turunkan biaya",
            kalimat: `${g.proyek.length > 1 ? "Untuk seluruh paket proyek di tempat ini, dari" : "Dari"} ${rp(biayaKini)} menjadi paling banyak ${rp(target)} (turun sekitar ${persen(turun)}). ${akibat(hasil, cek.peluang)}`,
            nilaiKini: biayaKini, nilaiTarget: target, satuan: "Rp miliar", hasil, peluang: cek.peluang,
            catatan: `${berat ? "Penurunan sebesar ini sangat berat dicapai tanpa mengubah isi proyeknya. " : ""}Angka lain dianggap tetap sama. Biaya yang lebih murah harus nyata (mis. desain lebih sederhana atau bagian proyek dikurangi), bukan sekadar angka di atas kertas.`,
            status: statusDasar,
          },
        };
      }
      target = lantai(target * 0.97, desimalBiaya(target));
    }
    return null;
  };
  const impas = hitungBiayaImpas(dasar.pvM, dasar.pvB, biayaKini);
  const kandidat: Kandidat[] = [];
  const tambah = (k: Kandidat | null) => { if (k) kandidat.push(k); };
  const batasBiaya = (batas: number | null, sasaran: Sasaran) => { if (batas !== null && batas > 0 && batas < biayaKini) tambah(bangunBiaya(lantai(batas, desimalBiaya(batas)), sasaran, n)); };
  if (impas.biayaMaksMiliar !== null && !impas.sudahLayak) batasBiaya(impas.biayaMaksMiliar, "layak");
  else if (!sudahBersyarat && impas.bersyarat && impas.bersyarat.biayaMaksMiliar !== null && !impas.bersyarat.sudahTerpenuhi) batasBiaya(impas.bersyarat.biayaMaksMiliar, "bersyarat");

  // ─── 2. permintaan ──────────────────────────────────────────────────────────────────────────────
  const permintaanKini = simulasiSistem(t, [], m0, ambilSkenario("dasar"))[0]?.permintaan ?? 0;
  const memoSkala = new Map<string, Evaluasi>();
  const evSkala = (s: number, k: number, proyek: ProyekUmum[] = g.proyek): Evaluasi => {
    if (proyek !== g.proyek) return evaluasi(t, proyek, skala(s), k);
    const kunci = `${s}|${k}`;
    let e = memoSkala.get(kunci);
    if (!e) { e = evaluasi(t, proyek, skala(s), k); memoSkala.set(kunci, e); }
    return e;
  };
  /** pindai kelipatan kecil ke besar (hasil tidak selalu naik terus: bila kapasitas jenuh, manfaat bisa hilang), lalu bagi dua antara kelipatan terakhir yang gagal dan yang pertama berhasil */
  const cariSkala = (sasaran: Sasaran): number | null => {
    let gagal = 1;
    for (const s of GRID_SKALA) {
      const e = evSkala(s, n);
      if (capai(e, sasaran) && URUT[e.rek] > URUT[dasar.rek]) {
        let lo = gagal, hi = s;
        for (let i = 0; i < 7; i++) { const mid = Math.sqrt(lo * hi); if (capai(evSkala(mid, n), sasaran)) hi = mid; else lo = mid; }
        return hi;
      }
      gagal = s;
    }
    return null;
  };
  const bangunPermintaan = (target0: number, sasaran: Sasaran, k: number): Kandidat | null => {
    let target = target0;
    for (let i = 0; i < 16 && target <= permintaanKini * SKALA_PERMINTAAN_MAKS * 1.05; i++) {
      const e = evSkala(target / permintaanKini, k);
      if (capai(e, sasaran) && URUT[e.rek] > URUT[dasarDi(k).rek]) {
        const naik = target / permintaanKini - 1, hasil = hasilRel(dasarDi(k).rek, e.rek), berat = naik > BATAS_BERAT.permintaanNaik;
        const diAtasTertinggi = !t.permintaan.layananPerOrang && target > t.permintaan.awal.rentang.tinggi * (m0.skalaPermintaan ?? 1) * 1.0001;
        return {
          usaha: naik, berat, ulang: (k2: number) => bangunPermintaan(target, sasaran, k2), singkat: `naikkan ${kata.nama.toLowerCase()} menjadi sedikitnya ${banyak(target)} ${kata.satuan} per tahun (kini sekitar ${banyak(permintaanKini)})`,
          langkah: {
            tuas: "permintaan", judul: `Naikkan ${kata.nama.toLowerCase()}`,
            kalimat: `Perlu sedikitnya ${banyak(target)} ${kata.satuan} per tahun (kini sekitar ${banyak(permintaanKini)}), naik sekitar ${persen(naik)}. ${akibat(hasil, e.peluang)}`,
            nilaiKini: permintaanKini, nilaiTarget: target, satuan: `${kata.satuan}/tahun`, hasil, peluang: e.peluang,
            catatan: `${diAtasTertinggi ? `Angka ini di atas perkiraan tertinggi kami untuk tempat ini (${banyak(t.permintaan.awal.rentang.tinggi)} ${kata.satuan} per tahun), jadi perlu bukti nyata (mis. kontrak atau komitmen pengguna). ` : "Perlu bukti nyata (mis. kontrak atau komitmen pengguna) bahwa sebanyak itu akan datang. "}Hanya jumlah penggunanya yang dinaikkan; biaya dan angka lain dianggap tetap.`,
            status: t.permintaan.awal.status,
          },
        };
      }
      target = bulatAtas2(target * 1.03);
    }
    return null;
  };
  if (permintaanKini > 0) {
    const sasaranMinta: Sasaran = "layak";
    let s = cariSkala(sasaranMinta);
    let sasaran: Sasaran = sasaranMinta;
    if (s === null && !sudahBersyarat) { s = cariSkala("bersyarat"); sasaran = "bersyarat"; }
    if (s !== null) tambah(bangunPermintaan(bulatAtas2(permintaanKini * s), sasaran, n));
  }

  // ─── 3. perbesar proyek sendiri (kapasitas) ───────────────────────────────────────────────────
  const bangunPerbesar = (f: number, k: number): Kandidat | null => {
    const besar = g.proyek.map(q => (q.id === u.id ? { ...q, besaran: q.besaran * f, biayaMiliar: q.biayaMiliar * f } : q));
    const e = evaluasi(t, besar, m0, k), d = dasarDi(k);
    if (!(URUT[e.rek] > URUT[d.rek])) return null;
    const hasil = hasilRel(d.rek, e.rek), tambahBiaya = u.biayaMiliar * (f - 1), berat = f >= BATAS_BERAT.perbesar;
    return {
      usaha: f - 1, berat, ulang: (k2: number) => bangunPerbesar(f, k2), singkat: `perbesar proyek menjadi ${ukuranAksi(u.besaran * f, aksi.satuanBesaran).teks} (tambahan biaya sekitar ${rp(tambahBiaya)})`,
      langkah: {
        tuas: "kapasitas", judul: "Perbesar proyek",
        kalimat: kalimatPerbesar(ukuranAksi(u.besaran * f, aksi.satuanBesaran).teks, ukuranAksi(u.besaran, aksi.satuanBesaran).teks, f, tambahBiaya, hasil, d.peluang, e.peluang),
        nilaiKini: u.besaran, nilaiTarget: u.besaran * f, satuan: ukuranAksi(u.besaran, aksi.satuanBesaran).satuanAngka, hasil, peluang: e.peluang,
        catatan: `Biaya ikut naik sebanding dengan ukuran (total ${rp(biayaKini + tambahBiaya)}); manfaatnya tetap dibatasi tahap lain yang paling sempit.`,
        status: statusDasar,
      },
    };
  };
  if (u.besaran > 0) {
    const batasKali = aksi.besaranMaks / u.besaran;
    for (const f of KELIPATAN_PERBESAR) {
      if (f > batasKali + 1e-9) break;
      const k = bangunPerbesar(f, n);
      if (k) { tambah(k); if (k.langkah.hasil === "layak") break; }
    }
  }

  // ─── 4. aksi pendamping (pasang bersama) ───────────────────────────────────────────────────────
  const lainnya = t.aksi.filter(a => a.id !== u.aksiId && !g.proyek.some(q => q.aksiId === a.id));
  const buatPendamping = (a: (typeof t.aksi)[number]): ProyekUmum => {
    const b = biayaBawaan(t, a.id, a.besaranBawaan);
    return { id: `saran-${a.id}`, nama: a.label, templatId: t.id, aksiId: a.id, besaran: a.besaranBawaan, biayaMiliar: b.miliar, statusBiaya: b.status, tahunMulai: u.tahunMulai, durasiTahun: a.durasiBawaanTahun, lon: u.lon, lat: u.lat };
  };
  const bangunPendamping = (terpasang: ProyekUmum[], k: number): Kandidat | null => {
    const e = evaluasi(t, [...g.proyek, ...terpasang], m0, k), d = dasarDi(k);
    if (!(URUT[e.rek] > URUT[d.rek] || e.peluang > d.peluang + 0.05)) return null;
    const tambahBiaya = terpasang.reduce((a, q) => a + q.biayaMiliar, 0), hasil = hasilRel(d.rek, e.rek);
    const daftar = terpasang.map(q => `${kecilAwal(q.nama)} (${ukuranAksi(q.besaran, t.aksi.find(a => a.id === q.aksiId)!.satuanBesaran).teks})`);
    const sebut = daftar.length === 1 ? daftar[0] : `${daftar.slice(0, -1).join(", ")} serta ${daftar[daftar.length - 1]}`;
    return {
      usaha: tambahBiaya / biayaKini, berat: tambahBiaya / biayaKini > BATAS_BERAT.tambahanBiaya, ulang: (k2: number) => bangunPendamping(terpasang, k2), singkat: `${sebut} bersama proyek ini, tambahan biaya sekitar ${rp(tambahBiaya)}`,
      langkah: {
        tuas: "aksi_pendamping", judul: "Kerjakan bersama pekerjaan lain",
        kalimat: `${besarAwal(sebut)}; tambahan biaya sekitar ${rp(tambahBiaya)}. Peluang manfaat melebihi biaya naik dari ${pl(d.peluang)} menjadi ${pl(e.peluang)}${hasil === "layak" ? ", dan proyek ini dinilai layak." : hasil === "layak_bersyarat" ? ", sehingga proyek ini bisa dipertimbangkan (layak bersyarat)." : ", tetapi itu belum cukup untuk layak."}`,
        nilaiKini: biayaKini, nilaiTarget: biayaKini + tambahBiaya, satuan: "Rp miliar", hasil, peluang: e.peluang,
        catatan: `Pekerjaan pendamping memakai ukuran bawaannya dan mulai pada tahun yang sama (${u.tahunMulai}); biaya seluruh paket menjadi ${rp(biayaKini + tambahBiaya)}.`,
        status: statusTerlemah(statusDasar, ...terpasang.map(q => q.statusBiaya as Status)),
      },
    };
  };
  if (lainnya.length) {
    let terpasang: ProyekUmum[] = [], terbaik = dasar, sisa = [...lainnya];
    for (let putaran = 0; putaran < Math.min(MAKS_PENDAMPING, lainnya.length) && sisa.length; putaran++) {
      let pilih: { a: (typeof sisa)[number]; e: Evaluasi } | null = null;
      for (const a of sisa) {
        const e = evaluasi(t, [...g.proyek, ...terpasang, buatPendamping(a)], m0, n);
        if (!pilih || URUT[e.rek] > URUT[pilih.e.rek] || (e.rek === pilih.e.rek && e.peluang > pilih.e.peluang)) pilih = { a, e };
      }
      if (!pilih || !(URUT[pilih.e.rek] > URUT[terbaik.rek] || (pilih.e.rek === terbaik.rek && pilih.e.peluang > terbaik.peluang + 0.01))) break;
      terpasang = [...terpasang, buatPendamping(pilih.a)]; terbaik = pilih.e; const dipilih = pilih.a.id; sisa = sisa.filter(x => x.id !== dipilih);
      if (terbaik.rek === "layak") break;
    }
    if (terpasang.length) tambah(bangunPendamping(terpasang, n));
  }

  // ─── 5. kombinasi biaya turun + permintaan naik (hanya bila tak ada langkah tunggal yang WAJAR dan membuat layak; langkah tunggal yang berat tidak menghalangi pencarian campuran yang lebih ringan) ─────────────
  const bangunKombinasi = (targetBiaya0: number, targetP0: number, k: number): Kandidat | null => {
    let tb = targetBiaya0, tp = targetP0;
    for (let i = 0; i < 12 && tb >= biayaKini * SISA_BIAYA_MIN * 0.9; i++) {
      const e = evSkala(tp / permintaanKini, k), cek = padaPengali(e, tb / biayaKini);
      if (cek.rek === "layak") {
        const turun = 1 - tb / biayaKini, naik = tp / permintaanKini - 1, berat = turun > BATAS_BERAT.biayaTurun || naik > BATAS_BERAT.permintaanNaik;
        return {
          usaha: turun + naik, berat, ulang: (k2: number) => bangunKombinasi(tb, tp, k2), singkat: `turunkan biaya menjadi paling banyak ${rp(tb)} DAN naikkan ${kata.nama.toLowerCase()} menjadi sedikitnya ${banyak(tp)} ${kata.satuan} per tahun`,
          langkah: {
            tuas: "kombinasi", judul: "Gabungkan dua langkah",
            kalimat: `${kataBiaya} turun dari ${rp(biayaKini)} menjadi paling banyak ${rp(tb)} (turun sekitar ${persen(turun)}) DAN ${kata.nama.toLowerCase()} naik menjadi sedikitnya ${banyak(tp)} ${kata.satuan} per tahun (naik sekitar ${persen(naik)}). Dengan keduanya manfaat melebihi biaya pada ${pl(cek.peluang)} simulasi dan proyek ini dinilai layak, dengan perubahan yang lebih ringan daripada satu langkah saja.`,
            nilaiKini: biayaKini, nilaiTarget: tb, satuan: "Rp miliar", hasil: "layak", peluang: cek.peluang,
            catatan: `Dua syarat harus terpenuhi bersamaan: ${kata.nama.toLowerCase()} sedikitnya ${banyak(tp)} ${kata.satuan} per tahun (kini sekitar ${banyak(permintaanKini)}) dan biaya paling banyak ${rp(tb)}.`,
            status: statusTerlemah(statusDasar, t.permintaan.awal.status),
            komponen: [
              { tuas: "biaya", nilaiKini: biayaKini, nilaiTarget: tb, satuan: "Rp miliar" },
              { tuas: "permintaan", nilaiKini: permintaanKini, nilaiTarget: tp, satuan: `${kata.satuan}/tahun` },
            ],
          },
        };
      }
      tb = lantai(tb * 0.97, desimalBiaya(tb)); tp = bulatAtas2(tp * 1.03);
    }
    return null;
  };
  if (!kandidat.some(k => k.langkah.hasil === "layak" && !k.berat) && permintaanKini > 0) {
    let terbaik: { s: number; skor: number; mStar: number } | null = null;
    for (const s of GRID_SKALA) {
      const e = evSkala(s, n), mStar = cariPengaliImpas(e.pvM, e.pvB, "layak");
      if (mStar === null || mStar < SISA_BIAYA_MIN) continue;
      const skor = (s - 1) + Math.max(0, 1 - mStar);
      if (!terbaik || skor < terbaik.skor) terbaik = { s, skor, mStar };
    }
    if (terbaik) {
      const tp = bulatAtas2(permintaanKini * terbaik.s), e = evSkala(tp / permintaanKini, n), mB = cariPengaliImpas(e.pvM, e.pvB, "layak");
      if (mB !== null && mB >= SISA_BIAYA_MIN) tambah(bangunKombinasi(Math.min(biayaKini, lantai(mB * biayaKini, desimalBiaya(mB * biayaKini))), tp, n));
    }
  }

  // ─── pengesahan pada resolusi kartu, urut, ringkas ─────────────────────────────────────────────
  const sah = (nn > n ? kandidat.map(k => k.ulang(nn)) : kandidat).filter((k): k is Kandidat => k !== null);
  const peringkat = (k: Kandidat) => (k.langkah.hasil === "layak" ? 0 : k.langkah.hasil === "layak_bersyarat" ? 1 : 2);
  sah.sort((a, b) => Number(a.berat) - Number(b.berat) || peringkat(a) - peringkat(b) || a.usaha - b.usaha);
  const dipakai: Kandidat[] = [];
  for (const k of sah) if (!dipakai.some(x => x.langkah.tuas === k.langkah.tuas)) dipakai.push(k);
  const pilihan = dipakai.slice(0, 4);
  const langkah = pilihan.map(k => k.langkah);
  const wajar = pilihan.find(k => !k.berat && (k.langkah.hasil === "layak" || k.langkah.hasil === "layak_bersyarat"));
  const berat = pilihan.find(k => k.berat && (k.langkah.hasil === "layak" || k.langkah.hasil === "layak_bersyarat"));
  const akhiri = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
  if (wajar) {
    const l = wajar.langkah;
    return { ringkas: l.hasil === "layak" ? `Cara tercepat agar layak: ${akhiri(wajar.singkat)}` : `Belum ada satu langkah pun yang membuatnya layak penuh; yang paling mungkin menaikkannya menjadi layak bersyarat: ${akhiri(wajar.singkat)}`, langkah, adaJalan: true, alasanTakAdaJalan: null, sampel: nn };
  }
  const sebagian = pilihan.find(k => k.langkah.hasil === "belum_cukup" && k.langkah.peluang !== null && k.langkah.peluang > dasar.peluang + 0.05);
  const dicoba = `menurunkan biaya, menaikkan ${kata.nama.toLowerCase()} sampai ${SKALA_PERMINTAAN_MAKS} kali lipat, memperbesar proyek, dan menambah pekerjaan lain dari jenis yang sama`;
  const penutup = berat
    ? `Kami sudah mencoba ${dicoba}; cara yang paling mungkin dalam hitungan kami sangat berat dan belum tentu masuk akal, yaitu ${berat.singkat}.`
    : `Kami sudah mencoba ${dicoba}, tetapi tidak ada cara yang masuk akal untuk menaikkan vonisnya.`;
  const sebab = sebabTakAda(t, g.proyek, m0, kata, permintaanKini, impas, dasar.peluang, penutup);
  const alasan = sebab.panjang;
  const ringkas = `${sudahBersyarat && !berat ? "Belum ada satu langkah pun yang membuatnya layak penuh" : "Belum ada satu langkah yang realistis agar layak"}; ${kecilAwal(sebab.pendek)}${sebagian ? ` Yang paling menaikkan peluangnya: ${akhiri(sebagian.singkat)}` : ""}`;
  return { ringkas, langkah, adaJalan: false, alasanTakAdaJalan: alasan, sampel: nn };
}

/** Alasan awam bahwa tak ada jalan, dari sebab manfaat pada keadaan dasar dan hasil pencarian tiap tuas. `pendek` satu kalimat, `panjang` memuat angka pendukung. */
function sebabTakAda(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, kata: { nama: string; satuan: string }, permintaanKini: number, impas: ReturnType<typeof hitungBiayaImpas>, peluangKini: number, penutup: string): { pendek: string; panjang: string } {
  const ev = nilaiEkonomi(t, proyek, m, ambilSkenario("dasar"));
  const sebab = sebabManfaatNol(t, ev.dengan, ev.tanpa, ambilSkenario("dasar"));
  const i = Math.max(0, ev.dengan.findIndex(k => k.tahun === sebab.tahun));
  const kapTanpa = ev.tanpa[i]?.kapasitasSistem ?? 0, perm = ev.tanpa[i]?.permintaan ?? permintaanKini;
  // Paling banyak TIGA kalimat tanpa tanda titik dua: (1) sebab utama dengan angka, (2) satu keterangan pendukung (bila ada; digantikan kalimat "bahkan bila biayanya nol" yang lebih menentukan), (3) penutup yang juga memuat satu-satunya cara yang berat (bila ada).
  let pendek: string, utama: string, dukung: string | null = null;
  if (sebab.kode === "biaya_di_atas_alternatif") {
    pendek = `biaya bagi pengguna lewat sini masih di atas biaya jalur alternatif, jadi pengguna tidak menghemat apa pun walau kapasitasnya bertambah.`;
    utama = `Biaya bagi pengguna lewat proyek ini sekitar ${rpRibu(sebab.biayaDengan)} per ${kata.satuan}, masih di atas biaya jalur alternatif (${rpRibu(sebab.alternatif)}), sehingga pengguna tetap memilih jalur lain dan penghematannya nol atau sangat kecil.`;
    if (perm > kapTanpa * 1.2) dukung = `${kata.nama} bukan penyebabnya, sebab ${kata.nama.toLowerCase()} sekitar ${banyak(perm)} ${kata.satuan} per tahun sudah jauh di atas kapasitas yang ada (${banyak(kapTanpa)}).`;
  } else if (sebab.kode === "kapasitas_tak_terpakai") {
    pendek = `${kata.nama.toLowerCase()} yang datang lebih sedikit daripada kemampuan layanan yang sudah ada, jadi tambahan kapasitas tidak terpakai.`;
    utama = `${kata.nama} yang datang sekitar ${banyak(perm)} ${kata.satuan} per tahun, tidak melebihi kemampuan layanan yang sudah ada (${banyak(kapTanpa)}), jadi tambahan kapasitas tidak terpakai dan tidak ada yang dihemat.`;
    dukung = `Yang kurang adalah jumlah pengguna, bukan fasilitasnya.`;
  } else if (sebab.kode === "kapasitas_tak_berubah") {
    pendek = `pekerjaan ini belum menaikkan kemampuan layanan karena bagian lain yang paling sempit masih menahannya.`;
    utama = `Pekerjaan ini belum menaikkan kemampuan layanan, sebab bagian yang paling sempit masih menahan sistem di ${banyak(kapTanpa)} ${kata.satuan} per tahun.`;
    dukung = `Menambah bagian lain tidak menambah layanan sampai bagian itu diperlebar.`;
  } else {
    pendek = `manfaatnya baru melebihi biaya pada ${pl(peluangKini)} simulasi, padahal perlu sedikitnya ${pl(AMBANG_PELUANG_LAYAK)} agar layak.`;
    utama = `Penghematan bagi pengguna memang ada, tetapi manfaatnya baru melebihi biaya pada ${pl(peluangKini)} simulasi, padahal perlu sedikitnya ${pl(AMBANG_PELUANG_LAYAK)} agar layak.`;
  }
  const nol = impas.biayaMaksMiliar === null && (impas.bersyarat?.biayaMaksMiliar ?? null) === null
    ? `Bahkan bila biayanya nol, manfaatnya baru muncul pada ${persenPeluang(impas.pangsaManfaatPositif)}% simulasi, jadi menurunkan biaya saja tidak cukup.` : null;
  return { pendek, panjang: [utama, nol ?? dukung, penutup].filter((x): x is string => !!x).join(" ") };
}
