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
      <h2 id="pintu-diagnosis-h">Dua cara memakai Sandbox Kendal</h2>
      <p className="k4-lead"><strong>Sistem 1, Diagnosis wilayah:</strong> mulai dari kebutuhan layanan. Lihat data fasilitas, kesenjangan antarzona, prioritas dan pilihan intervensi. <strong>Sistem 2, Simulasi proyek:</strong> mulai dari sebuah usulan. Gunakan peta dan panel skenario di bawah, <a href="/atlas/simulasi/portofolio">portofolio pembangunan</a> dan <a href="/atlas/simulasi/lembar">lembar pertimbangan</a> untuk melihat dampaknya.</p>
      <h3>Sistem 1 · Diagnosis wilayah</h3>
      <nav aria-label="Halaman diagnosis wilayah" className="k4-entry">
        {ENTRIES.map(({ href, title, text, icon: Icon }) => (
          <a key={href} href={href}><strong><Icon size={16} aria-hidden="true" /> {title}</strong><span>{text}</span></a>
        ))}
      </nav>
    </section>
  );
}
