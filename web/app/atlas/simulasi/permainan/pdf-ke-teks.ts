// Pembaca PDF di peramban: teks per halaman lewat pdf.js; halaman tanpa lapisan teks (hasil pindai) dibaca dengan OCR Tesseract.js.
// Berkas TIDAK dikirim ke mana pun: pustaka dan data bahasa dilayani dari origin sendiri (public/vendor/ocr, disalin oleh scripts/salin-aset-ocr.mjs) dan dimuat
// hanya saat dipakai. Teks hasil bacaan hanya dikembalikan sebagai string (dicari polanya oleh mesin/baca-dokumen.ts), tidak pernah dijadikan HTML.
import type { HalamanDokumen } from "./mesin/baca-dokumen.ts";

export type GalatPdf = "terlalu_besar" | "terlalu_banyak_halaman" | "bukan_pdf" | "terenkripsi" | "rusak" | "dibatalkan" | "tanpa_teks";
export class PdfGalat extends Error {
  kode: GalatPdf;
  constructor(kode: GalatPdf, pesan?: string) { super(pesan ?? PESAN_GALAT[kode]); this.name = "PdfGalat"; this.kode = kode; }
}
export const BATAS_BYTE = 25 * 1024 * 1024, BATAS_HALAMAN = 60, BATAS_HALAMAN_OCR = 20, AMBANG_TEKS = 25, SKALA_OCR = 2, BATAS_SISI_KANVAS = 4000;
export const PESAN_GALAT: Record<GalatPdf, string> = {
  terlalu_besar: "Berkas lebih dari 25 MB. Unggah ringkasan atau bagian rencananya saja.",
  terlalu_banyak_halaman: "Dokumen lebih dari 60 halaman. Unggah bagian yang memuat rencana, biaya, dan jadwal.",
  bukan_pdf: "Berkas ini bukan PDF. Pilih berkas berekstensi .pdf.",
  terenkripsi: "PDF dilindungi kata sandi. Simpan salinan tanpa kata sandi, lalu unggah lagi.",
  rusak: "PDF tidak dapat dibaca (rusak atau bukan PDF yang valid).",
  dibatalkan: "Pembacaan dibatalkan.",
  tanpa_teks: "Tidak ada teks yang terbaca dari PDF ini, bahkan dengan OCR. Isi formulir secara manual.",
};

export interface OpsiBacaPdf {
  sinyal?: AbortSignal;
  padaKemajuan?: (k: { tahap: "membaca" | "ocr"; halaman: number; total: number }) => void;
  /** catatan untuk pengguna (mis. halaman yang tidak di-OCR karena melebihi batas) */ padaCatatan?: (teks: string) => void;
}

// ---- tipe minimal pustaka yang dimuat dinamis (modul dilayani dari /vendor/ocr, bukan digabung bundler) --------------------------------------
interface PdfHalaman {
  getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>;
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas: HTMLCanvasElement }): { promise: Promise<void> };
  cleanup(): void;
}
interface PdfDokumen { numPages: number; getPage(n: number): Promise<PdfHalaman> }
interface PustakaPdf {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: { data: Uint8Array; isEvalSupported?: boolean; wasmUrl?: string }): { promise: Promise<PdfDokumen>; destroy(): Promise<void> };
}
interface PekerjaOcr { recognize(gambar: HTMLCanvasElement): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> }
interface PustakaOcr { createWorker(bahasa: string[], oem: number, o: Record<string, unknown>): Promise<PekerjaOcr> }

const DASAR = "/vendor/ocr";
let janjiPdf: Promise<PustakaPdf> | null = null;
function muatPdfJs(): Promise<PustakaPdf> {
  if (!janjiPdf) {
    const url = new URL(`${DASAR}/pdf.min.mjs`, window.location.origin).href;
    janjiPdf = import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url).then((m: PustakaPdf) => {
      m.GlobalWorkerOptions.workerSrc = new URL(`${DASAR}/pdf.worker.min.mjs`, window.location.origin).href;
      return m;
    }).catch(e => { janjiPdf = null; throw e; });
  }
  return janjiPdf;
}
async function buatPekerjaOcr(): Promise<PekerjaOcr> {
  const url = new URL(`${DASAR}/tesseract.esm.min.js`, window.location.origin).href;
  const modul = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url) as { default: PustakaOcr };
  const o = window.location.origin;
  return modul.default.createWorker(["ind", "eng"], 1, { workerPath: `${o}${DASAR}/worker.min.js`, corePath: `${o}${DASAR}/core`, langPath: `${o}${DASAR}/lang`, gzip: true, workerBlobURL: true });
}

const hurufBermakna = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
const rapat = (s: string) => s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const batalkan = (s?: AbortSignal) => { if (s?.aborted) throw new PdfGalat("dibatalkan"); };

export async function bacaPdf(berkas: File, o: OpsiBacaPdf = {}): Promise<HalamanDokumen[]> {
  if (berkas.size > BATAS_BYTE) throw new PdfGalat("terlalu_besar");
  const data = new Uint8Array(await berkas.arrayBuffer());
  const kepala = new TextDecoder("latin1").decode(data.subarray(0, 1024));
  if (!kepala.includes("%PDF-")) throw new PdfGalat("bukan_pdf");
  batalkan(o.sinyal);

  let pustaka: PustakaPdf;
  try { pustaka = await muatPdfJs(); } catch { throw new PdfGalat("rusak", "Pembaca PDF tidak dapat dimuat. Muat ulang halaman, lalu coba lagi."); }
  const tugas = pustaka.getDocument({ data, isEvalSupported: false, wasmUrl: `${window.location.origin}${DASAR}/wasm/` }); // dekoder JBIG2/JPX/ICC dilayani dari origin sendiri
  let dok: PdfDokumen;
  try { dok = await tugas.promise; }
  catch (e) { await tugas.destroy().catch(() => undefined); throw new PdfGalat((e as { name?: string })?.name === "PasswordException" ? "terenkripsi" : "rusak"); }

  let pekerja: PekerjaOcr | null = null;
  try {
    if (dok.numPages < 1) throw new PdfGalat("rusak");
    if (dok.numPages > BATAS_HALAMAN) throw new PdfGalat("terlalu_banyak_halaman");
    const halaman: HalamanDokumen[] = [];
    let ocrDipakai = 0, ocrDilewati = 0;
    for (let n = 1; n <= dok.numPages; n++) {
      batalkan(o.sinyal);
      o.padaKemajuan?.({ tahap: "membaca", halaman: n, total: dok.numPages });
      const hal = await dok.getPage(n);
      const isi = await hal.getTextContent();
      const teks = rapat(isi.items.map(i => (i.str ?? "") + (i.hasEOL ? "\n" : " ")).join(""));
      if (hurufBermakna(teks) >= AMBANG_TEKS) { halaman.push({ nomor: n, teks, dariOcr: false }); hal.cleanup(); continue; }
      if (ocrDipakai >= BATAS_HALAMAN_OCR) { ocrDilewati++; hal.cleanup(); continue; }
      ocrDipakai++;
      o.padaKemajuan?.({ tahap: "ocr", halaman: n, total: dok.numPages });
      const dasarVp = hal.getViewport({ scale: 1 });
      const vp = hal.getViewport({ scale: Math.max(0.5, Math.min(SKALA_OCR, BATAS_SISI_KANVAS / Math.max(dasarVp.width, dasarVp.height, 1))) }); // halaman sangat besar (A0) tidak membuat kanvas ratusan MP
      const kanvas = document.createElement("canvas");
      kanvas.width = Math.ceil(vp.width); kanvas.height = Math.ceil(vp.height);
      const ctx = kanvas.getContext("2d");
      if (!ctx) { o.padaCatatan?.(`Halaman ${n} tidak dapat digambar untuk OCR; dilewati.`); hal.cleanup(); continue; }
      await hal.render({ canvasContext: ctx, viewport: vp, canvas: kanvas }).promise;
      batalkan(o.sinyal);
      try {
        pekerja ??= await buatPekerjaOcr();
        const r = await pekerja.recognize(kanvas);
        const t = rapat(r.data.text);
        if (hurufBermakna(t) > 0) halaman.push({ nomor: n, teks: t, dariOcr: true });
      } catch (e) {
        if (e instanceof PdfGalat) throw e;
        o.padaCatatan?.(`OCR halaman ${n} gagal; halaman dilewati.`);
      }
      kanvas.width = 0; kanvas.height = 0;
      hal.cleanup();
    }
    if (ocrDilewati) o.padaCatatan?.(`${ocrDilewati} halaman tanpa teks tidak dibaca karena OCR dibatasi ${BATAS_HALAMAN_OCR} halaman.`);
    if (!halaman.some(h => hurufBermakna(h.teks) >= AMBANG_TEKS)) throw new PdfGalat("tanpa_teks");
    return halaman;
  } finally {
    await pekerja?.terminate().catch(() => undefined);
    await tugas.destroy().catch(() => undefined);
  }
}
