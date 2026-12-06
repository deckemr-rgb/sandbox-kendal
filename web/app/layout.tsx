
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import "./kabupaten/dashboard.css";

export const metadata: Metadata = {
  title: "Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Peta kondisi Kabupaten Kendal, data wilayah, dan simulasi Program Pengembangan Pelabuhan Kendal.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
