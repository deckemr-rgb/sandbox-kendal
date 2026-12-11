import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../../atlas-shell/atlas-sandbox-shell";
import { HousingWorkspace } from "./workspace";

export const metadata: Metadata = {
  title: "Pemeriksaan hunian · Diagnosis Kendal",
  description: "Daftar periksa kelayakan calon hunian pengganti dan urutan calon layak.",
};

export default function HousingPage() {
  return <AtlasSandboxShell active="simulasi/diagnosis/hunian"><HousingWorkspace /></AtlasSandboxShell>;
}
