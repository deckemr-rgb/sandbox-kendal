
import type { Metadata } from "next";
import { PelabuhanKendal } from "../kondisi/port";

export const metadata: Metadata = {
  title: "Pelabuhan Kendal · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Usulan berversi, perbandingan program, dan bukti simulasi Pelabuhan Kendal.",
};

export default async function Page({searchParams}: {searchParams: Promise<{proposal?: string; run?: string}>}) {
  const {proposal, run} = await searchParams;
  return <PelabuhanKendal proposalRef={typeof proposal === "string" ? proposal : undefined}
    runId={typeof run === "string" ? run : undefined} />;
}
