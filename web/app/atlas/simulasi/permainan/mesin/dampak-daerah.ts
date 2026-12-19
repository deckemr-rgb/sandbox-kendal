// Penyalur "Dampak bagi daerah" menurut jenis proyek (koordinator, 10:20). Jenis tanpa model dampak mengembalikan null; UI menampilkan "belum tersedia untuk jenis ini" (jujur, bukan angka karangan).
import type { Scenario } from "./jenis.ts";
import type { Konteks } from "./simulasi.ts";
import type { DampakDaerah } from "./saran-dampak-tipe.ts";
import { dampakDaerahPelabuhan } from "./dampak-daerah-pelabuhan.ts";
import { dampakDaerahKomersial } from "./dampak-daerah-komersial.ts";
import { dampakDaerahUmum, TEMPLAT_DAMPAK_UMUM } from "./dampak-daerah-umum.ts";

export function dampakDaerah(ctx: Konteks, scn: Scenario, proyekId: string): DampakDaerah | null {
  const p = scn.proyek.find(x => x.id === proyekId);
  const templatId = p?.umum?.templatId ?? null;
  if (templatId === "pelabuhan") return dampakDaerahPelabuhan(ctx, scn, proyekId);
  if (templatId === "pasar_rakyat" || templatId === "pusat_perbelanjaan") return dampakDaerahKomersial(ctx, scn, proyekId);
  // templat lain (kawasan industri, bandara, rumah sakit, dst.): hanya yang dinyatakan siap oleh modulnya (agen G); sisanya null → UI menulis "belum tersedia untuk jenis ini"
  if (templatId && TEMPLAT_DAMPAK_UMUM.includes(templatId)) return dampakDaerahUmum(ctx, scn, proyekId);
  return null;
}
