import { catalogue, templateAt, templateHashes } from "../catalogue";

export function GET(request: Request) {
  const {searchParams} = new URL(request.url);
  const id = searchParams.get("id");
  const version = searchParams.get("versi");
  const stock = id === null && version === null ? catalogue : id && version && /^[1-9]\d*$/.test(version) ?
    [templateAt(id, Number(version))].filter(item => item !== undefined) : [];
  if (!stock.length) return Response.json({message: "Versi stok tidak ditemukan."}, {status: 404});
  return Response.json({schema: 1, templates: stock.map(item => ({...item, templateHash: templateHashes[item.shapeId]}))}, {
    headers: {"Cache-Control": id ? "public, max-age=86400, immutable" : "no-cache"},
  });
}
