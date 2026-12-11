import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { DataWorkspace } from "./workspace";

export const metadata: Metadata = {
  title: "Data dan cakupan · Diagnosis wilayah Kendal",
  description: "Katalog 12 keluarga layanan, matriks cakupan data dan registri fasilitas Kabupaten Kendal.",
};

export default function DataPage() {
  return <AtlasSandboxShell active="simulasi/data"><DataWorkspace /></AtlasSandboxShell>;
}
