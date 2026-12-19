import type { Metadata } from "next";
import { AtlasSandboxShell } from "../../atlas-shell/atlas-sandbox-shell";
import "../../kondisi/kendal.css";

export const metadata: Metadata = { title: "Modul belum dipasang · Simulator Ekonomi Daerah Kabupaten Kendal" };

const gaya = { maxWidth: 640, margin: "72px auto", padding: "0 20px", color: "var(--tinta)" } as const;
const tautan = { display: "inline-block", marginRight: 12, padding: "12px 18px", minHeight: 44, border: "1px solid var(--garis-kuat)", borderRadius: 10, color: "var(--tinta)", textDecoration: "none", fontWeight: 600 } as const;

export default function ModulBelumDipasang() {
  return (
    <AtlasSandboxShell active="luar-sandbox">
      <section style={gaya}>
        <h1 style={{ font: "var(--t-display)", margin: "0 0 12px" }}>Modul ini belum dipasang</h1>
        <p style={{ font: "var(--t-body)", color: "var(--redam)", margin: "0 0 24px" }}>
          Halaman ini bagian dari Atlas Kendal utama dan tidak termasuk di Sandbox. Yang tersedia di sini adalah ikhtisar kondisi Kendal dan ruang simulasi proyek.
        </p>
        <p style={{ margin: 0 }}>
          <a style={tautan} href="/atlas/ikhtisar">Ikhtisar</a>
          <a style={tautan} href="/atlas/simulasi">Simulasi</a>
          <a style={tautan} href="/atlas/simulasi/portofolio">Portofolio</a>
        </p>
      </section>
    </AtlasSandboxShell>
  );
}
