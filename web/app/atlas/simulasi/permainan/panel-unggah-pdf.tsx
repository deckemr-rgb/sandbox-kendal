"use client";
// Unggah PDF rencana proyek → LEMBAR TINJAUAN → "Terapkan ke formulir". PDF dibaca di peramban (pdf-ke-teks.ts), nilai dicari oleh mesin/baca-dokumen.ts.
// Tiap nilai memperlihatkan halaman dan kutipan asal; nilai dari OCR atau berkeyakinan "mungkin" TIDAK tercentang sendiri. Komponen ini tidak memasang proyek:
// pemasangan tetap lewat formulir katalog (kirim() di panel-katalog.tsx).
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { FileUp, X } from "lucide-react";
import { bacaDokumen, cariUkuran, type HalamanDokumen, type Temuan } from "./mesin/baca-dokumen.ts";
import { PdfGalat, PESAN_GALAT, bacaPdf } from "./pdf-ke-teks.ts";
import "./panel-unggah-pdf.css";

export type KunciDokumen = "jenis" | "biaya" | "mulai" | "durasi" | "ukuran" | "desa";
/** Asal tiap nilai yang diterapkan: halaman dokumen dan apakah dari OCR / berkeyakinan "mungkin" (agar jejaknya tidak hilang setelah formulir terisi). */
export interface AsalNilai { halaman: number; dariOcr: boolean; keyakinan: "pasti" | "mungkin" }
export interface TerapanDokumen { jenis?: string; biayaMiliar?: number; tahunMulai?: number; durasiTahun?: number; besaran?: number; lonLat?: { lon: number; lat: number }; namaBerkas: string; asal: Partial<Record<KunciDokumen, AsalNilai>> }
export interface AksiRingkas { satuanBesaran: string; besaranMin: number; besaranMaks: number }
interface ZonaUnggah { id: string; nama: string; kecamatan: string; lon: number; lat: number }
interface TemplatRingkas { id: string; label: string }
type Kunci = KunciDokumen;
const URUT: Kunci[] = ["jenis", "biaya", "mulai", "durasi", "ukuran", "desa"];
const LABEL: Record<Kunci, string> = { jenis: "Jenis proyek", biaya: "Biaya (Rp miliar)", mulai: "Tahun mulai", durasi: "Lama konstruksi (tahun)", ukuran: "Ukuran", desa: "Lokasi (desa)" };

const nf = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
/** Peringatan batas formulir untuk satu nilai (null bila wajar). Searah dengan galatFormKatalog: biaya > 0, mulai dalam horizon, lama bangun 1–6 tahun, besaran dalam batas aksi. */
function galatBatas(k: Kunci, nilai: string, aksi: AksiRingkas | undefined, tahunAwal: number, tahunAkhir: number): string | null {
  const n = angka(nilai);
  if (n === null) return null;
  if (k === "biaya" && !(n > 0)) return "Biaya harus lebih dari Rp0.";
  if (k === "mulai" && !(Number.isInteger(n) && n >= tahunAwal && n <= tahunAkhir)) return `Di luar horizon skenario (${tahunAwal}–${tahunAkhir}).`;
  if (k === "durasi" && !(Number.isInteger(n) && n >= 1 && n <= 6)) return "Di luar batas formulir (lama bangun 1–6 tahun).";
  if (k === "ukuran" && aksi && !(n >= aksi.besaranMin - 1e-9 && n <= aksi.besaranMaks + 1e-9)) return `Di luar batas formulir (${nf.format(aksi.besaranMin)}–${nf.format(aksi.besaranMaks)} ${aksi.satuanBesaran}).`;
  return null;
}
const potong = (s: string, n = 170) => (s.length > n ? `${s.slice(0, n)}…` : s);
const angka = (s: string): number | null => { const n = Number(s.replace(",", ".")); return s.trim() !== "" && Number.isFinite(n) ? n : null; };

export function PanelUnggahPdf({ zona, templat, aksiUntuk, tahunAwal, tahunAkhir, onTerapkan, umumkan }: {
  zona: readonly ZonaUnggah[];
  templat: readonly TemplatRingkas[];
  /** aksi (satuan dan batas besaran) yang akan berlaku bila jenis tertentu dipilih: untuk mencari ukuran di dokumen dan menandai nilai di luar batas */ aksiUntuk: (jenisId: string) => AksiRingkas | undefined;
  /** horizon skenario: tahun mulai di luar rentang ini ditandai */ tahunAwal: number; tahunAkhir: number;
  onTerapkan: (t: TerapanDokumen) => void;
  umumkan?: (teks: string) => void;
}) {
  const id = useId();
  const [status, setStatus] = useState<"diam" | "membaca" | "tinjau" | "galat">("diam");
  const [kemajuan, setKemajuan] = useState<string>("");
  const [galat, setGalat] = useState<string | null>(null);
  const [catatan, setCatatan] = useState<string[]>([]);
  const [nama, setNama] = useState("");
  const [halaman, setHalaman] = useState<HalamanDokumen[]>([]);
  const [isian, setIsian] = useState<Record<Kunci, string>>({ jenis: "", biaya: "", mulai: "", durasi: "", ukuran: "", desa: "" });
  const [pakai, setPakai] = useState<Record<Kunci, boolean>>({ jenis: false, biaya: false, mulai: false, durasi: false, ukuran: false, desa: false });
  const batal = useRef<AbortController | null>(null);
  const urutan = useRef(0);
  const masukan = useRef<HTMLInputElement>(null);
  useEffect(() => () => { batal.current?.abort(); }, []);

  const kandidat = useMemo(() => bacaDokumen(halaman, zona), [halaman, zona]);
  const jenisPilih = isian.jenis;
  const aksiPilih = jenisPilih ? aksiUntuk(jenisPilih) : undefined;
  const satuan = aksiPilih?.satuanBesaran;
  const ukuran = useMemo(() => (satuan ? cariUkuran(halaman, satuan) : undefined), [halaman, satuan]);
  const temuan: Record<Kunci, Temuan<unknown> | undefined> = { jenis: kandidat.jenis, biaya: kandidat.biayaMiliar, mulai: kandidat.tahunMulai, durasi: kandidat.durasiTahun, ukuran, desa: kandidat.desa };
  const zonaDari = (z: string) => zona.find(x => x.id === z);

  // ukuran mengikuti jenis terpilih: setiap jenis berganti, nilai ukuran diisi ulang dari dokumen (atau dikosongkan)
  useEffect(() => {
    if (status !== "tinjau") return;
    setIsian(s => ({ ...s, ukuran: ukuran ? String(ukuran.nilai.nilai) : "" }));
    setPakai(p => ({ ...p, ukuran: Boolean(ukuran && ukuran.keyakinan === "pasti" && !ukuran.dariOcr && !galatBatas("ukuran", String(ukuran.nilai.nilai), aksiPilih, tahunAwal, tahunAkhir)) }));
  }, [ukuran, status, aksiPilih, tahunAwal, tahunAkhir]);

  const mulaiBaca = async (berkas: File) => {
    batal.current?.abort();
    const ac = new AbortController(); batal.current = ac;
    const nomor = ++urutan.current;
    setStatus("membaca"); setGalat(null); setCatatan([]); setNama(berkas.name); setKemajuan("Membaca PDF…");
    umumkan?.(`Membaca ${berkas.name}.`);
    const cat: string[] = [];
    try {
      const h = await bacaPdf(berkas, {
        sinyal: ac.signal,
        padaKemajuan: k => { if (nomor === urutan.current) setKemajuan(k.tahap === "ocr" ? `Halaman ${k.halaman} dari ${k.total} tanpa teks: dibaca dengan OCR (butuh beberapa detik)…` : `Membaca halaman ${k.halaman} dari ${k.total}…`); },
        padaCatatan: t => { cat.push(t); },
      });
      if (nomor !== urutan.current) return; // unggahan yang lebih baru sudah menggantikan
      const k = bacaDokumen(h, zona);
      const jenis = k.jenis?.nilai ?? "";
      const sat = jenis ? aksiUntuk(jenis)?.satuanBesaran : undefined;
      const uk = sat ? cariUkuran(h, sat) : undefined;
      const t: Record<Kunci, Temuan<unknown> | undefined> = { jenis: k.jenis, biaya: k.biayaMiliar, mulai: k.tahunMulai, durasi: k.durasiTahun, ukuran: uk, desa: k.desa };
      setHalaman(h);
      setIsian({ jenis, biaya: k.biayaMiliar ? String(+k.biayaMiliar.nilai.toPrecision(8)) : "", mulai: k.tahunMulai ? String(k.tahunMulai.nilai) : "", durasi: k.durasiTahun ? String(k.durasiTahun.nilai) : "", ukuran: uk ? String(uk.nilai.nilai) : "", desa: k.desa?.nilai.length === 1 ? k.desa.nilai[0] : "" }); // beberapa desa kembar: pengguna memilih sendiri
      const nilaiAwal: Record<Kunci, string> = { jenis, biaya: k.biayaMiliar ? String(+k.biayaMiliar.nilai.toPrecision(8)) : "", mulai: k.tahunMulai ? String(k.tahunMulai.nilai) : "", durasi: k.durasiTahun ? String(k.durasiTahun.nilai) : "", ukuran: uk ? String(uk.nilai.nilai) : "", desa: k.desa?.nilai.length === 1 ? k.desa.nilai[0] : "" };
      const aksiAwal = jenis ? aksiUntuk(jenis) : undefined;
      setPakai(Object.fromEntries(URUT.map(u => [u, Boolean(t[u] && t[u]!.keyakinan === "pasti" && !t[u]!.dariOcr && nilaiAwal[u] !== "" && !galatBatas(u, nilaiAwal[u], aksiAwal, tahunAwal, tahunAkhir))])) as Record<Kunci, boolean>);
      setCatatan([...cat, ...k.peringatan]);
      setStatus("tinjau");
      umumkan?.(`PDF dibaca: ${URUT.filter(u => t[u]).length} nilai ditemukan. Periksa lembar tinjauan sebelum menerapkan.`);
    } catch (e) {
      if (nomor !== urutan.current) return;
      if (!(e instanceof PdfGalat)) console.error("Pembacaan PDF gagal:", e);
      const kode = e instanceof PdfGalat ? e.kode : "rusak";
      if (kode === "dibatalkan") { setStatus("diam"); return; }
      const pesan = e instanceof PdfGalat ? e.message : PESAN_GALAT.rusak;
      setGalat(pesan); setStatus("galat"); umumkan?.(pesan);
    } finally {
      if (batal.current === ac) batal.current = null;
    }
  };
  const batalkan = () => { urutan.current++; batal.current?.abort(); batal.current = null; setStatus("diam"); setKemajuan(""); masukan.current?.focus(); umumkan?.("Pembacaan PDF dibatalkan."); };
  const tutup = () => { urutan.current++; setStatus("diam"); setHalaman([]); setGalat(null); masukan.current?.focus(); };

  const terapkan = () => {
    const t: TerapanDokumen = { namaBerkas: nama, asal: {} };
    const catat = (k: Kunci) => { const x = temuan[k]; t.asal[k] = x ? { halaman: x.halaman, dariOcr: x.dariOcr, keyakinan: x.keyakinan } : { halaman: 0, dariOcr: false, keyakinan: "mungkin" }; };
    if (pakai.jenis && isian.jenis) { t.jenis = isian.jenis; catat("jenis"); }
    if (pakai.biaya) { const n = angka(isian.biaya); if (n !== null && n > 0) { t.biayaMiliar = n; catat("biaya"); } }
    if (pakai.mulai) { const n = angka(isian.mulai); if (n !== null) { t.tahunMulai = Math.round(n); catat("mulai"); } }
    if (pakai.durasi) { const n = angka(isian.durasi); if (n !== null && n >= 1) { t.durasiTahun = Math.round(n); catat("durasi"); } }
    if (pakai.ukuran && pakai.jenis && isian.jenis) { const n = angka(isian.ukuran); if (n !== null && n > 0) { t.besaran = n; catat("ukuran"); } } // ukuran hanya berarti bersama jenis yang dipakai (satuannya ditentukan jenis)
    if (pakai.desa) { const z = zonaDari(isian.desa); if (z) { t.lonLat = { lon: z.lon, lat: z.lat }; catat("desa"); } }
    onTerapkan(t);
    setStatus("diam"); setHalaman([]); masukan.current?.focus();
  };
  const dipakai = (u: Kunci) => pakai[u] && isian[u] !== "" && (u !== "ukuran" || pakai.jenis);
  const adaDipakai = URUT.some(dipakai);

  const baris = (k: Kunci, kontrol: ReactNode) => {
    const t = temuan[k];
    const idK = `${id}-${k}`;
    const batas = galatBatas(k, isian[k], aksiPilih, tahunAwal, tahunAkhir);
    const butuhJenis = k === "ukuran" && !pakai.jenis;
    return <li key={k} className="rsu-baris" data-testid={`baris-pdf-${k}`} data-ada={t ? "ya" : "tidak"}>
      <div className="rsu-judul">
        <input type="checkbox" id={`${idK}-pakai`} checked={pakai[k] && !butuhJenis} disabled={(!t && isian[k] === "") || butuhJenis} aria-describedby={`${idK}-asal`} onChange={e => setPakai(p => ({ ...p, [k]: e.target.checked }))} data-testid={`pakai-pdf-${k}`} />
        <label htmlFor={`${idK}-pakai`}><b>{LABEL[k]}</b></label>
      </div>
      {kontrol}
      {batas && <p className="rsu-batas" data-testid={`batas-pdf-${k}`}>⚠ {batas} Nilai ini tidak tercentang sendiri.</p>}
      {butuhJenis && t && <p className="rsu-batas" data-testid={`butuh-jenis-pdf-${k}`}>Ukuran baru dipakai bersama jenis proyek; centang "Jenis proyek" dulu.</p>}
      {t ? <p id={`${idK}-asal`} className="rsu-asal" data-testid={`asal-pdf-${k}`}>
        <span className="rsu-lencana" data-ocr={t.dariOcr ? "ya" : "tidak"}>{t.dariOcr ? "dari OCR (perlu dicek)" : "dari teks PDF"}</span>
        {t.keyakinan === "mungkin" && <span className="rsu-lencana" data-yakin="mungkin">mungkin</span>}
        {" "}hal. {t.halaman}: <q>{potong(t.kutipan)}</q> · status: diestimasi dari dokumen
      </p> : <p id={`${idK}-asal`} className="rsu-asal rsu-kosong" data-testid={`asal-pdf-${k}`}>belum ada di dokumen; formulir memakai asumsi templat{k === "desa" ? " dan lokasi dari peta" : ""}.</p>}
    </li>;
  };

  return <section className="rsu" data-testid="unggah-pdf-panel" aria-label="Unggah PDF rencana proyek">
    <div className="rsu-kepala">
      <label htmlFor={`${id}-berkas`} className="rsu-label"><FileUp size={14} aria-hidden="true" /> Unggah PDF rencana proyek</label>
      <input ref={masukan} id={`${id}-berkas`} className="rsu-berkas" type="file" accept="application/pdf,.pdf" data-testid="unggah-pdf" aria-describedby={`${id}-bantu`}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void mulaiBaca(f); }} />
      <small id={`${id}-bantu`} className="rsu-bantu">Dibaca di peramban ini saja (tidak dikirim ke mana pun). PDF hasil pindai dibaca dengan OCR; hasilnya selalu Anda periksa dulu. Maksimal 25 MB, 60 halaman.</small>
    </div>
    {status === "membaca" && <div className="rsu-proses" data-testid="pdf-membaca"><span>{kemajuan}</span> <button type="button" onClick={batalkan} data-testid="batal-pdf"><X size={13} aria-hidden="true" /> Batal</button></div>}
    {status === "galat" && galat && <p className="rsu-galat" data-testid="galat-pdf">{galat}</p>}
    {status === "tinjau" && <div className="rsu-lembar" data-testid="lembar-pdf" role="group" aria-label={`Lembar tinjauan ${nama}`}>
      <h4>Lembar tinjauan: {nama}</h4>
      <p className="rsu-kecil">Centang nilai yang akan dipakai. Nilai dari OCR atau yang masih "mungkin" tidak tercentang sendiri. Tidak ada proyek yang dipasang sampai Anda menekan Pasang di formulir.</p>
      {catatan.length > 0 && <ul className="rsu-peringatan" data-testid="peringatan-pdf">{catatan.map(c => <li key={c}>{c}</li>)}</ul>}
      <ul className="rsu-daftar">
        {baris("jenis", <select value={isian.jenis} onChange={e => { setIsian(s => ({ ...s, jenis: e.target.value })); setPakai(p => ({ ...p, jenis: e.target.value !== "" })); }} aria-label={LABEL.jenis} data-testid="isi-pdf-jenis">
          <option value="">(tidak diubah)</option>{templat.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select>)}
        {baris("biaya", <input type="number" inputMode="decimal" min={0} step="any" value={isian.biaya} onChange={e => setIsian(s => ({ ...s, biaya: e.target.value }))} aria-label={LABEL.biaya} data-testid="isi-pdf-biaya" />)}
        {baris("mulai", <input type="number" inputMode="numeric" step={1} value={isian.mulai} onChange={e => setIsian(s => ({ ...s, mulai: e.target.value }))} aria-label={LABEL.mulai} data-testid="isi-pdf-mulai" />)}
        {baris("durasi", <input type="number" inputMode="numeric" min={1} step={1} value={isian.durasi} onChange={e => setIsian(s => ({ ...s, durasi: e.target.value }))} aria-label={LABEL.durasi} data-testid="isi-pdf-durasi" />)}
        {baris("ukuran", <div className="rsu-ukuran"><input type="number" inputMode="decimal" min={0} step="any" value={isian.ukuran} onChange={e => setIsian(s => ({ ...s, ukuran: e.target.value }))} aria-label={`${LABEL.ukuran}${satuan ? ` (${satuan})` : ""}`} data-testid="isi-pdf-ukuran" /> <span>{ukuran?.nilai.satuan ?? satuan ?? ""}</span></div>)}
        {baris("desa", <select value={isian.desa} onChange={e => { setIsian(s => ({ ...s, desa: e.target.value })); setPakai(p => ({ ...p, desa: e.target.value !== "" })); }} aria-label={LABEL.desa} data-testid="isi-pdf-desa">
          <option value="">(pilih lokasi di peta)</option>
          {(kandidat.desa?.nilai ?? []).map(z => { const d = zonaDari(z); return d ? <option key={z} value={z}>{d.nama}, Kec. {d.kecamatan}</option> : null; })}</select>)}
      </ul>
      <div className="rsu-aksi">
        <button type="button" className="rs-primer" onClick={terapkan} aria-disabled={adaDipakai ? undefined : true} disabled={!adaDipakai} data-testid="terapkan-pdf">Terapkan ke formulir</button>
        <button type="button" onClick={tutup} data-testid="tutup-pdf">Tutup</button>
      </div>
    </div>}
  </section>;
}
