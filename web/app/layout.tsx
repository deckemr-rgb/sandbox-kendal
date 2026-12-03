import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./styles.css";

export const metadata: Metadata = {
  title: "Sandbox Kendal · Analisis Investasi",
  description: "Ruang simulasi Program Pengembangan Pelabuhan Kabupaten Kendal.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
