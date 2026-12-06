import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../atlas-shell/atlas-sandbox-shell";
import { Calculator } from "./calculator";
import "./calculator.css";

export const metadata: Metadata = {
  title: "Kalkulator Makro · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Hitung dan bandingkan PDRB, tenaga kerja, harga, kurs, dan indikator ekonomi Kabupaten Kendal.",
};

export default function MacroCalculatorPage() {
  return <AtlasSandboxShell active="kalkulator-makro"><Calculator /></AtlasSandboxShell>;
}
