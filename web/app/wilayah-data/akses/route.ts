import { coordinate, extentIntersects, countyExtent, isRecord } from "../map-revc-contract";
import { getFeatureIndex, missingIndex, readSmallJson } from "../map-revc-index";
import { compareTravel } from "../map-revc-routing";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  let input: unknown;
  try { input = await readSmallJson(request, 12288); } catch {}
  if (!isRecord(input) || !coordinate(input.origin) || !coordinate(input.destination) ||
      ![input.origin, input.destination].every(([x, y]) => extentIntersects(countyExtent, [x, y, x, y])) ||
      !Array.isArray(input.closedWays) || input.closedWays.length > 100 ||
      !input.closedWays.every(way => typeof way === "string" && /^osm:way\/[1-9]\d{0,15}$/.test(way))) {
    return Response.json({status: "invalid", message: "Titik perjalanan dan ID jalan lokal tidak sah."}, {status: 400});
  }
  const index = await getFeatureIndex();
  if (!index) return missingIndex();
  if (request.signal.aborted) return new Response(null, {status: 499});
  return Response.json({snapshotId: index.snapshot.id,
    ...compareTravel(index.roadGraph, input.origin, input.destination, input.closedWays)},
    {headers: {"Cache-Control": "no-store"}});
}
