// Uji F23 v2 untuk proyek AKSES: rasio manfaat-biaya memakai ΔΦ MENTAH (warga-layanan tambahan terlayani); ΔΦ berbobot kesenjangan dilaporkan terpisah (`rasioTertimbangKesetaraan`).
// Temuan peninjau (R11): manfaat memakai ΔΦ tertimbang kesenjangan (5.216) bukan ΔΦ mentah (12.000) sehingga rasio 0,58 padahal ≈ 1,34; dan mutan A1 pada bandingkanKeadaan
// (bobot (1 − cakupan) memakai keadaan DENGAN proyek, bukan tanpa) selamat karena tak ada uji yang menghitung ΔΦ tertimbang secara mandiri. Dunia: fixture mini, bukan data Kendal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buatKonteks, jadwalBelanja, keluargaTahun, mulaiOperasi } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import type { Project, World } from "./jenis.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { ASUMSI_NILAI_WARGA, ringkasanProyek } from "./ringkasan-proyek.ts";
import { DISKONTO } from "./dampak-turunan.ts";
import { UMUR_EKONOMIS_BAWAAN } from "./ekonomi-proyek.ts";
import { dekat } from "./uji-bantu.ts";

/** fasilitas kesehatan 5× lebih besar: cakupan awal sedang (±40–60%), sehingga bobot (1 − cakupan) benar-benar berbeda dari 1 */
const dunia = (): World => { const w = duniaMini(); return { ...w, facilities: w.facilities.map(f => (f.family === "kesehatan" ? { ...f, kapasitas: f.kapasitas * 5 } : f)) }; };
const bangun = (w: World, kapasitas: number, zona: number, biayaRpMiliar = 30, id = "b1"): Project => ({ id, nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan", lon: w.zones[zona].lon, lat: w.zones[zona].lat, kapasitas, mulai: 2027, tahunBangun: 1, biayaRpMiliar });
const skn = (p: Project, horizon = 12) => ({ ...skenarioKosong(2026, horizon, 400), proyek: [p] });
const RS = (w: World) => buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, lon: w.zones[7].lon, lat: w.zones[7].lat, id: "rs" });

test("ΔΦ tertimbang = Σ Δterlayani × (1 − cakupan awal desa), dihitung mandiri dari keadaan zona; ΔΦ mentah = selisih total (membunuh mutan A1: bobot dari keadaan 'dengan')", () => {
  const w = dunia(), ctx = buatKonteks(w), p = bangun(w, 12000, 20);
  const r = ringkasanProyek(ctx, skn(p), "b1", { sampel: 40 })!, a = r.ringkasanKeputusan.akses!;
  const dengan = keluargaTahun(ctx, [p], "kesehatan", r.tahunEvaluasi, "motor"), tanpa = keluargaTahun(ctx, [], "kesehatan", r.tahunEvaluasi, "motor");
  let tertimbang = 0, berbeda = 0, berubah = 0;
  dengan.zones.forEach((za, i) => {
    const zb = tanpa.zones[i];
    if (za.terlayani === null || zb.terlayani === null || zb.cakupan === null) return;
    const d = za.terlayani - zb.terlayani;
    tertimbang += d * (1 - zb.cakupan);
    if (Math.abs(d) > 1e-6) { berubah++; if (za.cakupan !== null && Math.abs(za.cakupan - zb.cakupan) > 1e-6) berbeda++; }
  });
  assert.ok(berubah >= 10 && berbeda >= 10, `uji bermakna: ${berubah} desa berubah, cakupannya berbeda pada ${berbeda} desa (bobot 'tanpa' ≠ bobot 'dengan')`);
  assert.ok(Math.abs(a.dTerlayani - (dengan.terlayaniTotal - tanpa.terlayaniTotal)) < 1e-6, "ΔΦ mentah = selisih terlayani total");
  assert.ok(Math.abs(a.dTerlayaniTertimbang - tertimbang) < 1e-6, `ΔΦ tertimbang ${a.dTerlayaniTertimbang} vs hitungan mandiri ${tertimbang}`);
  // bobot dari keadaan 'dengan' (mutan A1) memberi angka lain yang cukup jauh sehingga perbedaannya terdeteksi
  let salah = 0;
  dengan.zones.forEach((za, i) => { const zb = tanpa.zones[i]; if (za.terlayani !== null && zb.terlayani !== null && za.cakupan !== null) salah += (za.terlayani - zb.terlayani) * (1 - za.cakupan); });
  assert.ok(Math.abs(salah - tertimbang) > 5, `mutan A1 akan memberi ${salah}, selisih dari yang benar ${Math.abs(salah - tertimbang)}`);
  assert.ok(a.dTerlayaniTertimbang < a.dTerlayani && a.dTerlayaniTertimbang > 0.3 * a.dTerlayani, "bobot kesenjangan mengecilkan, tidak menghapus");
});

test("rasio manfaat-biaya akses UTAMA memakai ΔΦ mentah: linear dalam ΔΦ mentah (bukan tertimbang), dan versi berbobot hanya dilaporkan terpisah", () => {
  const w = dunia(), ctx = buatKonteks(w);
  const besar = ringkasanProyek(ctx, skn(bangun(w, 12000, 20)), "b1", { sampel: 120 })!.ringkasanKeputusan.akses!;
  const kecil = ringkasanProyek(ctx, skn(bangun(w, 3000, 20)), "b1", { sampel: 120 })!.ringkasanKeputusan.akses!;
  // sampel identik (id dan benih sama, biaya sama): setiap sampel rasio = ΔΦ × g_i ⇒ semua persentil berskala ΔΦ
  const skalaMentah = besar.dTerlayani / kecil.dTerlayani, skalaBerbobot = besar.dTerlayaniTertimbang / kecil.dTerlayaniTertimbang;
  assert.ok(dekat(skalaMentah, 4, 1e-9), "ΔΦ mentah = kapasitas ÷ target per orang pada fasilitas baru");
  assert.ok(Math.abs(skalaMentah - skalaBerbobot) / skalaMentah > 0.03, `uji bermakna: skala mentah ${skalaMentah} berbeda dari skala berbobot ${skalaBerbobot}`);
  for (const k of ["p10", "p50", "p90"] as const) {
    assert.ok(dekat(besar.rasioManfaatBiaya[k] / kecil.rasioManfaatBiaya[k], skalaMentah, 1e-9), `${k}: rasio utama berskala ΔΦ MENTAH (${besar.rasioManfaatBiaya[k] / kecil.rasioManfaatBiaya[k]} vs ${skalaMentah})`);
    assert.ok(dekat(besar.rasioTertimbangKesetaraan[k] / kecil.rasioTertimbangKesetaraan[k], skalaBerbobot, 1e-9), `${k}: versi berbobot berskala ΔΦ berbobot`);
    // versi berbobot = rasio utama × (ΔΦ tertimbang ÷ ΔΦ mentah) pada setiap persentil (tanpa kurva respons, bangun murni)
    assert.ok(dekat(besar.rasioTertimbangKesetaraan[k], besar.rasioManfaatBiaya[k] * (besar.dTerlayaniTertimbang / besar.dTerlayani), 1e-9 * Math.max(1, besar.rasioManfaatBiaya[k])), `${k}`);
  }
  assert.ok(besar.rasioManfaatBiaya.p50 > besar.rasioTertimbangKesetaraan.p50, "keadaan lama (berbobot sebagai utama) terbalik: utama kini lebih besar dari berbobot");
  // biaya masuk penyebut secara linear: biaya dua kali lipat ⇒ rasio separuh (konstruksi dan operasi sama-sama ∝ biaya)
  const mahal = ringkasanProyek(ctx, skn(bangun(w, 12000, 20, 60)), "b1", { sampel: 120 })!.ringkasanKeputusan.akses!;
  for (const k of ["p10", "p50", "p90"] as const) assert.ok(dekat(mahal.rasioManfaatBiaya[k] * 2, besar.rasioManfaatBiaya[k], 1e-9 * Math.max(1, besar.rasioManfaatBiaya[k])), `${k}: biaya 2× ⇒ rasio ½`);
  assert.equal(besar.dTerlayani, mahal.dTerlayani, "biaya tidak mengubah ΔΦ");
});

test("rasioDasar proyek akses = hitungan tangan: ΔΦ × Σ (nilai per warga × ramp × diskonto) ÷ Σ (biaya konstruksi + operasi) × diskonto, selama jeda + umur ekonomis bawaan", () => {
  const w = dunia(), ctx = buatKonteks(w), p = bangun(w, 12000, 20);
  const a = ringkasanProyek(ctx, skn(p), "b1", { sampel: 20 })!.ringkasanKeputusan.akses!;
  const N = ASUMSI_NILAI_WARGA, perWarga = N.kunjunganPerWargaPerTahun.dasar * N.hematPerKunjunganRibuRp.dasar / 1e6;
  assert.ok(dekat(perWarga, 0.00024, 1e-15), "4 kunjungan × Rp60 ribu = Rp240 ribu per warga per tahun = Rp0,00024 miliar");
  const jadwal = jadwalBelanja(ctx, [p], 2026, 60), r = DISKONTO.rentang.dasar, umur = UMUR_EKONOMIS_BAWAAN.rentang.dasar;
  assert.deepEqual([jadwal.get(2027)!.konstruksi, jadwal.get(2027)!.opex], [30, 0], "konstruksi Rp30 miliar pada 2027 (durasi 1 tahun)");
  assert.ok(dekat(jadwal.get(2028)!.opex, ctx.params.kesehatan.opexRasio * 30), "opex tahunan = rasio × biaya, mulai beroperasi 2028");
  const operasi = mulaiOperasi(p), jeda = operasi - 2026, horizon = jeda + umur;
  assert.equal(operasi, 2028); assert.equal(a.horizonEkonomiTahun, horizon); assert.equal(a.horizonDariUmurEkonomis, true);
  let pvManfaat = 0, pvBiaya = 0;
  for (let k = 0; k < horizon; k++) {
    const y = 2026 + k, f = Math.pow(1 + r, -k), b = jadwal.get(y), sejak = y - operasi;
    pvBiaya += (b ? b.konstruksi + b.opex : 0) * f;
    pvManfaat += perWarga * (sejak < 0 ? 0 : Math.min(1, (sejak + 1) / (ctx.asumsi.rampTahun + 1))) * f;
  }
  assert.ok(dekat(a.rasioDasar, a.dTerlayani * pvManfaat / pvBiaya, 1e-12), `rasio dasar ${a.rasioDasar} vs hitungan tangan ${a.dTerlayani * pvManfaat / pvBiaya}`);
  assert.ok(a.rasioDasar > 0.1 && a.rasioDasar < 0.3, "kisaran wajar bagi fixture ini: manfaat 4.000 warga × Rp240 ribu ≈ Rp0,96 miliar/tahun melawan opex Rp1,8 miliar/tahun");
});

test("rasio utama dinilai selama umur ekonomis dan TIDAK bergantung pada horizon tampilan skenario; opsi.horizon menetapkan horizon sendiri; templat memakai umur ekonomisnya", () => {
  const w = dunia(), ctx = buatKonteks(w), p = bangun(w, 12000, 20);
  const h12 = ringkasanProyek(ctx, skn(p, 12), "b1", { sampel: 60 })!.ringkasanKeputusan.akses!, h30 = ringkasanProyek(ctx, skn(p, 30), "b1", { sampel: 60 })!.ringkasanKeputusan.akses!;
  assert.deepEqual(h12.rasioManfaatBiaya, h30.rasioManfaatBiaya, "horizon tampilan 12 vs 30 tahun: rasio sama");
  assert.equal(h12.rasioDasar, h30.rasioDasar); assert.equal(h12.horizonEkonomiTahun, h30.horizonEkonomiTahun); assert.equal(h12.peluangRasioMinSatu, h30.peluangRasioMinSatu);
  const paksa = ringkasanProyek(ctx, skn(p, 30), "b1", { sampel: 60, horizon: 10 })!.ringkasanKeputusan.akses!;
  assert.equal(paksa.horizonDariUmurEkonomis, false); assert.equal(paksa.horizonEkonomiTahun, 10);
  assert.ok(paksa.rasioManfaatBiaya.p50 < h30.rasioManfaatBiaya.p50, "horizon 10 tahun memotong manfaat sebelum biaya awal terbayar: rasio lebih kecil dari seumur aset");
  assert.ok(h30.rasioManfaatBiayaH10.p50 < h30.rasioManfaatBiaya.p50, "pembanding 10 tahun pertama lebih kecil dari seumur aset");
  assert.deepEqual(h30.rasioManfaatBiayaH10, paksa.rasioManfaatBiaya, "pembanding 10 tahun = rasio dengan horizon dipaksa 10 tahun (sampel parameter lain identik; umur tak berpengaruh pada 10 tahun pertama)");
  // jalur templat (rumah sakit): keputusan dari umur ekonomis templat, tak berubah oleh horizon tampilan
  const rs = RS(w);
  const k12 = ringkasanProyek(ctx, skn(rs, 12), "rs", { sampel: 30, sampelTemplat: 60, benih: 5 })!.ringkasanKeputusan, k30 = ringkasanProyek(ctx, skn(rs, 30), "rs", { sampel: 30, sampelTemplat: 60, benih: 5 })!.ringkasanKeputusan;
  assert.deepEqual(k12.rasioManfaatBiaya, k30.rasioManfaatBiaya, "templat: rasio sama untuk horizon tampilan 12 dan 30");
  assert.equal(k12.peluangRasioMinSatu, k30.peluangRasioMinSatu); assert.equal(k12.horizonEkonomiTahun, k30.horizonEkonomiTahun); assert.equal(k12.horizonDariUmurEkonomis, true);
  assert.equal(k12.rekomendasi, k30.rekomendasi);
});
