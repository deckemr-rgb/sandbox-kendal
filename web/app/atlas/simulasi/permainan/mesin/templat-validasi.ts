// Validasi templat proyek (data). Templat kustom buatan pengguna wajib lolos sebelum dipakai mesin umum. Murni.
import type { HasilValidasi, NilaiBerlabel, Rentang, TemplatProyek } from "./dampak-tipe.ts";
import { ARKETIPE_URUT } from "./dampak-tipe.ts";
import { UMUR_EKONOMIS_MAKS_TAHUN } from "./ekonomi-proyek.ts";
import { FAMILIES } from "./jenis.ts";

const STATUS_SAH = new Set(["teramati", "diestimasi", "asumsi", "belum_tersedia"]);
const ID_SAH = /^[a-z][a-z0-9_]*$/;

const adaTerbatas = (x: number) => typeof x === "number" && Number.isFinite(x);
const rentangUrut = (r: Rentang | undefined) => !!r && adaTerbatas(r.rendah) && adaTerbatas(r.dasar) && adaTerbatas(r.tinggi) && r.rendah <= r.dasar && r.dasar <= r.tinggi;

/** Periksa satu NilaiBerlabel; kembalikan galat (kosong bila sah). `nonNegatif`: semua nilai ≥ 0. */
function periksaNilai(nama: string, v: NilaiBerlabel | undefined, galat: string[], nonNegatif = true) {
  if (!v) { galat.push(`${nama}: tidak ada`); return; }
  if (!rentangUrut(v.rentang)) galat.push(`${nama}: rentang harus berurutan rendah ≤ dasar ≤ tinggi dan berupa bilangan terhingga`);
  else if (nonNegatif && v.rentang.rendah < 0) galat.push(`${nama}: nilai negatif`);
  if (!STATUS_SAH.has(v.status)) galat.push(`${nama}: status tidak dikenal (${String(v.status)})`);
  if (typeof v.sumber !== "string" || v.sumber.trim() === "") galat.push(`${nama}: sumber kosong (tulis rujukan atau "asumsi penyusun")`);
  if (v.status === "asumsi" && rentangUrut(v.rentang) && v.rentang.rendah === v.rentang.tinggi && v.rentang.rendah !== 0)
    galat.push(`${nama}: angka berstatus asumsi wajib berrentang (rendah < tinggi); nilai tunggal hanya untuk angka teramati/diestimasi`);
}

/**
 * Aturan: id unik dan sah; ≥ 1 tahap dengan id unik dan urutan berbeda; ≥ 1 aksi; setiap efek "kapasitas" menunjuk tahap yang ada, memakai koefisien ≥ 0;
 * "biaya_satuan" wajib berpangkat dengan acuan > 0; "kecepatan" hanya untuk ruas_jaringan; basis kanal dikenal dan acuan kanal mendahului; semua rentang berurutan;
 * angka berstatus asumsi wajib berrentang dan bersumber; ruas_jaringan wajib memuat `ruas`; umur ekonomis aset wajib ada, 1–50 tahun, berrentang bila asumsi.
 * Templat kosong ditolak: biaya per satuan aksi > 0 (seluruh rentang), besaranBawaan > 0, permintaan awal > 0, biaya pengguna dasar > 0, waktu layanan > 0.
 */
export function validasiTemplat(t: TemplatProyek): HasilValidasi {
  const galat: string[] = [];
  if (!t || typeof t !== "object") return { ok: false, galat: ["templat bukan objek"] };
  if (!ID_SAH.test(t.id ?? "")) galat.push(`id templat tidak sah: "${t.id}" (huruf kecil, angka, garis bawah; diawali huruf)`);
  if (!t.label?.trim()) galat.push("label templat kosong");
  if (!ARKETIPE_URUT.includes(t.arketipe)) galat.push(`arketipe tidak dikenal: ${String(t.arketipe)}`);
  if (!t.deskripsiAwam?.trim()) galat.push("deskripsiAwam kosong");
  if (!t.sumber?.trim()) galat.push("sumber templat kosong");
  if (!STATUS_SAH.has(t.status)) galat.push("status templat tidak dikenal");

  // tahap
  const idTahap = new Set<string>(), urutan = new Set<number>();
  if (!Array.isArray(t.tahap) || t.tahap.length < 1) galat.push("templat wajib memuat ≥ 1 tahap kapasitas");
  for (const h of t.tahap ?? []) {
    if (!ID_SAH.test(h.id ?? "")) galat.push(`tahap: id tidak sah "${h.id}"`);
    if (idTahap.has(h.id)) galat.push(`tahap: id ganda "${h.id}"`);
    idTahap.add(h.id);
    if (urutan.has(h.urutan)) galat.push(`tahap ${h.id}: urutan ganda ${h.urutan}`);
    urutan.add(h.urutan);
    if (!h.label?.trim()) galat.push(`tahap ${h.id}: label kosong`);
    periksaNilai(`tahap ${h.id}.kapasitasAwal`, h.kapasitasAwal, galat);
    if (h.kapasitasAwal && rentangUrut(h.kapasitasAwal.rentang) && h.kapasitasAwal.rentang.rendah <= 0) galat.push(`tahap ${h.id}: kapasitas awal harus > 0`);
  }
  if (t.tahapNominal !== undefined && !idTahap.has(t.tahapNominal)) galat.push(`tahapNominal "${t.tahapNominal}" bukan id tahap`);

  // aksi
  const idAksi = new Set<string>();
  if (!Array.isArray(t.aksi) || t.aksi.length < 1) galat.push("templat wajib memuat ≥ 1 aksi");
  for (const a of t.aksi ?? []) {
    if (!ID_SAH.test(a.id ?? "")) galat.push(`aksi: id tidak sah "${a.id}"`);
    if (idAksi.has(a.id)) galat.push(`aksi: id ganda "${a.id}"`);
    idAksi.add(a.id);
    if (!a.label?.trim() || !a.satuanBesaran?.trim() || !a.deskripsiAwam?.trim()) galat.push(`aksi ${a.id}: label, satuanBesaran, deskripsiAwam wajib`);
    if (!idTahap.has(a.tahapSasaran)) galat.push(`aksi ${a.id}: tahapSasaran "${a.tahapSasaran}" bukan id tahap`);
    if (!(adaTerbatas(a.besaranMin) && adaTerbatas(a.besaranMaks) && a.besaranMin >= 0 && a.besaranMin < a.besaranMaks)) galat.push(`aksi ${a.id}: batas besaran tidak sah`);
    else if (!(a.besaranBawaan >= a.besaranMin && a.besaranBawaan <= a.besaranMaks)) galat.push(`aksi ${a.id}: besaranBawaan di luar batas`);
    else if (!(a.besaranBawaan > 0)) galat.push(`aksi ${a.id}: besaranBawaan harus > 0 (proyek berukuran nol tidak menambah apa pun)`);
    if (!(a.durasiBawaanTahun >= 1)) galat.push(`aksi ${a.id}: durasiBawaanTahun ≥ 1`);
    periksaNilai(`aksi ${a.id}.biayaPerSatuan`, a.biayaPerSatuan, galat);
    if (a.biayaPerSatuan && rentangUrut(a.biayaPerSatuan.rentang) && a.biayaPerSatuan.rentang.rendah <= 0) galat.push(`aksi ${a.id}.biayaPerSatuan: harus > 0 pada seluruh rentang (biaya kosong membuat rasio manfaat-biaya tak bermakna)`);
    if (!Array.isArray(a.efek) || a.efek.length < 1) galat.push(`aksi ${a.id}: wajib memuat ≥ 1 efek`);
    (a.efek ?? []).forEach((e, i) => {
      const nm = `aksi ${a.id}.efek[${i}]`;
      if (!rentangUrut(e.koefisien)) galat.push(`${nm}: koefisien tidak berurutan/terhingga`);
      else if (e.koefisien.rendah < 0) galat.push(`${nm}: koefisien negatif`);
      if (!STATUS_SAH.has(e.status)) galat.push(`${nm}: status tidak dikenal`);
      if (!e.sumber?.trim()) galat.push(`${nm}: sumber kosong`);
      if (e.status === "asumsi" && rentangUrut(e.koefisien) && e.koefisien.rendah === e.koefisien.tinggi && e.koefisien.rendah !== 0) galat.push(`${nm}: asumsi wajib berrentang`);
      if (e.jenis === "kapasitas") {
        if (!e.tahap || !idTahap.has(e.tahap)) galat.push(`${nm}: efek kapasitas menunjuk tahap yang tidak ada ("${e.tahap}")`);
        if (e.pangkat && !(e.pangkat.acuan >= 0 && e.pangkat.eksponen > 0)) galat.push(`${nm}: pangkat tidak sah`);
      } else if (e.jenis === "biaya_satuan") {
        if (!e.pangkat || !(e.pangkat.acuan > 0) || !(e.pangkat.eksponen > 0 || e.pangkat.eksponen === 1)) galat.push(`${nm}: biaya_satuan wajib berpangkat dengan acuan > 0`);
      } else if (e.jenis === "kecepatan") {
        if (t.arketipe !== "ruas_jaringan") galat.push(`${nm}: efek kecepatan hanya untuk ruas_jaringan`);
      } else galat.push(`${nm}: jenis efek tidak dikenal (${String(e.jenis)})`);
    });
  }

  // permintaan, biaya, waktu
  const p = t.permintaan;
  if (!p) galat.push("permintaan tidak ada");
  else {
    if (!p.penggerak?.trim() || !p.satuanLayanan?.trim()) galat.push("permintaan: penggerak dan satuanLayanan wajib");
    periksaNilai("permintaan.awal", p.awal, galat);
    if (p.awal && rentangUrut(p.awal.rentang) && p.awal.rentang.dasar <= 0) galat.push("permintaan.awal: harus > 0 (tanpa permintaan tidak ada yang dilayani)");
    periksaNilai("permintaan.pertumbuhanPerTahun", p.pertumbuhanPerTahun, galat, false);
    if (p.pertumbuhanPerTahun && rentangUrut(p.pertumbuhanPerTahun.rentang) && p.pertumbuhanPerTahun.rentang.rendah <= -1) galat.push("permintaan: pertumbuhan ≤ −100%");
    if (p.layananPerOrang) periksaNilai("permintaan.layananPerOrang", p.layananPerOrang, galat);
    if (p.areaLayanan && !(p.areaLayanan.menit > 0)) galat.push("permintaan.areaLayanan.menit harus > 0");
    if (p.pertumbuhanPendudukTersirat !== undefined) {
      if (!Number.isFinite(p.pertumbuhanPendudukTersirat) || p.pertumbuhanPendudukTersirat <= -0.1 || p.pertumbuhanPendudukTersirat > 0.1) galat.push("permintaan.pertumbuhanPendudukTersirat: harus bilangan di antara −10% dan 10% per tahun");
      if (!p.layananPerOrang || !p.areaLayanan) galat.push("permintaan.pertumbuhanPendudukTersirat: hanya bermakna bersama layananPerOrang dan areaLayanan (permintaan berbasis penduduk area)");
    }
    if (t.arketipe === "layanan_area" && !p.areaLayanan) galat.push("layanan_area wajib memuat areaLayanan");
  }
  const b = t.biaya;
  if (!b) galat.push("biaya tidak ada");
  else {
    periksaNilai("biaya.dasarPerSatuanRpRibu", b.dasarPerSatuanRpRibu, galat);
    if (b.dasarPerSatuanRpRibu && rentangUrut(b.dasarPerSatuanRpRibu.rentang) && b.dasarPerSatuanRpRibu.rentang.dasar <= 0) galat.push("biaya.dasarPerSatuanRpRibu: harus > 0 (biaya pengguna per satuan layanan kosong)");
    periksaNilai("biaya.alternatifPerSatuanRpRibu", b.alternatifPerSatuanRpRibu, galat);
    periksaNilai("biaya.nilaiTungguPerHariRpRibu", b.nilaiTungguPerHariRpRibu, galat);
    periksaNilai("biaya.waktuLayananHari", b.waktuLayananHari, galat);
    if (b.waktuLayananHari && rentangUrut(b.waktuLayananHari.rentang) && b.waktuLayananHari.rentang.dasar <= 0) galat.push("biaya.waktuLayananHari: harus > 0");
    periksaNilai("biaya.variasiKuadrat", b.variasiKuadrat, galat);
    periksaNilai("biaya.utilisasiFisikPadaKapasitas", b.utilisasiFisikPadaKapasitas, galat);
    const u = b.utilisasiFisikPadaKapasitas;
    if (u && rentangUrut(u.rentang) && (u.rentang.tinggi > 0.97 || u.rentang.rendah <= 0)) galat.push("biaya.utilisasiFisikPadaKapasitas harus di (0; 0,97]");
  }
  if (!t.waktu || !(t.waktu.rampaTahun >= 0)) galat.push("waktu.rampaTahun ≥ 0");
  periksaNilai("umurEkonomisTahun", t.umurEkonomisTahun, galat);
  if (t.umurEkonomisTahun && rentangUrut(t.umurEkonomisTahun.rentang) && (t.umurEkonomisTahun.rentang.rendah < 1 || t.umurEkonomisTahun.rentang.tinggi > UMUR_EKONOMIS_MAKS_TAHUN))
    galat.push(`umurEkonomisTahun: harus di antara 1 dan ${UMUR_EKONOMIS_MAKS_TAHUN} tahun operasi`);
  periksaNilai("opexRasio", t.opexRasio, galat);
  if (t.opexRasio && rentangUrut(t.opexRasio.rentang) && t.opexRasio.rentang.tinggi > 1) galat.push("opexRasio > 1 per tahun tidak masuk akal");

  if (t.keluargaAkses !== undefined && !(FAMILIES as readonly string[]).includes(t.keluargaAkses)) galat.push(`keluargaAkses "${t.keluargaAkses}" bukan keluarga layanan yang dikenal`);
  if (t.faktorKapasitasKeluarga) {
    if (t.keluargaAkses === undefined) galat.push("faktorKapasitasKeluarga hanya bermakna bila keluargaAkses diisi");
    periksaNilai("faktorKapasitasKeluarga", t.faktorKapasitasKeluarga, galat);
    if (rentangUrut(t.faktorKapasitasKeluarga.rentang) && t.faktorKapasitasKeluarga.rentang.rendah <= 0) galat.push("faktorKapasitasKeluarga harus > 0");
  }
  if (t.arketipe === "ruas_jaringan") {
    if (!t.ruas) galat.push("ruas_jaringan wajib memuat `ruas`");
    else {
      periksaNilai("ruas.kecepatanAwalKmJam", t.ruas.kecepatanAwalKmJam, galat);
      periksaNilai("ruas.pangsaBiayaWaktu", t.ruas.pangsaBiayaWaktu, galat);
      if (!(t.ruas.kecepatanMaksKmJam > 0) || (t.ruas.kecepatanAwalKmJam && rentangUrut(t.ruas.kecepatanAwalKmJam.rentang) && t.ruas.kecepatanAwalKmJam.rentang.tinggi > t.ruas.kecepatanMaksKmJam))
        galat.push("ruas.kecepatanMaksKmJam harus > 0 dan ≥ kecepatan awal");
      if (!(t.ruas.radiusPengaruhKm > 0)) galat.push("ruas.radiusPengaruhKm > 0");
    }
  }

  // kanal dampak
  const idKanal: string[] = [];
  for (const k of t.dampakTurunan ?? []) {
    if (!ID_SAH.test(k.id ?? "")) galat.push(`kanal: id tidak sah "${k.id}"`);
    if (idKanal.includes(k.id)) galat.push(`kanal: id ganda "${k.id}"`);
    if (!k.label?.trim() || !k.satuan?.trim() || !k.penjelasanAwam?.trim()) galat.push(`kanal ${k.id}: label, satuan, penjelasanAwam wajib`);
    if (!Array.isArray(k.rantaiSebab) || k.rantaiSebab.length < 1) galat.push(`kanal ${k.id}: rantaiSebab wajib ≥ 1 langkah`);
    periksaNilai(`kanal ${k.id}.koefisien`, k.koefisien, galat);
    if (!(k.lagTahun === undefined || (Number.isInteger(k.lagTahun) && k.lagTahun >= 0 && k.lagTahun <= 10))) galat.push(`kanal ${k.id}: lagTahun bulat 0–10`);
    const m = /^(kanal|stok):(.+)$/.exec(k.basis ?? "");
    if (m) { if (!idKanal.includes(m[2])) galat.push(`kanal ${k.id}: basis "${k.basis}" menunjuk kanal yang belum didefinisikan (kanal harus berurutan menurut rantai)`); }
    else if (!["tertangani_tambahan", "penghematan_biaya", "belanja_konstruksi", "opex"].includes(k.basis)) galat.push(`kanal ${k.id}: basis tidak dikenal "${k.basis}"`);
    idKanal.push(k.id);
  }
  if (!Array.isArray(t.dampakTurunan) || t.dampakTurunan.length < 1) galat.push("dampakTurunan wajib memuat ≥ 1 kanal");
  return { ok: galat.length === 0, galat };
}
