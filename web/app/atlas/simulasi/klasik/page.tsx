import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { SimulatorWorkspace } from "../workspace";
import { RuangPeta } from "../ruang-peta";
import "../../../kondisi/kendal.css";
import "../simulasi.css";
import "../peta-proyek-gaya.css";

export const metadata: Metadata = {
  title: "Simulasi klasik · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Petakan usulan di Kendal dan lihat proyeksi dampaknya pada PDRB, pekerjaan, UMKM, dan pendapatan rumah tangga.",
};

// Tampilan utama Simulasi kini ruang simulasi permainan (/atlas/simulasi/permainan).
// Halaman ini mempertahankan simulator peta proyek yang lama, termasuk makro Pelabuhan Kendal dan ID run untuk lembar pertimbangan.
export default function SimulatorKlasikPage() {
  return <AtlasSandboxShell active="simulasi/klasik"><RuangPeta/><div id="simulasi-proyek"><SimulatorWorkspace/></div></AtlasSandboxShell>;
}
