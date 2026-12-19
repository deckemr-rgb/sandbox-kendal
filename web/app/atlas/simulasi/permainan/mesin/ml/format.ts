// Format angka untuk teks yang tampil ke pengguna (kartu model, alasan promosi, peringatan): koma desimal gaya Indonesia, tanpa nol di belakang koma.
// Tanpa dependensi pada Intl agar byte keluaran identik di semua mesin.

/** 0.95 → "0,95"; 2 → "2"; 0.03 → "0,03"; maksimum `desimal` desimal (bawaan 6), nol di belakang dibuang. */
export function angkaId(x: number, desimal = 6): string {
  if (!Number.isFinite(x)) return String(x);
  return String(+x.toFixed(desimal)).replace(".", ",");
}

/** [0.5, 2] → "0,5; 2" */
export function daftarId(xs: ReadonlyArray<number>, desimal = 6): string { return xs.map(v => angkaId(v, desimal)).join("; "); }

/** Teks yang memuat pola angka berkoma-titik (mis. "0.95", "[0.75; 0.85]") yang seharusnya berkoma desimal. Dipakai uji dan pemeriksaan kartu. */
export const POLA_TITIK_DESIMAL = /(?<![\w.])\d+\.\d+(?![\w.])/;
