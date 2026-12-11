import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../../../atlas-shell/atlas-sandbox-shell";
import { SiteWorkspace } from "./workspace";

export const metadata: Metadata = {
  title: "Perbandingan tapak · Diagnosis Kendal",
  description: "Perbandingan tapak A dan B dengan toleransi, hasil preferensi dan alasannya.",
};

export default function SitePage() {
  return <AtlasSandboxShell active="simulasi/diagnosis/tapak"><SiteWorkspace /></AtlasSandboxShell>;
}
