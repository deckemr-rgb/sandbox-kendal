import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { SheetList } from "./sheet-list";
import "../sistem2.css";

export const metadata: Metadata = {
  title: "Lembar pertimbangan · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Susun dan telaah lembar pertimbangan untuk usulan proyek di Kendal.",
};

export default function SheetListPage() {
  return <AtlasSandboxShell active="simulasi/lembar"><SheetList /></AtlasSandboxShell>;
}
