import { notFound } from "next/navigation";

// Modul Atlas lain (peta, ekonomi, manusia, dst.) tidak dilayani Sandbox ini. Tampilkan halaman 404 yang memakai kerangka Atlas, bukan 404 polos.
export default function ModulAtlasTidakAda() {
  notFound();
}
