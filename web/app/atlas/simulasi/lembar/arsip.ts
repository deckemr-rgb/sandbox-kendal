// Salinan lembar di peramban ini: dipakai untuk daftar dan sebagai cadangan bila layanan
// belum dapat mengembalikan lembar lewat GET. Tidak memuat data selain respons API.
import type { Review, Sheet } from "../sistem2";

const LIST = "sandbox-kendal:lembar";
const one = (id: string) => LIST + ":" + id;
type Entry = { sheet: Sheet; reviews: Review[]; saved_at: string };

export function readEntry(id: string): Entry | null {
  try { const raw = localStorage.getItem(one(id)); return raw ? JSON.parse(raw) as Entry : null; } catch { return null; }
}
export function saveEntry(sheet: Sheet, reviews?: Review[]) {
  try {
    const prior = readEntry(sheet.sheet_id);
    localStorage.setItem(one(sheet.sheet_id), JSON.stringify({ sheet, reviews: reviews ?? prior?.reviews ?? [], saved_at: new Date().toISOString() }));
    const ids = listIds();
    if (!ids.includes(sheet.sheet_id)) localStorage.setItem(LIST, JSON.stringify([sheet.sheet_id, ...ids]));
  } catch { /* penyimpanan penuh atau dinonaktifkan: lembar tetap tampil dari layanan */ }
}
export function listIds(): string[] {
  try { const v = JSON.parse(localStorage.getItem(LIST) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function listEntries(): Entry[] {
  return listIds().map(readEntry).filter((e): e is Entry => e !== null);
}
