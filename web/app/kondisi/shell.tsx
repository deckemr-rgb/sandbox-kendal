
import { Anchor, Archive, ArrowUpRight, Building2, Layers, MapPinned, Waves } from "lucide-react";
import type { ReactNode } from "react";
import "./kendal.css";

export function KendalShell({area, children}: {area: "kondisi" | "pelabuhan" | "katalog"; children: ReactNode}) {
  return <div className="kd-shell">
    <a className="kd-skip" href="#konten-kendal">Ke konten utama</a>
    <aside className="kd-rail">
      <a className="kd-brand" href="/">
        <span className="kd-mark"><Waves size={22} /></span>
        <span><strong>Simulator Ekonomi Daerah</strong><small>Kabupaten Kendal</small></span>
      </a>
      <nav aria-label="Navigasi Sandbox">
        <a href="/kondisi" aria-current={area === "kondisi" ? "page" : undefined}><MapPinned size={18} /> Kondisi Kendal</a>
        <a href="/pelabuhan" aria-current={area === "pelabuhan" ? "page" : undefined}><Anchor size={18} /> Pelabuhan Kendal</a>
        <a href="/katalog" aria-current={area === "katalog" ? "page" : undefined}><Building2 size={18} /> Katalog bangunan</a>
        <details className="kd-archive">
          <summary><Archive size={18} /> Riwayat</summary>
          <a href="/riwayat/kabupaten">Analisis kabupaten <ArrowUpRight size={13} /></a>
          <a href="/riwayat/pelabuhan">Studi pelabuhan <ArrowUpRight size={13} /></a>
        </details>
      </nav>
      <a className="kd-rail-bottom" href={area === "kondisi" ? "#sumber" : area === "katalog" ? "#simulasi-makro" : "#bukti"}><Layers size={17} />
        {area === "kondisi" ? "Katalog sumber" : area === "katalog" ? "Simulasi ekonomi" : "Bukti dan ekspor"}</a>
    </aside>
    <main className="kd-main" id="konten-kendal">{children}</main>
  </div>;
}
