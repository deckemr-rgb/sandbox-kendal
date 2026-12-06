import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../atlas-shell/atlas-sandbox-shell";
import { SimulatorWorkspace } from "./workspace";
import "../../kondisi/kendal.css";
import "./simulasi.css";

export const metadata: Metadata = {
  title: "Simulasi · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Tempatkan model proyek di peta Kendal dan bandingkan dampak ekonomi proyek atau kebijakan.",
};

export default function SimulatorPage() {
  return <AtlasSandboxShell><SimulatorWorkspace/></AtlasSandboxShell>;
}
