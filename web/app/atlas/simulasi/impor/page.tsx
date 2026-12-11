import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { ImportWorkspace } from "./import-workspace";
import "../sistem2.css";

export const metadata: Metadata = {
  title: "Impor proposal · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Unggah proposal, periksa kutipan dan halaman asal, lalu konfirmasi nilai satu per satu.",
};

export default function ImportPage() {
  return <AtlasSandboxShell active="simulasi/impor"><ImportWorkspace /></AtlasSandboxShell>;
}
