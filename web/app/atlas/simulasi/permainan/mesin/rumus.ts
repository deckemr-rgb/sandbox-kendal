// F1–F4: jarak, waktu tempuh, kernel, pertumbuhan, kapasitas efektif. Fungsi murni.
import type { Assumptions, KernelType, Mode } from "./jenis.ts";

const RADIAN = Math.PI / 180;
const BUMI_KM = 6371.0088;
const TEPI = Math.exp(-0.5);

/** F1: jarak lingkaran besar dalam km. */
export function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const dLat = (lat2 - lat1) * RADIAN, dLon = (lon2 - lon1) * RADIAN;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RADIAN) * Math.cos(lat2 * RADIAN) * Math.sin(dLon / 2) ** 2;
  return 2 * BUMI_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** F1: t = a_m + 60·κ·d / v_m (menit). */
export function waktuTempuhMenit(dKm: number, mode: Mode, a: Pick<Assumptions, "kelokan" | "kecepatanKmJam" | "waktuAksesMenit">, kelokan = a.kelokan): number {
  return a.waktuAksesMenit[mode] + (60 * kelokan * dKm) / a.kecepatanKmJam[mode];
}

/** F2: bobot kernel w(t; t0) di [0,1]; nol bila t > t0 atau t < 0. Identik dengan kernel_weight di engine Python. */
export function bobotKernel(tipe: KernelType, t: number, t0: number): number {
  if (!(t0 > 0) || !(t >= 0) || t > t0) return 0;
  switch (tipe) {
    case "step": return 1;
    case "linear": return 1 - t / t0;
    case "gaussian": {
      const r = t / t0;
      return (Math.exp(-0.5 * r * r) - TEPI) / (1 - TEPI);
    }
  }
}

/** F3: penduduk zona pada tahun y dengan pertumbuhan tahunan g. */
export function pendudukTahun(p0: number, g: number, tahun: number, tahunDasar: number): number {
  return p0 * Math.pow(1 + g, tahun - tahunDasar);
}

/** F4 (bagian ramp-up): r(k) = min(1, (k+1)/R) untuk tahun operasi ke-k (k = 0 tahun pertama). */
export function ramp(k: number, rampTahun: number): number {
  if (k < 0) return 0;
  return rampTahun <= 0 ? 1 : Math.min(1, (k + 1) / rampTahun);
}

/** Irisan jam buka fasilitas dengan jam kebutuhan keluarga (jam desimal). Tak diketahui ⇒ tidak membatasi (null). */
export function irisanJam(buka: [number, number] | undefined, butuh: [number, number]): number | null {
  if (!buka) return null;
  return Math.max(0, Math.min(buka[1], butuh[1]) - Math.max(buka[0], butuh[0]));
}

/** Durasi jam buka (jam) bila data jam tidak ada; dipakai mesin dan fitur ML agar konsisten. */
export const DURASI_JAM_BAWAAN = 8;
export const JAM_KEBUTUHAN: [number, number] = [7, 17];
export const IRISAN_JAM_MINIMAL = 6;
export const AMBANG_PENUH = 1.2;

/** Angka desimal gaya Indonesia (koma) untuk teks yang tampil di UI dan kartu model. */
export const dk = (x: number, d: number) => (Number.isFinite(x) ? x.toFixed(d).replace(".", ",") : String(x));

/** Seperti `dk`, tetapi menambah angka desimal untuk nilai yang sangat kecil (mis. 0,00006) agar tidak tampil sebagai 0,000: minimal dua angka bermakna. */
export const dkAdaptif = (x: number, dMin = 2) => {
  if (!Number.isFinite(x)) return String(x);
  if (x === 0) return dk(0, dMin);
  const d = Math.max(dMin, Math.min(8, Math.ceil(-Math.log10(Math.abs(x))) + 1));
  return dk(x, d);
};

// ---- satu aturan presisi untuk teks bukti dan alasan (mesin dan UI memakai aturan yang sama) -----------------------------------------
// orang: bilangan bulat dengan pemisah ribuan id-ID; persen: bulat; menit dan jam: satu desimal; rasio/bobot/akses: dua desimal (dua angka bermakna bila < 0,1).
/** Bilangan bulat dengan titik pemisah ribuan (id-ID); ditulis manual karena Intl.NumberFormat terlalu lambat pada diagnosis ribuan zona per tahun. */
export const dkOrang = (x: number) => {
  if (!Number.isFinite(x)) return String(x);
  const r = Math.round(Math.abs(x)), t = String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return x < 0 && r > 0 ? `−${t}` : t;
};

/** Seperti `dk` (koma desimal, `d` angka di belakang koma), tetapi bagian bulat diberi pemisah ribuan titik: 7000 → "7.000,00"; di bawah 1.000 identik dengan `dk`. */
export const dkGrup = (x: number, d: number) => {
  if (!Number.isFinite(x)) return String(x);
  const [bulat, pecah] = dk(x, d).split(",");
  return bulat.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (pecah === undefined ? "" : `,${pecah}`);
};
export const dkPersen = (bagian: number) => `${dk(100 * bagian, 0)}%`;
export const dkMenit = (t: number) => `${dk(t, 1)} menit`;
export const dkJam = (j: number) => dk(j, 1);
export const dkRasio = (x: number) => dkAdaptif(x, 2);
/** Rupiah dari nilai dalam miliar: mulai Rp1 miliar "Rp7,00 miliar" (dua desimal); di bawahnya "Rp700 juta"; nol "Rp0". Sama dengan aturan `rp` pada antarmuka. */
export const dkRupiah = (miliar: number) => {
  if (!Number.isFinite(miliar)) return "—";
  const tanda = miliar < 0 ? "−" : "", a = Math.abs(miliar);
  if (a === 0) return "Rp0";
  if (a >= 0.9995) return `${tanda}Rp${dk(a, 2)} miliar`;
  const juta = Math.round(a * 1000);
  return juta < 1 ? `${tanda}kurang dari Rp1 juta` : `${tanda}Rp${dkOrang(juta)} juta`;
};
