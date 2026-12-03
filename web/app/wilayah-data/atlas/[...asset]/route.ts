import { atlasAsset, catalog, unavailable } from "../../atlas-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ asset: string[] }> }) {
  const { asset } = await params;
  if (asset.length === 1 && asset[0] === "katalog.json") {
    try {
      return Response.json(await catalog(), { headers: { "Cache-Control": "no-cache" } });
    } catch {
      return unavailable();
    }
  }
  return atlasAsset(request, asset);
}

export const HEAD = GET;
