import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../atlas-shell/atlas-sandbox-shell";
import { PortfolioWorkspace } from "./workspace";
import "./portfolio.css";

export const metadata: Metadata = {
  title: "Portofolio pembangunan · Kabupaten Kendal",
  description: "Simulasikan proyek, fasilitas bersama, dan dampaknya pada ekonomi Kabupaten Kendal.",
};

export default function PortfolioPage() {
  return <AtlasSandboxShell active="simulasi/portofolio"><PortfolioWorkspace /></AtlasSandboxShell>;
}
