import { PMTiles } from "pmtiles";

export const terrainProtocol = "kendal-dem";
export const tileSize = 256;

export function terrainTiles(archiveUrl: string, tileDecoded: () => void) {
  const archive = new PMTiles(archiveUrl);
  let empty: Promise<ArrayBuffer> | undefined;

  async function crop(data: ArrayBuffer, x: number, y: number) {
    const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }), { colorSpaceConversion: "none" });
    try {
      const canvas = new OffscreenCanvas(tileSize, tileSize);
      const ctx = canvas.getContext("2d")!;
      const halfWidth = bitmap.width / 2;
      const halfHeight = bitmap.height / 2;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bitmap, (x % 2) * halfWidth, (y % 2) * halfHeight, halfWidth, halfHeight, 0, 0, tileSize, tileSize);
      return (await canvas.convertToBlob()).arrayBuffer();
    } finally {
      bitmap.close();
    }
  }

  async function seaLevel() {
    const canvas = new OffscreenCanvas(tileSize, tileSize);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "rgb(128,0,0)";
    ctx.fillRect(0, 0, tileSize, tileSize);
    return (await canvas.convertToBlob()).arrayBuffer();
  }

  return async ({ url }: { url: string }, controller: AbortController) => {
    const match = /^kendal-dem:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
    if (!match) throw new Error("Invalid Kendal elevation tile.");
    const [z, x, y] = match.slice(1).map(Number);
    // Atlas stores even zooms. Crop the corresponding quadrant for intervening zooms.
    const missingLevel = z % 2 === 1;
    try {
      const resolution = missingLevel ? await archive.getZxy(z - 1, x >> 1, y >> 1, controller.signal) :
        await archive.getZxy(z, x, y, controller.signal);
      if (resolution) {
        const data = missingLevel ? await crop(resolution.data, x, y) : resolution.data;
        if (!controller.signal.aborted) tileDecoded();
        return { data };
      }
    } catch (cause) {
      if (controller.signal.aborted) throw cause;
      throw new Error("kendal-dem: gagal membaca medan Atlas.", { cause });
    }
    empty ??= seaLevel();
    return { data: (await empty).slice(0) };
  };
}
