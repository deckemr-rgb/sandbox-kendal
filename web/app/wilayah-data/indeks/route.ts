import geography from "../../../../contracts/county/geography-index.json";

export function GET() {
  return Response.json(geography, { headers: { "Cache-Control": "no-cache" } });
}
