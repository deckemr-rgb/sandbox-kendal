import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-dynamic";
const workerFiles = new Set(["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]);

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string }> }) {
  const { asset } = await params;
  if (!workerFiles.has(asset)) return new Response(null, { status: 404 });
  // Next can be started from the repository root or the web project directory.
  const code = await readFile(join(process.cwd(), "node_modules", "maplibre-gl", "dist", asset), "utf8")
    .catch(() => readFile(join(process.cwd(), "web", "node_modules", "maplibre-gl", "dist", asset), "utf8"));
  return new Response(code, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" } });
}
