import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { FlowWorkspace } from "./flow-workspace";
import "../sistem2.css";

export const metadata: Metadata = {
  title: "Aliran dampak · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Ikuti aliran uang proyek: pengadaan dan penggunaan layanan, tahap demi tahap.",
};

export default function FlowPage() {
  return <AtlasSandboxShell><FlowWorkspace /></AtlasSandboxShell>;
}
