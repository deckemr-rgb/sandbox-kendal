import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { DiagnosisWorkspace } from "./workspace";

export const metadata: Metadata = {
  title: "Diagnosis dan prioritas · Kendal",
  description: "Peta dan tabel kesenjangan layanan, penyebab, daftar prioritas dan pilihan intervensi.",
};

export default function DiagnosisPage() {
  return <AtlasSandboxShell active="simulasi/diagnosis"><DiagnosisWorkspace /></AtlasSandboxShell>;
}
