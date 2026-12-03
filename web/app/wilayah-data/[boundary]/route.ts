import geography from "../../../../contracts/county/geography-index.json";
import { boundary } from "../atlas-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Position = number[];
type OfflineRings = [string, Position[][][]][];

export async function GET(_request: Request, { params }: { params: Promise<{ boundary: string }> }) {
  const { boundary: name } = await params;
  if (name !== "kecamatan.geojson" && name !== "desa.geojson") return new Response(null, { status: 404 });
  const level = name === "kecamatan.geojson" ? "kecamatan" : "desa";
  try {
    return await boundary(level, geography.source.boundaries[level].sha256);
  } catch {
    const { default: data } = level === "kecamatan" ? await import("../batas-kecamatan.json") : await import("../batas-desa.json");
    const names = new Map(geography[level].map(row => [row.id, row.nama]));
    const features = (data as OfflineRings).map(([id, coordinates]) => ({
      type: "Feature", id, properties: { nama: names.get(id) },
      geometry: { type: "MultiPolygon", coordinates },
    }));
    return Response.json({ type: "FeatureCollection", features }, {
      headers: { "X-Kendal-Boundaries": "snapshot", "Cache-Control": "no-cache", "Content-Type": "application/geo+json" },
    });
  }
}
