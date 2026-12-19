// Uji pengusul berbasis keadaan setempat (F20b): dunia nyata Kendal via normalisasiDunia, kapasitas awal dari fasilitas dunia, kesenjangan dan penyebab dari diagnosis mesin akses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buatKonteks, keluargaTahun } from "./simulasi.ts";
import { normalisasiDunia } from "./dunia.ts";
import { duniaMini } from "./fixture.ts";
import type { Family, World, Zone } from "./jenis.ts";
import { usulkanDariSkenario, usulanKeProject } from "./logistik.ts";
import { kapasitasAwalDariFasilitas, penyediaSetempat } from "./usulan-setempat.ts";
import { RADIUS_TAPAK_KM, RADIUS_TEMPEL_KM } from "./layanan-akses.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";
import { cariTemplat } from "./templat-proyek.ts";
import { batasAnggaran } from "./proyek-umum.ts";
import { dkOrang } from "./rumus.ts";

const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const scn = (anggaran = 300) => ({ proyek: [], anggaranTahunanRpMiliar: anggaran, moda: "motor" as const, tahunAwal: 2026, horizon: 12 });
const LAYANAN = ["rumah_sakit", "pasar_rakyat", "air_bersih"];

test("dunia nyata Kendal: usulan layanan ≥ 3 templat berbeda, deterministik, taat anggaran, memuat info setempat", () => {
  const a = usulkanDariSkenario(buatKonteks(dunia), scn(), { n: 40, tahun: 2027 });
  const b = usulkanDariSkenario(buatKonteks(dunia), scn(), { n: 40, tahun: 2027 });
  assert.deepEqual(a, b, "deterministik antar-konteks");
  const layanan = a.filter(u => LAYANAN.includes(u.templatId));
  assert.ok(new Set(layanan.map(u => u.templatId)).size >= 3, `templat layanan: ${[...new Set(layanan.map(u => u.templatId))].join(",")}`);
  assert.ok(new Set(a.map(u => u.templatId)).size >= 4);
  for (const u of layanan) { assert.ok(u.setempat, `${u.templatId} memuat setempat`); assert.ok(u.setempat!.deltaPhiMaks >= 1 && u.setempat!.belumTerlayani > 0); }
  for (const u of a) assert.ok(u.biayaMiliar / u.durasiTahun <= batasAnggaran(300, u.tahunMulai) + 1e-9 && u.taatAnggaran);
  // anggaran kecil: tetap taat (usulan dikecilkan atau dibuang)
  const kecil = usulkanDariSkenario(buatKonteks(dunia), scn(2), { n: 40, tahun: 2027 });
  for (const u of kecil) assert.ok(u.biayaMiliar / u.durasiTahun <= 2 + 1e-9, `${u.templatId} ${u.biayaMiliar}/${u.durasiTahun}`);
  assert.ok(kecil.length <= a.length);
});

test("alasan layanan menyebut desa, penyebab dominan, dan angka yang SAMA dengan mesin akses (diagnosis F8 independen)", () => {
  const ctx = buatKonteks(dunia);
  const us = usulkanDariSkenario(ctx, scn(), { n: 40, tahun: 2027, templat: LAYANAN }).filter(u => u.setempat);
  assert.ok(us.length >= 6);
  const acuan = buatKonteks(dunia); // konteks lain: bukan memo yang sama
  for (const u of us) {
    const i = u.setempat!, teks = u.alasan.join("\n");
    const y = keluargaTahun(acuan, [], i.keluarga as Family, i.tahun, "motor");
    const z = y.zones.find(q => q.zoneId === i.zoneId)!, d = z.penyebab!.dekomposisi!;
    assert.equal(i.permintaan, z.permintaan); assert.equal(i.terlayani, z.terlayani); assert.equal(i.gapPp, z.gapPp);
    assert.equal(i.hilangKesediaan, d.hilangKesediaan); assert.equal(i.hilangKapasitas, d.hilangKapasitas);
    assert.ok(teks.includes(i.desa), "menyebut desa");
    assert.ok(teks.includes(`penyebab dominan ${i.penyebabDominan}`), "menyebut penyebab dominan");
    assert.ok(teks.includes(dkOrang(z.permintaan - (z.terlayani ?? 0))) && teks.includes(dkOrang(d.hilangKesediaan)), "angka sama dengan mesin akses");
    assert.ok(teks.includes(dkOrang(i.deltaPhiMaks)));
  }
  // kesenjangan Kendal didominasi jarak (kesediaan): usulan menyebutnya, bukan sekadar menambah kapasitas
  assert.ok(us.some(u => u.setempat!.penyebabDominan === "kesediaan"));
});

test("usulan dipasang lewat usulanKeProject: ΔΦ > 0 menurut ringkasanProyek dan tak melebihi ΔΦ maksimum probe; kapasitas awal setempat ikut tersimpan", () => {
  const ctx = buatKonteks(dunia), s = scn();
  const us = usulkanDariSkenario(ctx, s, { n: 40, tahun: 2027, templat: LAYANAN });
  for (const tid of LAYANAN) {
    const u = us.find(x => x.templatId === tid)!;
    const p = usulanKeProject(u);
    const r = ringkasanProyek(ctx, { ...s, proyek: [p] }, p.id, { sampel: 40, sampelTemplat: 40 })!;
    const a = r.ringkasanKeputusan.akses!;
    assert.ok(a.dTerlayani > 0, `${tid}: ΔΦ ${a.dTerlayani}`);
    assert.ok(a.dTerlayani <= u.setempat!.deltaPhiMaks + 1e-6, `${tid}: ΔΦ ${a.dTerlayani} ≤ maksimum ${u.setempat!.deltaPhiMaks}`);
    assert.deepEqual(p.umum!.kapasitasAwalSetempat, u.setempat!.kapasitasAwalSetempat);
  }
});

test("kapasitas awal setempat diturunkan dari fasilitas dunia (bukan tipikal templat) dan mengubah titik sempit/ukuran usulan", () => {
  const t = cariTemplat("rumah_sakit")!;
  const a = kapasitasAwalDariFasilitas(t, 36_000, 0.8), b = kapasitasAwalDariFasilitas(t, 72_000, 0.8);
  assert.equal(a.tempat_tidur, 36_000 / 0.8);
  for (const h of t.tahap) assert.ok(Math.abs(b[h.id] - 2 * a[h.id]) < 1e-9, "linear terhadap kapasitas fasilitas");
  // dunia mini padat: desa yang menjadi tapak fasilitas kesehatan (jarak 0 ≤ RADIUS_TAPAK_KM) berpenduduk terbesar ⇒ diusulkan dan info setempat memuat id fasilitas dan kapasitas awal; kapasitas fasilitas ×3 mengubah kapasitas awal dan ukuran.
  // (Fasilitas sejauh 3–5 km TIDAK lagi menjadi dasar kapasitas awal: lihat uji berikutnya.)
  const w0 = duniaMini(); const desaFasilitas = new Set(w0.facilities.filter(f => f.family === "kesehatan").map(f => f.zoneId));
  const padat = (k: number): World => ({ ...w0, zones: w0.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * (desaFasilitas.has(z.id) ? 80 : 40) })), facilities: w0.facilities.map(f => f.family === "kesehatan" ? { ...f, kapasitas: f.kapasitas * k } : f) });
  const hasil = (k: number) => usulkanDariSkenario(buatKonteks(padat(k)), { proyek: [], anggaranTahunanRpMiliar: 300, moda: "motor", tahunAwal: 2026, horizon: 12 }, { n: 40, tahun: 2027, templat: ["rumah_sakit"] });
  const x = hasil(1), y = hasil(3);
  assert.ok(x.length > 0 && y.length > 0);
  // urutan peringkat bukan bagian uji ini: ambil usulan pertama yang menempel pada fasilitas dunia
  const ux = x.find(u => u.setempat?.fasilitasId != null && u.setempat.kapasitasAwalSetempat);
  assert.ok(ux, "ada usulan yang menempel pada fasilitas dunia");
  const ix = ux.setempat!, iy = y.find(u => u.setempat!.zoneId === ix.zoneId)?.setempat ?? y[0].setempat!;
  assert.ok(ix.fasilitasId !== null && ix.kapasitasAwalSetempat);
  assert.equal(ix.kapasitasAwalSetempat!.tempat_tidur, ix.kapasitasFasilitasKeluarga! / ix.faktorKapasitasKeluarga);
  assert.ok(iy.kapasitasFasilitasKeluarga! > ix.kapasitasFasilitasKeluarga! || iy.zoneId !== ix.zoneId);
  assert.ok(ux.alasan.join(" ").includes(ix.fasilitasId!), "alasan menyebut fasilitas sumber kapasitas awal");
  // hanya {world}: perilaku lama (tanpa setempat)
  const lama = usulkanDariSkenario({ world: padat(1) }, { proyek: [], anggaranTahunanRpMiliar: 300, tahunAwal: 2026, horizon: 12 }, { n: 40, tahun: 2027, templat: ["rumah_sakit"] });
  assert.ok(lama.every(u => u.setempat === undefined));
});

test("fasilitas sekeluarga hanya menempel bila SATU TAPAK (≤ RADIUS_TAPAK_KM); yang 3–5 km hanya konteks, tidak dilebur, dan kapasitas awalnya tak dipinjam", () => {
  const w0 = duniaMini(), w: World = { ...w0, zones: w0.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * 40 })) };
  const ctx = buatKonteks(w), t = cariTemplat("rumah_sakit")!, pen = penyediaSetempat(ctx, { proyek: [], moda: "motor" }, 2027);
  const zona = (id: string) => w.zones.find(z => z.id === id)!;
  const tapak = pen(t, zona("33.24.01.2001"))!; // kes-1 tepat di titik desa
  assert.equal(tapak.fasilitasId, "kes-1"); assert.ok(tapak.jarakFasilitasKm! <= RADIUS_TAPAK_KM); assert.ok(tapak.kapasitasAwalSetempat && tapak.kapasitasFasilitasKeluarga === 9000);
  assert.equal(tapak.fasilitasTerdekatId, "kes-1");
  const jauh = pen(t, zona("33.24.01.2002"))!; // kes-1 sekitar 3,3 km: di dalam 5 km tetapi di luar radius tapak
  assert.equal(jauh.fasilitasId, null); assert.equal(jauh.jarakFasilitasKm, null); assert.equal(jauh.kapasitasAwalSetempat, undefined); assert.equal(jauh.kapasitasFasilitasKeluarga, null);
  assert.equal(jauh.fasilitasTerdekatId, "kes-1"); assert.ok(jauh.jarakTerdekatKm! > RADIUS_TAPAK_KM && jauh.jarakTerdekatKm! <= RADIUS_TEMPEL_KM, `${jauh.jarakTerdekatKm}`);
  const sepi = pen(t, zona("33.24.01.2003"))!; // tak ada fasilitas kesehatan dalam 5 km
  assert.equal(sepi.fasilitasId, null); assert.equal(sepi.fasilitasTerdekatId, null); assert.equal(sepi.jarakTerdekatKm, null);
  // kalimat usulan mengikuti aturan yang sama (tanpa klaim "tempel ke fasilitas ≤ 5 km")
  const us = usulkanDariSkenario(buatKonteks(w), { proyek: [], anggaranTahunanRpMiliar: 300, moda: "motor", tahunAwal: 2026, horizon: 12 }, { n: 40, tahun: 2027, templat: ["rumah_sakit"] });
  const baru = us.filter(u => u.setempat && u.setempat.fasilitasId === null);
  assert.ok(baru.length > 0 && baru.some(u => u.setempat!.fasilitasTerdekatId !== null), "ada usulan di desa tanpa fasilitas satu tapak yang masih punya fasilitas terdekat ≤ 5 km");
  for (const u of baru) {
    const teks = u.alasan.join(" ");
    assert.ok(teks.includes("Tidak ada fasilitas sekeluarga satu tapak"), "usulan fasilitas baru menyebut tidak ada fasilitas satu tapak");
    if (u.setempat!.fasilitasTerdekatId !== null) assert.ok(teks.includes(u.setempat!.fasilitasTerdekatId) && teks.includes("tidak dilebur"), "fasilitas terdekat disebut sebagai konteks");
    else assert.ok(teks.includes("tak ada fasilitas sekeluarga dalam 5 km"));
    assert.ok(!teks.includes("Kapasitas awal setempat dari fasilitas"), "kapasitas awal tidak dipinjam dari fasilitas yang tak satu tapak");
  }
});
