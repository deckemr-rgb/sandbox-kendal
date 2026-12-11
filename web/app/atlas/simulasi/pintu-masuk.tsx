import { Database, ClipboardCheck, Home, Scale } from "lucide-react";
import "./diagnosis/v4.css";

const ENTRIES = [
  { href: "/atlas/simulasi/data", title: "Data dan cakupan", text: "Katalog 12 keluarga layanan, matriks cakupan dan registri fasilitas. Sel kosong menyebut alasannya.", icon: Database },
  { href: "/atlas/simulasi/diagnosis", title: "Diagnosis dan prioritas", text: "Peta dan tabel kesenjangan, penyebab, daftar prioritas dan pilihan intervensi.", icon: ClipboardCheck },
  { href: "/atlas/simulasi/diagnosis/tapak", title: "Perbandingan tapak", text: "Tapak A dan B berdampingan dengan toleransi, hasil preferensi dan alasannya.", icon: Scale },
  { href: "/atlas/simulasi/diagnosis/hunian", title: "Pemeriksaan hunian", text: "Daftar periksa calon hunian pengganti; calon yang gagal tidak berlabel layak.", icon: Home },
] as const;

// Kartu pintu masuk Diagnosis wilayah; disisipkan koordinator ke page.tsx simulasi.
export function PintuMasukDiagnosis() {
  return (
    <section className="k4-root" aria-labelledby="pintu-diagnosis-h" data-testid="pintu-diagnosis">
      <h2 id="pintu-diagnosis-h">Diagnosis wilayah</h2>
      <nav aria-label="Halaman diagnosis wilayah" className="k4-entry">
        {ENTRIES.map(({ href, title, text, icon: Icon }) => (
          <a key={href} href={href}><strong><Icon size={16} aria-hidden="true" /> {title}</strong><span>{text}</span></a>
        ))}
      </nav>
    </section>
  );
}
