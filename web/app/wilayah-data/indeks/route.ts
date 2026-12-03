import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { District, Village } from "../../kabupaten/projection";

export const dynamic = "force-dynamic";

export async function GET() {
  const atlas = process.env.SANDBOX_ATLAS_ROOT ?? "E:/atlas-kendal-runtime";
  try {
    const source = JSON.parse(await readFile(join(atlas, "data", "turunan", "geometri-wilayah.json"), "utf8")) as {
      kecamatan: District[];
      desa: (Omit<Village, "districtId"> & { tipadm: number })[];
    };
    const kecamatan = source.kecamatan.map(({ id, nama, centroidLat, centroidLon }) => ({ id, nama, centroidLat, centroidLon }));
    const ids = new Set(kecamatan.map(row => row.id));
    const desa = source.desa.map(({ id, nama, centroidLat, centroidLon, tipadm }) => ({
      id, nama, centroidLat, centroidLon, districtId: id.split(".").slice(0, -1).join("."),
      kind: tipadm === 2 ? "Kelurahan" : "Desa",
    }));
    if (!desa.length || !kecamatan.length || ids.size !== kecamatan.length ||
        new Set(desa.map(row => row.id)).size !== desa.length || desa.some(row => !ids.has(row.districtId)) ||
        [...kecamatan, ...desa].some(row => !Number.isFinite(row.centroidLat) || !Number.isFinite(row.centroidLon))) {
      throw new Error("Invalid district hierarchy");
    }
    return Response.json({ kecamatan, desa }, { headers: { "Cache-Control": "no-cache" } });
  } catch {
    return Response.json({ message: "Indeks kecamatan dan desa dari Atlas belum dapat dibaca." }, { status: 503 });
  }
}
