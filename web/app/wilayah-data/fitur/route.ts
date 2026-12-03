import { getFeatureIndex, missingIndex, parseFeatureQuery } from "../map-revc-index";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  let query: ReturnType<typeof parseFeatureQuery>;
  try { query = parseFeatureQuery(new URL(request.url)); }
  catch { return Response.json({status: "invalid", message: "Parameter fitur wilayah tidak sah."}, {status: 400}); }
  const index = await getFeatureIndex();
  if (!index) return missingIndex();
  if (request.signal.aborted) return new Response(null, {status: 499});
  return Response.json(index.query(query), {headers: {"Cache-Control": "no-cache"}});
}
