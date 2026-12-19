import { notFound } from "next/navigation";
import { HalamanUji } from "./halaman-uji";

// Halaman uji komponen panel (dampak turunan, ringkasan keputusan) dengan data contoh. Hanya untuk pengembangan dan uji UI; 404 di produksi.
export const metadata = { title: "Uji panel · Sandbox Kendal", robots: { index: false, follow: false } };

export default function UjiPanelPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <HalamanUji />;
}
