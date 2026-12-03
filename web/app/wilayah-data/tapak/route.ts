import { parseSiteGeometry } from "../../kabupaten/site-editor-geometry";
import { getFeatureIndex, missingIndex, readSmallJson } from "../map-revc-index";
import { isRecord } from "../map-revc-contract";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  let input: unknown;
  let polygon: ReturnType<typeof parseSiteGeometry>;
  try {
    input = await readSmallJson(request);
    polygon = parseSiteGeometry(isRecord(input) ? input.geometry : null);
  } catch {
    return Response.json({status: "invalid", message: "Geometri tapak tidak sah."}, {status: 400});
  }
  const index = await getFeatureIndex();
  if (!index) return missingIndex();
  if (request.signal.aborted) return new Response(null, {status: 499});
  return Response.json(index.intersect(polygon, [], 0, 100), {headers: {"Cache-Control": "no-store"}});
}
