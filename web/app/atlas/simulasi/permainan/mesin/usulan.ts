// F20: 'otak' pengusul proyek. Menyusun kandidat lintas templat dari keadaan sistem, mengukur dengan/tanpa (Monte Carlo ringan), meranking. Murni dan deterministik.
// Prinsip bottleneck-first: besaran dipilih tepat menutup TITIK SEMPIT sampai titik sempit berikutnya atau permintaan, bukan lebih.
// JUJUR: ini heuristik penyusun-kandidat di atas simulasi bersyarat asumsi; peringkat bukan jaminan kelayakan (lihat `peluangRasioMinSatu`, `rekomendasi`, dan `keyakinanData`).
import type { AksiTemplat, InfoSetempat, KondisiSistem, MasukanSistem, OpsiUsulan, ProyekUmum, SkenarioPermintaan, TemplatProyek, UsulanProyek } from "./dampak-tipe.ts";
import { AWALAN_KAPASITAS_AWAL } from "./konversi.ts";
import type { World, Zone } from "./jenis.ts";
import { hasilSistem, masukanDariDunia } from "./hasil-sistem.ts";
import { AMBANG_PELUANG_LAYAK, SAMPEL_MIN_KEPUTUSAN, peluangDiTepi, persenPeluang, teksPeluang, teksSelangPeluang } from "./ketidakpastian.ts";
import { RADIUS_TAPAK_KM } from "./layanan-akses.ts";
import { cariTemplat, daftarTemplat } from "./templat-proyek.ts";
import { ambilSkenario, batasAnggaran, belanjaTahunan, cariAksi, simulasiSistem, tambahKapasitas } from "./proyek-umum.ts";
import { dk, dkGrup, dkOrang, haversineKm } from "./rumus.ts";

export interface KondisiUsulan {
  world: Pick<World, "zones">;
  tahunAwal: number; horizon: number;
  skenario?: SkenarioPermintaan;
  /** gap akses (pp, 0–100) per kunci keluarga (mis. "kesehatan") per zoneId; dari diagnosis simulasi.ts bila tersedia (Fase 2). Kosong = semua desa dianggap setara kebutuhan */
  gapPp?: Partial<Record<string, Record<string, number | null | undefined>>>;
  /** proyek umum yang sudah terpasang: belanja konstruksinya mengurangi anggaran tahunan */
  terpasang?: ProyekUmum[];
  /** templat tambahan (kustom) di luar katalog */
  templatTambahan?: TemplatProyek[];
  /**
   * Keadaan setempat dari mesin akses (usulan-setempat.ts): kapasitas awal dari fasilitas dunia, penyebab dominan, dan kebutuhan kapasitas terukur. Tanpa ini pengusul memakai nilai tipikal templat
   * (berlabel asumsi). Dengan ini, usulan layanan terikat keluarga akses diukur menutup kesenjangan nyata desa, tetap bottleneck-first.
   */
  setempat?: (t: TemplatProyek, zona: Zone) => InfoSetempat | null;
}

export const JARAK_MIN_USULAN_KM = 3;
const KANDIDAT_PER_TEMPLAT = 4;
/** jumlah simulasi penyaringan kandidat (murah, hanya memilih finalis); finalis dinilai ulang pada `opsi.sampelAkhir` (bawaan 400) */
const SAMPEL_USULAN = 120;
export const BENIH_USULAN = 7_20261212;

const bulatkanAtas = (x: number, a: AksiTemplat): number => {
  if (!(x > 0)) return a.besaranMin;
  const langkah = a.besaranMaks > 100 ? 10 : a.besaranMaks > 20 ? 1 : a.besaranMaks > 5 ? 0.5 : 0.25;
  return Math.min(a.besaranMaks, Math.max(a.besaranMin, Math.ceil(x / langkah - 1e-9) * langkah));
};

/** Besaran (satuan aksi) yang menaikkan kapasitas tahap dari `dari` ke `ke` dengan efek koefisien dasar; kebalikan dari tambahKapasitas. */
export function besaranUntukKapasitas(a: AksiTemplat, tahapId: string, dari: number, ke: number): number | null {
  const e = a.efek.find(x => x.jenis === "kapasitas" && x.tahap === tahapId);
  if (!e || !(e.koefisien.dasar > 0)) return null;
  const perlu = ke - dari;
  if (!(perlu > 0)) return 0;
  if (e.pangkat) {
    const { eksponen, acuan } = e.pangkat;
    return Math.pow(Math.pow(acuan, eksponen) + perlu / e.koefisien.dasar, 1 / eksponen) - acuan;
  }
  return perlu / e.koefisien.dasar;
}

/**
 * UKURAN BERGUNA sebuah aksi pada keadaan awal templat (skenario dasar, tahun mulai + 5, tanpa data setempat): besaran yang menaikkan tahap sasaran sampai TAHAP BERIKUTNYA atau permintaan, mana
 * yang lebih kecil. Kapasitas tambahan di atas itu menganggur sampai tahap lain ikut dinaikkan (kapasitas sistem = min tahap), jadi biaya untuk bagian itu tidak menghasilkan manfaat pengguna.
 * Aturan yang sama dengan pengusul (`sasaranKe` pada `usulkanProyek`). null bila aksi tidak menaikkan titik sempit awal (tak ada ukuran berguna) atau tak ada ruang di atas kapasitas sekarang.
 * Dasar ukuran BAWAAN aksi pertama templat bawaan yang angkanya tak bersumber (diuji): ukuran bawaan tidak boleh jauh melampaui ukuran berguna. Bukan disetel pada hasil rasio manfaat-biaya.
 */
export function ukuranBerguna(t: TemplatProyek, a: AksiTemplat, m: MasukanSistem = { tahunAwal: 2026, horizon: 14, skenario: "dasar" }, tahunMulai = 2027): number | null {
  const tanpa = simulasiSistem(t, [], m, ambilSkenario(m.skenario));
  const s = tanpa[Math.min(m.horizon - 1, Math.max(0, tahunMulai - m.tahunAwal + 5))];
  if (!s || s.titikSempit !== a.tahapSasaran) return null;
  const ke = Math.min(s.permintaan, s.kapasitasTahap[s.titikSempitBerikut] ?? Infinity);
  if (!(ke > s.kapasitasTahap[a.tahapSasaran])) return null;
  return besaranUntukKapasitas(a, a.tahapSasaran, s.kapasitasTahap[a.tahapSasaran], ke);
}

interface Kandidat { t: TemplatProyek; lon: number; lat: number; zona?: Zone; skalaPermintaan: number; kebutuhan: number; lon2?: number; lat2?: number; konteksTeks: string; info?: InfoSetempat }

function pilihTapak(kondisi: KondisiUsulan, t: TemplatProyek): Kandidat[] {
  const zones = kondisi.world.zones;
  if (t.lokasiBawaan) return [{ t, lon: t.lokasiBawaan.lon, lat: t.lokasiBawaan.lat, skalaPermintaan: 1, kebutuhan: 1, konteksTeks: `Lokasi mengikuti ${t.lokasiBawaan.nama}.` }];
  const gapKunci = t.keluargaAkses ? kondisi.gapPp?.[t.keluargaAkses] : undefined;
  const kebutuhan = (z: Zone) => z.penduduk * (gapKunci ? Math.max(0, gapKunci[z.id] ?? 0) / 100 : 1);
  const urut = [...zones].sort((a, b) => kebutuhan(b) - kebutuhan(a) || b.penduduk - a.penduduk || a.id.localeCompare(b.id));
  const rata = zones.reduce((a, z) => a + z.penduduk, 0) / Math.max(1, zones.length);
  const hasil: Kandidat[] = [];
  const jauhCukup = (lon: number, lat: number) => hasil.every(k => haversineKm(k.lon, k.lat, lon, lat) >= JARAK_MIN_USULAN_KM);
  if (t.arketipe === "ruas_jaringan") {
    for (const z of urut) {
      if (hasil.length >= KANDIDAT_PER_TEMPLAT) break;
      if (kebutuhan(z) <= 0 || !jauhCukup(z.lon, z.lat)) continue;
      let mitra: Zone | undefined, jarak = Infinity;
      for (const y of zones) { if (y.id === z.id || y.penduduk <= z.penduduk) continue; const d = haversineKm(z.lon, z.lat, y.lon, y.lat); if (d < jarak && d >= 1.5 && d <= 25) { jarak = d; mitra = y; } }
      if (!mitra) continue;
      hasil.push({ t, lon: z.lon, lat: z.lat, lon2: mitra.lon, lat2: mitra.lat, zona: z, skalaPermintaan: Math.min(4, Math.max(0.25, (z.penduduk + mitra.penduduk) / (2 * rata))), kebutuhan: kebutuhan(z),
        konteksTeks: `Koridor ${z.nama}–${mitra.nama} (${dk(jarak, 1)} km); lalu lintas diskalakan menurut penduduk kedua ujung (asumsi).` });
    }
    return hasil;
  }
  // permintaan tak bergantung tapak (tanpa penduduk area) ⇒ satu kandidat saja; kembar tak berguna
  const batas = t.permintaan.layananPerOrang && t.permintaan.areaLayanan ? KANDIDAT_PER_TEMPLAT : 1;
  for (const z of urut) {
    if (hasil.length >= batas) break;
    if (kebutuhan(z) <= 0 || !jauhCukup(z.lon, z.lat)) continue;
    const g = gapKunci ? gapKunci[z.id] : undefined;
    const info = kondisi.setempat ? kondisi.setempat(t, z) : null;
    if (kondisi.setempat && t.keluargaAkses && !info) continue; // tak ada kebutuhan terukur di desa ini menurut mesin akses
    hasil.push({ t, lon: z.lon, lat: z.lat, zona: z, info: info ?? undefined, skalaPermintaan: 1, kebutuhan: kebutuhan(z), konteksTeks: g != null ? `${z.nama} dipilih: kesenjangan akses ${dk(g, 0)} poin persentase, penduduk ${dkOrang(z.penduduk)}.` : `${z.nama} dipilih karena penduduknya terbesar di antara desa yang belum dilayani proyek lain (kesenjangan akses belum tersedia).` });
  }
  return hasil;
}

function anggaranTersedia(kondisi: KondisiUsulan, opsi: OpsiUsulan, tahun: number): number {
  const terpakai = belanjaTahunan(kondisi.terpasang ?? [], kondisi.tahunAwal, kondisi.horizon)[tahun - kondisi.tahunAwal] ?? 0;
  return batasAnggaran(opsi.anggaranTahunan, tahun) - terpakai;
}

/** Besaran terbesar yang masih muat anggaran selama seluruh tahun konstruksi; null bila tak ada. */
function besaranMuat(a: AksiTemplat, durasi: number, mulai: number, kondisi: KondisiUsulan, opsi: OpsiUsulan, inginkan: number): number | null {
  let sisa = Infinity;
  for (let y = mulai; y < mulai + durasi; y++) sisa = Math.min(sisa, anggaranTersedia(kondisi, opsi, y));
  const maks = (sisa * durasi) / a.biayaPerSatuan.rentang.dasar;
  const b = Math.min(inginkan, maks);
  return b >= a.besaranMin - 1e-9 ? Math.min(a.besaranMaks, b) : null;
}

const labelTahap = (t: TemplatProyek, id: string) => t.tahap.find(h => h.id === id)?.label ?? id;

/**
 * Skor peringkat usulan = p50 rasio manfaat-biaya (selama umur ekonomis) × min(1, P ÷ ambang layak) × keselarasan titik sempit (1 bila usulan menyasar titik sempit, 0,5 bila tidak).
 * Rasio tengah yang tinggi tetapi rapuh (P rendah) didiskon menurut peluangnya mencapai "layak"; usulan dengan P ≥ 80% dihitung penuh. Menggantikan (0,6·p50 + 0,4·p10), karena p10 hampir selalu 0
 * (pada sebagian simulasi tahap sasaran bukan titik sempit) sehingga suku itu tidak membedakan usulan.
 */
export const skorUsulan = (r: { p50: number }, peluang: number, menyasar: boolean): number => r.p50 * Math.min(1, peluang / AMBANG_PELUANG_LAYAK) * (menyasar ? 1 : 0.5);

/**
 * Usulan proyek lintas templat. Deterministik: tanpa acak selain Monte Carlo berbenih tetap; urutan hasil menurut skor lalu id.
 * `kondisi.gapPp` (bila ada) menentukan desa mana yang diprioritaskan; tanpa itu, desa berpenduduk terbesar. Anggaran: belanja konstruksi tahunan tiap usulan
 * (biaya ÷ durasi) tidak boleh melampaui batas tahunan dikurangi proyek terpasang; usulan yang tak muat dikecilkan, dan dibuang bila di bawah besaran minimum.
 * Usulan bersifat ALTERNATIF satu sama lain (anggaran tidak dijumlahkan antar-usulan).
 * Penilaian dua tahap: kandidat disaring pada SAMPEL_USULAN simulasi, finalis (sebanyak `opsi.n`) dinilai ulang pada `opsi.sampelAkhir` (bawaan 400) lalu diurutkan ulang,
 * sehingga status yang ditampilkan sama dengan kartu proyek yang dipasang dari usulan itu (kartu dihitung pada jumlah simulasi yang sama).
 */
export function usulkanProyek(ctx: { world: Pick<World, "zones"> }, kondisi: Omit<KondisiUsulan, "world"> & { world?: Pick<World, "zones"> }, opsi: OpsiUsulan): UsulanProyek[] {
  const k: KondisiUsulan = { ...kondisi, world: kondisi.world ?? ctx.world };
  const semua = [...daftarTemplat(), ...(k.templatTambahan ?? [])].filter(t => t.id !== "kustom");
  const dipilih = opsi.templat?.length ? semua.filter(t => opsi.templat!.includes(t.id)) : semua;
  const skenario = k.skenario ?? "dasar";
  const hasil: Array<UsulanProyek & { _id: string; _ulang: (n: number) => Partial<UsulanProyek> }> = [];

  for (const t of dipilih) {
    for (const c of pilihTapak(k, t)) {
      const m0 = masukanDariDunia(k.world, t, c.lon, c.lat, { tahunAwal: k.tahunAwal, horizon: k.horizon, skenario });
      const m: MasukanSistem = { ...m0, skalaPermintaan: c.skalaPermintaan, ...(c.info?.kapasitasAwalSetempat ? { kapasitasAwalSetempat: c.info.kapasitasAwalSetempat } : {}) };
      const ambil = ambilSkenario(skenario);
      const tanpa = simulasiSistem(t, [], m, ambil);
      const iEval = Math.min(k.horizon - 1, Math.max(0, opsi.tahun - k.tahunAwal + 5));
      const s = tanpa[iEval], sat = t.permintaan.satuanLayanan;
      let aksiPilih: AksiTemplat | undefined, besaran = 0, alasanInti = "", sasaran: string | undefined;
      const alasanSetempat: string[] = [];

      if (t.arketipe === "ruas_jaringan") {
        const aksiKec = t.aksi.find(a => a.efek.some(e => e.jenis === "kecepatan"));
        const aksiKap = t.aksi.find(a => a.efek.some(e => e.jenis === "kapasitas"));
        if (s.tekananPermintaan > 1 && aksiKap) {
          aksiPilih = aksiKap; sasaran = aksiKap.tahapSasaran;
          const ke = Math.min(s.permintaan * 1.05, Infinity);
          besaran = bulatkanAtas(besaranUntukKapasitas(aksiKap, aksiKap.tahapSasaran, s.kapasitasSistem, ke) ?? aksiKap.besaranBawaan, aksiKap);
          alasanInti = `Ruas penuh pada ${opsi.tahun + 5}: permintaan ${dkOrang(s.permintaan)} ${sat}/tahun melebihi kapasitas ${dkOrang(s.kapasitasSistem)}.`;
        } else if (aksiKec) {
          aksiPilih = aksiKec;
          const panjang = c.lon2 !== undefined ? haversineKm(c.lon, c.lat, c.lon2, c.lat2 as number) : aksiKec.besaranBawaan;
          besaran = bulatkanAtas(panjang, aksiKec);
          alasanInti = `Ruas belum penuh (${dk(100 * s.utilisasi, 0)}% terpakai) sehingga yang diperbaiki adalah kecepatan: seluruh koridor ${dk(panjang, 1)} km ditingkatkan agar waktu tempuh turun.`;
        }
      } else if (c.info ? c.info.kapasitasKeluargaDibutuhkan !== null : s.tekananPermintaan > 1) {
        const tid = s.titikSempit;
        // kebutuhan terukur mesin akses (satuan sistem) menggantikan permintaan model templat; tetap dibatasi tahap berikutnya (bottleneck-first)
        const butuhSistem = c.info ? (c.info.kapasitasKeluargaDibutuhkan as number) / c.info.faktorKapasitasKeluarga : 0;
        const sasaranKe = c.info ? Math.min(s.kapasitasSistem + butuhSistem, s.kapasitasTahap[s.titikSempitBerikut] ?? Infinity) : Math.min(s.permintaan, s.kapasitasTahap[s.titikSempitBerikut] ?? Infinity);
        const calon = t.aksi.filter(a => a.efek.some(e => e.jenis === "kapasitas" && e.tahap === tid)).sort((a, b) => a.id.localeCompare(b.id))[0];
        if (calon && sasaranKe > s.kapasitasSistem) {
          aksiPilih = calon; sasaran = tid;
          const b = besaranUntukKapasitas(calon, tid, s.kapasitasTahap[tid], sasaranKe);
          besaran = bulatkanAtas(b ?? calon.besaranBawaan, calon);
          const berikut = s.titikSempitBerikut === tid ? "permintaan" : labelTahap(t, s.titikSempitBerikut);
          if (c.info) {
            const i = c.info;
            alasanSetempat.push(`${i.desa}: ${i.gapPp === null ? "kesenjangan tak terhitung" : `${dk(i.gapPp, 1)}% warga`} belum terlayani (${dkOrang(i.belumTerlayani)} dari ${dkOrang(i.permintaan)}); penyebab dominan ${i.penyebabDominan}: ${dkOrang(i.hilangKesediaan)} tak bersedia menempuh jarak, ${dkOrang(i.hilangKapasitas)} tak tertampung kapasitas${i.hilangFasilitas > 0 ? `, ${dkOrang(i.hilangFasilitas)} tanpa fasilitas beroperasi` : ""}.`);
            alasanSetempat.push(i.fasilitasId ? `Satu tapak dengan fasilitas ${i.fasilitasId} (${dk(i.jarakFasilitasKm ?? 0, 1)} km): usulan memperluasnya, kapasitas awal setempat dari fasilitas itu (${dkOrang(i.kapasitasFasilitasKeluarga ?? 0)} satuan, status ${i.statusKapasitasFasilitas ?? "tak diketahui"}), bukan nilai tipikal templat.` : `Tidak ada fasilitas sekeluarga satu tapak (≤ ${dk(RADIUS_TAPAK_KM, 1)} km)${i.fasilitasTerdekatId ? `; terdekat ${i.fasilitasTerdekatId} berjarak ${dk(i.jarakTerdekatKm ?? 0, 1)} km dan tidak dilebur` : " dan tak ada fasilitas sekeluarga dalam 5 km"}: usulan menjadi fasilitas baru di titik ini dan kapasitas awal memakai nilai tipikal templat (asumsi).`);
            alasanSetempat.push(`Mesin akses: kapasitas tak terbatas di sini menambah ${dkOrang(i.deltaPhiMaks)} warga terlayani; menutupnya perlu sekitar ${dkOrang(i.kapasitasKeluargaDibutuhkan ?? 0)} kapasitas (utilisasi bersih ${i.utilisasiProbe === null ? "tak terukur" : `${dk(100 * i.utilisasiProbe, 0)}%`}).`);
          }
          alasanInti = `Pada ${opsi.tahun + 5}, ${labelTahap(t, tid)} adalah titik sempit (${dkOrang(s.kapasitasTahap[tid])} ${sat}/tahun) sedangkan ${c.info ? `kebutuhan terukur mesin akses ${dkOrang(butuhSistem)} (satuan sistem)` : `permintaan ${dkOrang(s.permintaan)}`}; ukuran proyek diambil tepat sampai ${s.titikSempitBerikut === tid ? (c.info ? "menutup kebutuhan itu" : "memenuhi permintaan") : `titik sempit berikutnya (${berikut})`}, tidak lebih.`;
        }
      }
      if (!aksiPilih || besaran <= 0) continue;

      // anggaran: kecilkan sampai muat
      const durasi = aksiPilih.durasiBawaanTahun;
      const muat = besaranMuat(aksiPilih, durasi, opsi.tahun, k, opsi, besaran);
      const alasan: string[] = [c.konteksTeks, ...alasanSetempat, alasanInti];
      if (muat === null) continue;
      if (muat < besaran - 1e-9) { alasan.push(`Dikecilkan dari ${dk(besaran, 2)} menjadi ${dk(muat, 2)} ${aksiPilih.satuanBesaran} agar muat anggaran tahunan.`); besaran = muat; }
      const biaya = besaran * aksiPilih.biayaPerSatuan.rentang.dasar;
      const proyek: ProyekUmum = {
        id: `usul-${t.id}-${aksiPilih.id}-${c.zona?.id ?? "tetap"}`, nama: `${aksiPilih.label}${c.zona ? ` (${c.zona.nama})` : ""}`, templatId: t.id, aksiId: aksiPilih.id, besaran, biayaMiliar: biaya,
        statusBiaya: aksiPilih.biayaPerSatuan.status === "asumsi" ? "asumsi" : "diestimasi", tahunMulai: opsi.tahun, durasiTahun: durasi, lon: c.lon, lat: c.lat,
        parameterKustom: parameterKustomUsulan(c),
      };
      // Penilaian dua tahap: penyaringan semua kandidat pada SAMPEL_USULAN simulasi (murah, hanya untuk memilih finalis), lalu finalis dinilai ulang pada `opsi.sampelAkhir` simulasi
      // (bawaan SAMPEL_MIN_KEPUTUSAN) agar status, peluang, dan biaya impas yang ditampilkan sama dengan kartu proyek setelah dipasang, bukan angka kasar yang bisa berpindah status.
      const nilai = (sampel: number) => {
        const h = hasilSistem(k.world, t, [proyek], m, { sampel, benih: BENIH_USULAN });
        const kep = h.keputusan, r = kep.rasioManfaatBiaya, peluang = kep.peluangRasioMinSatu;
        const akhir = h.dampak.tahun.length - 1;
        const kanal = h.dampakTahunan[akhir].kanal.filter(x => x.nilai > 0 && x.id !== "tertangani").sort((a, b) => b.nilai - a.nilai || a.id.localeCompare(b.id)).slice(0, 3);
        const alasanNilai = [`Perkiraan tengah, manfaat pengguna ${dk(r.p50, 2)} kali biaya selama umur ekonomis aset (80% simulasi ${dk(r.p10, 2)}–${dk(r.p90, 2)}); peluang manfaat ≥ biaya ${persenPeluang(peluang)}% (${peluangDiTepi(peluang, kep.sampel) ? `selang 95%: ${teksSelangPeluang(peluang, kep.sampel)}%` : `galat baku sekitar ±${dk(100 * kep.peluangGalatBaku, 1)} poin persentase`} pada ${kep.sampel} simulasi${kep.pratinjau ? ", penilaian ringan" : ""}); rekomendasi: ${kep.rekomendasi.replace("_", " ")}, keyakinan data ${kep.keyakinanData}${kep.keyakinanData === "rendah" ? " (berdasarkan asumsi, belum terverifikasi data)" : ""}.`];
        if (kep.kondisi) alasanNilai.push(kep.kondisi.kalimat);
        return { kep, r, peluang, alasanNilai, manfaat: { tertanganiTambahan: h.dampak.selisih.tertangani[akhir], satuanLayanan: sat, penghematanMiliar: h.dampak.kumulatif.manfaat_pengguna ?? 0, kanalUtama: kanal.map(x => ({ id: x.id, label: x.label, nilai: x.nilai, satuan: x.satuan })) } };
      };
      const alasanDasar = [...alasan];
      const alasanAkhir: string[] = [];
      if (t.status === "asumsi") alasanAkhir.push(c.info?.kapasitasAwalSetempat ? "Angka templat selain kapasitas awal setempat tetap asumsi; tahap rantai lain diskalakan dengan rasio templat dari kapasitas fasilitas dunia (yang sendiri berstatus " + (c.info.statusKapasitasFasilitas ?? "tak diketahui") + ")." : "Angka templat ini seluruhnya asumsi; kapasitas awal setempat dianggap tipikal templat, ganti dengan data fasilitas nyata.");
      const bangun = (e: ReturnType<typeof nilai>): Pick<UsulanProyek, "alasan" | "manfaat" | "rasioManfaatBiaya" | "peluangRasioMinSatu" | "rekomendasi" | "keyakinanData" | "sampel" | "peluangGalatBaku" | "peluangSelang95" | "peluangTeks" | "pratinjau" | "biayaImpas" | "skor"> => ({
        alasan: [...alasanDasar, ...e.alasanNilai, ...alasanAkhir], manfaat: e.manfaat, rasioManfaatBiaya: e.r, peluangRasioMinSatu: e.peluang, rekomendasi: e.kep.rekomendasi, keyakinanData: e.kep.keyakinanData,
        sampel: e.kep.sampel, peluangGalatBaku: e.kep.peluangGalatBaku, peluangSelang95: e.kep.peluangSelang95, peluangTeks: e.kep.peluangTeks, pratinjau: e.kep.pratinjau, biayaImpas: e.kep.biayaImpas, skor: skorUsulan(e.r, e.peluang, !!sasaran),
      });
      hasil.push({
        _id: proyek.id, _ulang: (n: number) => bangun(nilai(n)), templatId: t.id, ...(daftarTemplat().includes(t) ? {} : { templatKustom: t }), aksiId: aksiPilih.id, besaran, lokasi: { lon: c.lon, lat: c.lat, zoneId: c.zona?.id, lon2: c.lon2, lat2: c.lat2 }, tahunMulai: proyek.tahunMulai, durasiTahun: durasi, biayaMiliar: biaya, statusBiaya: proyek.statusBiaya,
        ...bangun(nilai(SAMPEL_USULAN)),
        peringkat: 0, titikSempitYangDisasar: sasaran,
        taatAnggaran: true, ...(c.info ? { setempat: c.info } : {}),
      });
    }
  }
  const urut = (a: UsulanProyek & { _id: string }, b: UsulanProyek & { _id: string }) => b.skor - a.skor || b.peluangRasioMinSatu - a.peluangRasioMinSatu || b.rasioManfaatBiaya.p10 - a.rasioManfaatBiaya.p10 || a._id.localeCompare(b._id);
  hasil.sort(urut);
  const finalis = hasil.slice(0, Math.max(0, opsi.n));
  const sampelAkhir = opsi.sampelAkhir ?? SAMPEL_MIN_KEPUTUSAN;
  if (sampelAkhir > 0 && sampelAkhir !== SAMPEL_USULAN) { for (const u of finalis) Object.assign(u, u._ulang(sampelAkhir)); finalis.sort(urut); }
  return finalis.map((u, i) => { const { _id, _ulang, ...rest } = u; void _id; void _ulang; return { ...rest, peringkat: i + 1 }; });
}

const kustomAwal = (awal?: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(awal ?? {}).filter(([, v]) => v > 0).map(([k, v]) => [AWALAN_KAPASITAS_AWAL + k, v]));
function parameterKustomUsulan(c: { lon2?: number; lat2?: number; info?: InfoSetempat }): Record<string, number> | undefined {
  const k = { ...(c.lon2 !== undefined ? { lon2: c.lon2, lat2: c.lat2 as number } : {}), ...kustomAwal(c.info?.kapasitasAwalSetempat) };
  return Object.keys(k).length ? k : undefined;
}

export interface RingkasanUsulan {
  /** jumlah usulan menurut status keputusan (aturan yang sama dengan kartu proyek) */
  jumlah: number; jumlahLayak: number; jumlahBersyarat: number; jumlahBelum: number; jumlahLain: number;
  /** usulan yang paling dekat ke "layak": peluang rasio ≥ 1 tertinggi (lalu rasio tengah tertinggi, lalu peringkat); null bila daftar kosong */
  terdekat: UsulanProyek | null;
  /** true bila ada usulan yang dinilai dengan simulasi kurang dari batas dasar keputusan (usulan dinilai ringan; kartu proyek yang dipasang memakai simulasi penuh) */
  pratinjau: boolean;
  /** satu atau dua kalimat awam siap tampil (tanpa lambang statistik); bila tak ada yang layak: "Tidak ada usulan yang layak pada anggaran ini; yang terdekat ..." */
  pesan: string;
}

/** Nama awam sebuah usulan: aksi dan templat (dan desa bila diketahui). */
export function namaUsulan(u: UsulanProyek): string {
  const t = u.templatKustom ?? cariTemplat(u.templatId);
  const aksi = t?.aksi.find(a => a.id === u.aksiId)?.label ?? u.aksiId;
  return `${aksi}${t ? ` (${t.label})` : ""}${u.setempat?.desa ? ` di ${u.setempat.desa}` : ""}`;
}

const rupiahUsulan = (miliar: number): string => (miliar >= 0.9995 ? `Rp${dkGrup(miliar, 2)} miliar` : `Rp${dkOrang(Math.max(1, Math.round(miliar * 1000)))} juta`);

/**
 * Ringkasan daftar usulan untuk pengusul: berapa yang layak, layak bersyarat, dan belum layak, dan pesan jujur bila TIDAK ADA yang layak (keadaan yang lazim: manfaat dihitung hanya dari penghematan biaya pengguna).
 * Tidak mengubah status atau ambang apa pun; hanya merangkum `rekomendasi` tiap usulan dan menunjuk yang terdekat ke layak beserta biaya impasnya bila ada.
 */
export function ringkasUsulan(daftar: UsulanProyek[]): RingkasanUsulan {
  const hitung = (r: UsulanProyek["rekomendasi"]) => daftar.filter(u => u.rekomendasi === r).length;
  const jumlahLayak = hitung("layak"), jumlahBersyarat = hitung("layak_bersyarat"), jumlahBelum = hitung("belum_layak"), jumlahLain = daftar.length - jumlahLayak - jumlahBersyarat - jumlahBelum;
  const terdekat = [...daftar].sort((a, b) => b.peluangRasioMinSatu - a.peluangRasioMinSatu || b.rasioManfaatBiaya.p50 - a.rasioManfaatBiaya.p50 || a.peringkat - b.peringkat)[0] ?? null;
  const pratinjau = daftar.some(u => u.pratinjau);
  const rinci = `${jumlahLayak} layak, ${jumlahBersyarat} layak bersyarat, ${jumlahBelum} belum layak${jumlahLain ? `, ${jumlahLain} belum bisa dihitung` : ""}`;
  let pesan: string;
  if (daftar.length === 0) pesan = "Pengusul tidak menemukan usulan yang dapat dipasang pada anggaran dan tahun ini (tidak ada tahap yang jadi titik sempit atau tak ada yang muat anggaran tahunan).";
  else if (jumlahLayak === 0) {
    const bi = terdekat?.biayaImpas;
    // batas "layak" bila ada; bila manfaat terlalu jarang muncul untuk itu, batas "layak bersyarat" (aditif) memberi angka yang dapat ditindaklanjuti
    let impas = "";
    if (bi && bi.biayaMaksMiliar !== null && !bi.sudahLayak) impas = `; baru layak bila biayanya paling banyak ${rupiahUsulan(bi.biayaMaksMiliar)} (kini ${rupiahUsulan(bi.biayaKiniMiliar)})`;
    else if (bi?.bersyarat && bi.bersyarat.biayaMaksMiliar !== null && !bi.bersyarat.sudahTerpenuhi) impas = `; baru bisa dipertimbangkan (layak bersyarat) bila biayanya paling banyak ${rupiahUsulan(bi.bersyarat.biayaMaksMiliar)} (kini ${rupiahUsulan(bi.biayaKiniMiliar)})`;
    const td = terdekat as UsulanProyek, pTeks = teksPeluang(td.peluangRasioMinSatu, td.sampel) || `${persenPeluang(td.peluangRasioMinSatu)}%`;
    pesan = `Tidak ada usulan yang layak pada anggaran ini (dari ${daftar.length} usulan: ${rinci}); yang terdekat ke layak adalah ${namaUsulan(td)} dengan peluang manfaat ≥ biaya ${pTeks}${impas}.`;
  } else pesan = `${jumlahLayak} dari ${daftar.length} usulan layak (${rinci}).`;
  if (pratinjau) pesan += " Usulan dinilai dengan simulasi ringan (pratinjau); status pada kartu proyek yang dipasang memakai simulasi penuh dan bisa berbeda.";
  return { jumlah: daftar.length, jumlahLayak, jumlahBersyarat, jumlahBelum, jumlahLain, terdekat, pratinjau, pesan };
}

/** Ubah usulan menjadi ProyekUmum siap dipasang (id tetap menurut usulan); kapasitas awal setempat ikut tersimpan sehingga pemasangan memakai keadaan awal yang sama dengan usulan. */
export function usulanKeProyek(u: UsulanProyek, nama?: string): ProyekUmum {
  return {
    id: `usul-${u.templatId}-${u.aksiId}-${u.lokasi.zoneId ?? "tetap"}`, nama: nama ?? `${u.templatId}/${u.aksiId}`, templatId: u.templatId, aksiId: u.aksiId, besaran: u.besaran, biayaMiliar: u.biayaMiliar,
    statusBiaya: u.statusBiaya, tahunMulai: u.tahunMulai, durasiTahun: u.durasiTahun, lon: u.lokasi.lon, lat: u.lokasi.lat,
    parameterKustom: parameterKustomUsulan({ lon2: u.lokasi.lon2, lat2: u.lokasi.lat2, info: u.setempat }),
    ...(u.templatKustom ? { templatKustom: u.templatKustom } : {}),
  };
}

export type { KondisiSistem };
export { cariAksi, tambahKapasitas };
