import type { Metadata } from "next";
import { KendalShell } from "../kondisi/shell";
import { BuildingEditor } from "./editor";

export const metadata: Metadata = {
  title: "Katalog bangunan 3D · Simulator Ekonomi Daerah Kabupaten Kendal",
  description: "Pilih model bangunan dan rancang tapak berskala meter di Kabupaten Kendal.",
};

export default function BuildingCataloguePage() {
  return <KendalShell area="katalog"><BuildingEditor /></KendalShell>;
}
