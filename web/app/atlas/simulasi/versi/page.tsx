import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { VersionWorkspace } from "./version-workspace";
import "../sistem2.css";

export const metadata: Metadata = {
  title: "Versi tapak · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Bandingkan versi tapak, baca legenda tinggi bangunan, dan telusuri asal setiap angka.",
};

export default function VersionPage() {
  return <AtlasSandboxShell active="simulasi/versi"><VersionWorkspace /></AtlasSandboxShell>;
}
