import { getMapSnapshot } from "../map-revc-index";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json(await getMapSnapshot(), {headers: {"Cache-Control": "no-cache"}});
}
