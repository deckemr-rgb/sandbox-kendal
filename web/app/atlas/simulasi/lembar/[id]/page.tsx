import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../../atlas-shell/atlas-sandbox-shell";
import { SheetView } from "../sheet-view";
import "../../sistem2.css";

export const metadata: Metadata = {
  title: "Lembar pertimbangan · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Status, dasar status, opsi, pihak terdampak, dan tindak lanjut sebuah usulan.",
};

export default async function SheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AtlasSandboxShell active="simulasi/lembar"><SheetView sheetId={decodeURIComponent(id)} /></AtlasSandboxShell>;
}
