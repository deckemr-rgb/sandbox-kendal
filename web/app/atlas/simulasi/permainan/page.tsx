import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { RuangSimulasi } from "./ruang-simulasi";
import "../../../kondisi/kendal.css";
import "../simulasi.css";

export const metadata: Metadata = {
  title: "Ruang simulasi · Sandbox Kendal",
  description: "Permainan sebab-akibat tata ruang Kendal: pilih desa di peta, pasang proyek dengan anggaran tahunan, lihat status quo berubah.",
};

export default function PermainanPage() {
  return <AtlasSandboxShell><RuangSimulasi/></AtlasSandboxShell>;
}
