"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { FAMILIES, type Facility, type Family, type Project, type ProjectKind, type Scenario } from "./mesin/jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "./mesin/parameter.ts";
import { cekProyek, manfaat, manfaatGabungan, tahunEvaluasi, type Konteks, type SaranTapak } from "./mesin/simulasi.ts";
import { JENIS_LABEL, idAngka, nf0, nf1, nf2, nf4, rp } from "./format.ts";
import { pesanTolak, saranAnggaranDariCek, type HasilPasang } from "./bantu.ts";
import { KolomAngka } from "./kolom-angka.tsx";
import { PanelKatalog } from "./panel-katalog.tsx";
import { metrikLokasi } from "./panel-keputusan.tsx";
import "./panel-tambahan.css";

interface Props {
  ctx: Konteks; scn: Scenario; draft: Project;
  fasilitasDekat: Facility[];
  menempatkan: boolean;
  onUbah: (bagian: Partial<Project>) => void;
  onTempatkan: () => void;
  onPasang: () => void;
  onAlternatif: (label: "A" | "B") => void;
  onBatal: () => void;
  cariTapak: (d: Project) => SaranTapak[];
  /** memasang proyek jenis "logistik" (katalog infrastruktur) langsung ke skenario; tanpa ini tombol Pasang pada katalog nonaktif. Mengembalikan hasil (diterima/ditolak beserta alasan dan saran). */
  onPasangUmum?: (p: Project) => HasilPasang;
  /** menaikkan anggaran tahunan (Rp miliar); dipakai tombol "Naikkan anggaran ke Rp X" pada saran penolakan */
  onAturAnggaran?: (miliar: number) => void;
  /** pengumuman tunggal ruang simulasi (untuk pembaca layar); katalog memakainya untuk penolakan pemasangan */
  umumkan?: (teks: string) => void;
}

const KIND: ProjectKind[] = ["bangun", "kapasitas", "jam", "rute"];

export function biayaBawaan(d: Pick<Project, "jenis" | "family" | "kapasitas" | "jamTambah">): number {
  const p = FAMILY_PARAMS[d.family];
  if (d.jenis === "bangun" || d.jenis === "kapasitas") return Math.max(0.1, +(d.kapasitas * p.biayaPerUnitRpJuta / 1000).toFixed(2));
  if (d.jenis === "jam") return Math.max(0.1, +(0.4 * (d.jamTambah ?? 2)).toFixed(2));
  return 3;
}

export function PanelProyek({ ctx, scn, draft, fasilitasDekat, menempatkan, onUbah, onTempatkan, onPasang, onAlternatif, onBatal, cariTapak, onPasangUmum, onAturAnggaran, umumkan }: Props) {
  const [saran, setSaran] = useState<SaranTapak[] | null>(null);
  const [bukaSaran, setBukaSaran] = useState(true);
  const [semuaSaran, setSemuaSaran] = useState(false);
  // "belum diketahui": pengguna sengaja memperbandingkan tanpa angka relokasi (dihitung 0 KK, ditandai asumsi)
  const [tanpaRelokasi, setTanpaRelokasi] = useState(false);
  // saran dihitung untuk jenis, keluarga, kapasitas, tahun mulai, dan lama bangun tertentu: basi bila salah satunya berubah
  useEffect(() => { setSaran(null); setSemuaSaran(false); }, [draft.jenis, draft.family, draft.kapasitas, draft.mulai, draft.tahunBangun]);
  const [mencari, setMencari] = useState(false);
  const tahunEval = tahunEvaluasi(ctx, scn, [...scn.proyek, draft]);
  const [katalog, setKatalog] = useState(false);
  const cek = useMemo(() => cekProyek(ctx, scn, draft), [ctx, scn, draft]);
  // saran anggaran: bila penolakan karena anggaran, satu tombol menaikkannya; setelah muat, fokus pindah ke Pasang proyek (tombol saran hilang, fokus tidak boleh jatuh ke halaman)
  const saranAnggaran = cek.ok ? undefined : saranAnggaranDariCek(cek);
  const tombolPasang = useRef<HTMLButtonElement>(null);
  const [pindahFokus, setPindahFokus] = useState(false);
  useEffect(() => {
    if (!pindahFokus) return;
    if (cek.ok) { setPindahFokus(false); tombolPasang.current?.focus(); return; }
    const t = setTimeout(() => setPindahFokus(false), 2500);
    return () => clearTimeout(t);
  }, [pindahFokus, cek.ok]);
  const m = useMemo(() => {
    if (draft.jenis === "bangun" || draft.jenis === "rute") if (draft.lon === undefined || draft.lat === undefined) return null;
    if ((draft.jenis === "kapasitas" || draft.jenis === "jam") && !draft.fasilitasId) return null;
    try { return manfaat(ctx, scn.moda, [...scn.proyek, draft], scn.proyek, draft.family, tahunEval); } catch { return null; }
  }, [ctx, scn, draft, tahunEval]);
  // rute berlaku untuk SEMUA keluarga layanan: ringkasan lintas keluarga (ΔΦ dijumlah; menit dan kesenjangan rata-rata terboboti kebutuhan)
  const mg = useMemo(() => {
    if (draft.jenis !== "rute" || draft.lon === undefined || draft.lat === undefined) return null;
    try { return manfaatGabungan(ctx, scn.moda, [...scn.proyek, draft], scn.proyek, tahunEval); } catch { return null; }
  }, [ctx, scn, draft, tahunEval]);
  const L = Math.max(1, draft.tahunBangun), l = ASSUMPTIONS.lokal;
  const tahunKonstruksi = draft.biayaRpMiliar / L;
  const rantai = [
    { k: "Belanja konstruksi", v: tahunKonstruksi, ket: `${rp(draft.biayaRpMiliar)} ÷ ${L} tahun` },
    { k: "Kontrak ke penyedia lokal", v: tahunKonstruksi * l.kontrak, ket: `× ${l.kontrak}` },
    { k: "Pesanan ke pemasok lokal", v: tahunKonstruksi * l.kontrak * l.pemasok, ket: `× ${l.pemasok}` },
    { k: "Upah", v: tahunKonstruksi * l.kontrak * l.pemasok * l.upah, ket: `× ${l.upah}` },
    { k: "Belanja keluarga di desa", v: tahunKonstruksi * l.kontrak * l.pemasok * l.upah * l.belanja, ket: `× ${l.belanja}` },
  ];
  const tapak = draft.jenis === "bangun";
  const butuhFasilitas = draft.jenis === "kapasitas" || draft.jenis === "jam";
  const jalankanSaran = () => {
    setMencari(true);
    setTimeout(() => {
      const hasil = cariTapak(draft);
      setSaran(hasil); setBukaSaran(true); setMencari(false);
    }, 30);
  };

  const unit = draft.jenis === "bangun" || draft.jenis === "kapasitas";
  const tampilM = draft.jenis === "rute" && mg ? mg : m;
  const ringkasM = tampilM ? [
    { k: draft.jenis === "rute" && mg ? "Warga-layanan" : "Warga terlayani", v: `${tampilM.dTerlayani >= 0 ? "+" : ""}${nf0.format(tampilM.dTerlayani)}`, naik: tampilM.dTerlayani >= 0 },
    { k: "Waktu tempuh", v: Math.abs(tampilM.dMenit) < 0.05 ? "tidak berubah" : `${tampilM.dMenit >= 0 ? "−" : "+"}${nf2.format(Math.abs(tampilM.dMenit))} mnt`, naik: tampilM.dMenit >= 0 },
    { k: "Kesenjangan", v: Math.abs(tampilM.dGapPp) < 0.05 ? "tidak berubah" : `${tampilM.dGapPp >= 0 ? "−" : "+"}${nf2.format(Math.abs(tampilM.dGapPp))} poin persentase`, naik: tampilM.dGapPp >= 0 },
  ] : [];
  const gantiJenis = (jenis: ProjectKind) => {
    setKatalog(false);
    const bag: Partial<Project> = { jenis, kapasitas: jenis === "rute" || jenis === "jam" ? 0 : FAMILY_PARAMS[draft.family].kapasitasProyek };
    if (jenis === "jam") bag.jamTambah = 2;
    if (jenis === "rute") { bag.kelokanBaru = 1.1; bag.radiusKm = 5; }
    onUbah({ ...bag, biayaRpMiliar: biayaBawaan({ jenis, family: draft.family, kapasitas: bag.kapasitas ?? 0, jamTambah: bag.jamTambah }) });
  };
  const relBelum = draft.relocatedHouseholds === undefined;
  const pilihDiketahui = () => { if (tanpaRelokasi) { setTanpaRelokasi(false); onUbah({ relocatedHouseholds: undefined }); } };
  const pilihTanpa = () => { setTanpaRelokasi(true); onUbah({ relocatedHouseholds: 0 }); };
  const koordinat = draft.lon !== undefined && draft.lat !== undefined ? `${nf4.format(draft.lat)}; ${nf4.format(draft.lon)}` : "belum dipilih";
  const saranTampil = saran ? (semuaSaran ? saran : saran.slice(0, 3)) : [];

  if (katalog) {
    return <div className="rs-proyek rsc-proyek" role="group" aria-label="Rancang proyek" data-testid="panel-proyek" data-mode="katalog">
      <header>
        <h2>Rancang proyek</h2>
        <button type="button" className="rs-ikon" aria-label="Batalkan rancangan" onClick={onBatal}><X size={16} aria-hidden="true" /></button>
      </header>
      <label>Jenis
        <select value="katalog" onChange={e => gantiJenis(e.target.value as ProjectKind)} data-testid="pilih-jenis">
          {KIND.map(k => <option key={k} value={k}>{JENIS_LABEL[k]}</option>)}<option value="katalog">Katalog infrastruktur</option>
        </select>
      </label>
      <PanelKatalog ctx={ctx} scn={scn} lon={draft.lon} lat={draft.lat} menempatkan={menempatkan} onTempatkan={onTempatkan} onPasang={onPasangUmum} onAturAnggaran={onAturAnggaran} umumkan={umumkan} cek={p => cekProyek(ctx, scn, p)} onLokasi={(lon, lat) => onUbah({ lon, lat })} />
    </div>;
  }

  return <form className="rs-proyek rsc-proyek" aria-label="Rancang proyek" data-testid="panel-proyek" onSubmit={e => { e.preventDefault(); if (cek.ok) onPasang(); }}>
    <header>
      <h2>Rancang proyek</h2>
      <button type="button" className="rs-ikon" aria-label="Batalkan rancangan" onClick={onBatal}><X size={16} aria-hidden="true" /></button>
    </header>

    <div className="rs-baris rsc-baris2 rsc-jk">
      <label>Jenis
        <select value={katalog ? "katalog" : draft.jenis} onChange={e => {
          if (e.target.value === "katalog") { setKatalog(true); return; }
          gantiJenis(e.target.value as ProjectKind);
        }}>{KIND.map(k => <option key={k} value={k}>{JENIS_LABEL[k]}</option>)}<option value="katalog">Katalog infrastruktur</option></select>
      </label>
      <label>Layanan
        <select value={draft.family} onChange={e => {
          const family = e.target.value as Family;
          const kap = draft.jenis === "bangun" || draft.jenis === "kapasitas" ? FAMILY_PARAMS[family].kapasitasProyek : draft.kapasitas;
          onUbah({ family, kapasitas: kap, fasilitasId: undefined, biayaRpMiliar: biayaBawaan({ ...draft, family, kapasitas: kap }) });
        }}>{FAMILIES.map(f => <option key={f} value={f}>{FAMILY_PARAMS[f].label}</option>)}</select>
      </label>
    </div>

    {(tapak || draft.jenis === "rute") && <div className="rs-lokasi rsc-lokasi">
      <span className="rsc-koord">Lokasi (lintang; bujur): <b>{koordinat}</b></span>
      <div className="rsc-tombol2">
        <button type="button" aria-pressed={menempatkan} aria-describedby="rsc-bantu-lokasi" onClick={onTempatkan}>{menempatkan ? "Klik titik pada peta…" : "Pilih titik di peta"}</button>
        {tapak && <button type="button" onClick={() => { if (!mencari) jalankanSaran(); }} aria-disabled={mencari}><Search size={14} aria-hidden="true" /> {mencari ? "Menghitung…" : "Cari tapak terbaik"}</button>}
      </div>
      <span id="rsc-bantu-lokasi" className="rs-sr">Tanpa penunjuk atau layar sentuh: pilih desa lewat tabel di bawah peta, lalu tekan Pasang proyek di sini; atau tekan Cari tapak terbaik dan pilih salah satu saran. Tombol Pilih titik di peta memerlukan penunjuk.</span>
    </div>}
    {saran && <section className="rsc-saran" aria-label="Tapak yang disarankan" data-testid="saran-tapak">
      <button type="button" className="rsc-saran-judul" aria-expanded={bukaSaran} onClick={() => setBukaSaran(b => !b)}>
        <ChevronDown size={14} className={bukaSaran ? "rsc-chev buka" : "rsc-chev"} aria-hidden="true" /> Tapak yang disarankan ({saran.length})
      </button>
      {bukaSaran && <>
        <ol className="rs-saran" aria-label="Daftar tapak yang disarankan">
          {saranTampil.map(sr => <li key={sr.zoneId}>
            <button type="button" onClick={() => { onUbah({ lon: sr.lon, lat: sr.lat }); setBukaSaran(false); }}>
              <span>{sr.nama}</span><b>+{nf0.format(sr.dTerlayani)} warga</b>
              <small>−{nf1.format(sr.dMenit)} mnt · kesenjangan −{nf1.format(sr.dGapPp)} poin persentase{sr.zonaBaru > 0 ? ` · +${nf0.format(sr.zonaBaru)} desa baru terjangkau` : ""}{sr.dTerlayaniTertinggal > 0 ? ` · +${nf0.format(sr.dTerlayaniTertinggal)} warga tertinggal` : ""}{sr.setaraDenganTerbaik && sr !== saran?.[0] ? " · setara dengan terbaik" : ""}</small>
            </button>
          </li>)}
        </ol>
        {saran.length > 3 && <button type="button" className="rsc-lagi" onClick={() => setSemuaSaran(v => !v)}>{semuaSaran ? "Tampilkan 3 teratas" : `Tampilkan semua ${saran.length}`}</button>}
        <p className="rs-ok rsc-urutan"><small>Diurutkan menurut tambahan warga terlayani (selisih sampai 1% dianggap setara), lalu warga tertinggal yang terlayani, lalu jumlah desa baru terjangkau, lalu penurunan waktu tempuh, lalu penduduk desa. Saran dipilih berurutan dengan jarak minimal 2 km antarsaran.</small></p>
      </>}
    </section>}

    {butuhFasilitas && <label>Fasilitas yang diubah
      <select value={draft.fasilitasId ?? ""} onChange={e => onUbah({ fasilitasId: e.target.value || undefined })}>
        <option value="">— pilih —</option>
        {fasilitasDekat.map(f => <option key={f.id} value={f.id}>{f.nama} (kap. {nf0.format(f.kapasitas)})</option>)}
      </select>
    </label>}

    <div className="rs-baris rsc-baris2">
      {unit && <label>{draft.jenis === "bangun" ? "Kapasitas" : "Tambahan kapasitas"} ({FAMILY_PARAMS[draft.family].satuan})
        <KolomAngka min={1} step="any" value={draft.kapasitas} nolKosong onKosong={() => onUbah({ kapasitas: 0 })} onUbah={kap => {
          // biaya ikut berubah hanya bila pengguna belum mengubahnya sendiri dari nilai bawaan (jangan menimpa angka yang diketik)
          const otomatis = Math.abs(draft.biayaRpMiliar - biayaBawaan(draft)) < 1e-6;
          onUbah({ kapasitas: kap, ...(otomatis ? { biayaRpMiliar: biayaBawaan({ ...draft, kapasitas: kap }) } : {}) });
        }} />
      </label>}
      {draft.jenis === "jam" && <label>Tambahan jam buka per hari
        <KolomAngka min={0.5} step={0.5} value={draft.jamTambah} onKosong={() => onUbah({ jamTambah: 0 })} onUbah={j => {
          const otomatis = Math.abs(draft.biayaRpMiliar - biayaBawaan(draft)) < 1e-6;
          onUbah({ jamTambah: j, ...(otomatis ? { biayaRpMiliar: biayaBawaan({ ...draft, jamTambah: j }) } : {}) });
        }} />
      </label>}
      {draft.jenis === "rute" && <>
        <label>Kelokan baru (1 = lurus)
          <KolomAngka min={1} max={ASSUMPTIONS.kelokan} step={0.05} value={draft.kelokanBaru} onUbah={v => onUbah({ kelokanBaru: v })} />
        </label>
        <label>Radius (km)
          <KolomAngka min={1} step={1} value={draft.radiusKm} onUbah={v => onUbah({ radiusKm: v })} />
        </label>
      </>}
      <label>Biaya total (Rp miliar)
        <KolomAngka min={0.1} step="any" value={draft.biayaRpMiliar} nolKosong onKosong={() => onUbah({ biayaRpMiliar: 0 })} onUbah={v => onUbah({ biayaRpMiliar: v })} />
      </label>
      <label>Tahun mulai
        <select value={draft.mulai} onChange={e => onUbah({ mulai: Number(e.target.value) })}>
          {Array.from({ length: scn.horizon }, (_, i) => scn.tahunAwal + i).map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>
      <label>Lama bangun (tahun)
        <KolomAngka min={1} max={5} step={1} bulat value={draft.tahunBangun} onUbah={v => onUbah({ tahunBangun: v })} />
      </label>
      {(draft.jenis === "kapasitas" || draft.jenis === "jam") && <label>Kapasitas tertutup saat bangun (%)
        <KolomAngka min={0} max={1} skala={100} step={5} value={draft.penutupan ?? 0} onUbah={v => onUbah({ penutupan: v })} />
      </label>}
    </div>

    <fieldset className="rsc-relokasi" data-testid="blok-relokasi">
      <legend>Relokasi (KK yang harus pindah)</legend>
      <div className="rsc-rel-isi">
        <label className="rsc-pilih"><input type="radio" name="rsc-rel-mode" checked={!tanpaRelokasi} onChange={pilihDiketahui} /><span>Sudah diketahui</span></label>
        <label htmlFor="rsc-rel" className="rs-sr">Rumah tangga direlokasi (KK)</label>
        <KolomAngka id="rsc-rel" min={0} step={1} bulat value={draft.relocatedHouseholds} placeholder="isi angka, 0 bila tidak ada" disabled={tanpaRelokasi} aria-describedby="rsc-bantu-relokasi"
          onKosong={() => onUbah({ relocatedHouseholds: undefined })} onUbah={v => { setTanpaRelokasi(false); onUbah({ relocatedHouseholds: v }); }} />
      </div>
      <label className="rsc-pilih"><input type="radio" name="rsc-rel-mode" checked={tanpaRelokasi} onChange={pilihTanpa} /><span>Belum diketahui</span></label>
      <p id="rsc-bantu-relokasi" className={relBelum ? "rsc-hint rsc-hint-awas" : "rsc-hint"} data-testid="bantu-relokasi">
        {relBelum ? "Kosong: A/B jadi “Perlu ditelaah”. Isi angkanya, atau pilih “Belum diketahui”."
          : tanpaRelokasi ? "Dihitung 0 KK sebagai asumsi agar A/B bisa dibandingkan; relokasi tidak ikut menentukan pilihan. Jangan dipakai bila tapak berpenduduk."
          : (draft.relocatedHouseholds ?? 0) > 0 ? `${nf0.format(draft.relocatedHouseholds!)} KK: pada A/B, relokasi lebih sedikit didahulukan bila manfaat setara.`
          : "0 KK: tidak ada rumah tangga yang dipindahkan."}
      </p>
    </fieldset>

    {tampilM && metrikLokasi(tampilM).length > 0 && <details className="rsc-detail rsc-lokasi-metrik" data-testid="metrik-lokasi"><summary>Pemerataan dan pemakaian ({metrikLokasi(tampilM).length})</summary><dl>{metrikLokasi(tampilM).map(x => <div key={x.k}><dt>{x.k}</dt><dd>{x.v}</dd></div>)}</dl></details>}

    {(m && ((draft.jenis === "rute" && mg) || (m.zonaHilang ?? 0) > 0 || (m.zonaBaru ?? 0) > 0 || draft.biayaRpMiliar > 0)) && <section className="rsc-rincian" aria-label="Rincian dampak tambahan">
      <dl>
        {(m.zonaBaru ?? 0) > 0 && <div><dt>Desa baru terjangkau</dt><dd className="naik">+{nf0.format(m.zonaBaru!)}</dd></div>}
        {(m.zonaHilang ?? 0) > 0 && <div><dt>Desa kehilangan layanan</dt><dd className="turun">−{nf0.format(m.zonaHilang!)}</dd></div>}
        <div><dt>Warga terlayani per Rp miliar</dt><dd>{draft.biayaRpMiliar > 0 ? nf1.format(m.dTerlayani / draft.biayaRpMiliar) : "—"}</dd></div>
      </dl>
      {draft.jenis === "rute" && mg && <p className="rs-ok" data-testid="rute-gabungan">Perbaikan rute berlaku untuk semua {nf0.format(mg.keluarga.length)} jenis layanan. Pratinjau di bawah menjumlahkan warga-layanan (satu warga yang terlayani di dua jenis layanan dihitung dua kali); waktu tempuh dan kesenjangan adalah rata-rata terboboti kebutuhan. Untuk {FAMILY_PARAMS[draft.family].label.toLowerCase()} saja: {m ? `${m.dTerlayani >= 0 ? "+" : ""}${nf0.format(m.dTerlayani)} warga, ${m.dMenit >= 0 ? "−" : "+"}${nf2.format(Math.abs(m.dMenit))} mnt.` : "—"}</p>}
      {(m.zonaHilang ?? 0) > 0 && <p className="rs-peringatan" role="note">{nf0.format(m.zonaHilang!)} desa kehilangan seluruh layanan; waktu tempuh rata-rata tidak memuat desa itu, jadi perhatikan angka warga terlayani.</p>}
    </section>}

    <details className="rsc-detail rsc-rantai">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Lihat rantai belanja lokal per tahun konstruksi</summary>
      <ol className="rs-chain">{rantai.map(r => <li key={r.k}><span>{r.k}</span><b>{rp(r.v)}</b><small>{r.ket}</small></li>)}</ol>
      <p className="rs-ok">Kesempatan kerja ± {nf1.format(tahunKonstruksi * ASSUMPTIONS.tahunOrangPerMiliar)} tahun-orang per tahun konstruksi. Semua pengali berstatus asumsi.</p>
    </details>

    {!cek.ok && cek.pelanggaran.length > 1 && <details className="rsc-detail rsc-rincian-tolak">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Rincian {cek.pelanggaran.length} tahun yang melampaui anggaran</summary>
      <ul className="rsc-daftar">{cek.pelanggaran.map(v => <li key={v.tahun}>{v.tahun}: butuh {rp(v.terpakai)}, batas {rp(v.batas)}, lebih {rp(v.selisih)}.</li>)}</ul>
    </details>}

    <details className="rsc-detail rsc-bantuan">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Memilih lokasi tanpa penunjuk (keyboard)</summary>
      <p>Pilih desa lewat tabel di bawah peta, atau tekan <b>Cari tapak terbaik</b> lalu pilih salah satu saran. Tombol <b>Pilih titik di peta</b> memerlukan penunjuk (mouse atau sentuhan); peta sendiri tidak punya kolom koordinat.</p>
    </details>
    <div className="rsc-ab">
      <span>Bandingkan rancangan ini dengan yang lain:</span>
      <div className="rsc-tombol2">
        <button type="button" onClick={() => onAlternatif("A")} disabled={!m}>Simpan sebagai A</button>
        <button type="button" onClick={() => onAlternatif("B")} disabled={!m}>Simpan sebagai B</button>
      </div>
    </div>

    <div className="rs-aksi-proyek rsc-bawah" data-testid="aksi-proyek">
      <section className={cek.ok ? "rs-pratinjau rsc-pratinjau" : "rs-pratinjau rsc-pratinjau rs-redup rsc-pratinjau-tolak"} aria-label="Pratinjau dampak sebelum dipasang" data-testid="pratinjau-dampak" data-dapat-dipasang={cek.ok ? "ya" : "tidak"}>
        {!cek.ok && <p className="rsc-prat-judul" data-testid="judul-pratinjau">Pratinjau — belum dapat dipasang (ilustrasi saja)</p>}
        {tampilM ? <dl>{ringkasM.map(x => <div key={x.k}><dt>{x.k}</dt><dd className={x.naik ? "naik" : "turun"}>{x.v}</dd></div>)}</dl>
          : <p className="rs-ok">Lengkapi lokasi atau fasilitas untuk melihat dampak.</p>}
      </section>
      {!cek.ok && <div className="rsc-tolak-ringkas">
        <p className="rsc-pesan-tolak" id="rsc-pesan-tolak" role={cek.pelanggaran.length > 0 ? "alert" : undefined} data-testid="ringkas-tolak">{pesanTolak(cek)}</p>
        {cek.pelanggaran[0]?.saranMulai != null && <button type="button" onClick={() => onUbah({ mulai: cek.pelanggaran[0].saranMulai as number })}>Geser mulai ke {cek.pelanggaran[0].saranMulai}</button>}
        {saranAnggaran !== undefined && onAturAnggaran && <button type="button" data-testid="naikkan-anggaran-form" onClick={() => { setPindahFokus(true); onAturAnggaran(saranAnggaran); }}>Naikkan anggaran ke {rp(saranAnggaran)}</button>}
      </div>}
      <div className="rsc-pasang">
        <button type="submit" ref={tombolPasang} className="rs-primer" disabled={!cek.ok} aria-describedby={cek.ok ? undefined : "rsc-pesan-tolak"}><Check size={16} aria-hidden="true" /> Pasang proyek</button>
        {cek.ok && <small data-testid="judul-pratinjau">Dibanding tanpa proyek, {tahunEval} (asumsi)</small>}
      </div>
    </div>
  </form>;
}
