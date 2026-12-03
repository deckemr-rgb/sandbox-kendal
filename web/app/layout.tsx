import type { Metadata } from "next";
import type { ReactNode } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import "./kabupaten/dashboard.css";

export const metadata: Metadata = {
  title: "Sandbox Kendal · Analisis Investasi",
  description: "Dashboard Pemda untuk simulasi investasi dan dampak wilayah Kabupaten Kendal.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
