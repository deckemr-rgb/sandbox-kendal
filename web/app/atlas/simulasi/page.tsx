import { redirect } from "next/navigation";

// Tampilan utama Simulasi adalah ruang simulasi permainan.
// Simulator peta proyek yang lama dipindah ke /atlas/simulasi/klasik.
export default async function SimulasiPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parameter = new URLSearchParams();
  for (const [kunci, nilai] of Object.entries(await searchParams)) {
    for (const isi of Array.isArray(nilai) ? nilai : nilai === undefined ? [] : [nilai]) parameter.append(kunci, isi);
  }
  const query = parameter.toString();
  redirect(`/atlas/simulasi/permainan${query ? `?${query}` : ""}`);
}
