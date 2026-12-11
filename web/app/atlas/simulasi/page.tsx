import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../atlas-shell/atlas-sandbox-shell";
import { SimulatorWorkspace } from "./workspace";
import { RuangPeta } from "./ruang-peta";
import "../../kondisi/kendal.css";
import "./simulasi.css";
import "./peta-proyek-gaya.css";

export const metadata: Metadata = {
  title: "Simulasi · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Petakan usulan di Kendal dan lihat proyeksi dampaknya pada PDRB, pekerjaan, UMKM, dan pendapatan rumah tangga.",
};

export default function SimulatorPage() {
  return <AtlasSandboxShell><RuangPeta/><div id="simulasi-proyek"><SimulatorWorkspace/></div></AtlasSandboxShell>;
}
