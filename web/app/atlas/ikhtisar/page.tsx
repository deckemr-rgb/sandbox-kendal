import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../atlas-shell/atlas-sandbox-shell";
import { KondisiKendal } from "../../kondisi/overview";
import { AngkaKunci } from "./angka-kunci";
import "../../kondisi/kendal.css";

export const metadata: Metadata = {
  title: "Ikhtisar · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Kondisi Kabupaten Kendal secara ringkas dan pintu masuk ke simulasi proyek.",
};

export default function IkhtisarPage() {
  return <AtlasSandboxShell active="ikhtisar"><KondisiKendal sisipan={<AngkaKunci/>}/></AtlasSandboxShell>;
}
