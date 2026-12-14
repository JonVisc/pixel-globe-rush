import type { NextRequest } from "next/server";
import { mockDrawingBackend } from "@/lib/drawing-backend";
import { drawingFailure, drawingReply } from "@/lib/drawing-http";
import type { PixelEntry } from "@/lib/drawing";
import { PIXEL_BAND_COUNT, PIXELS_PER_BAND } from "@/lib/pixel-feed";
import { encodePixelBand, getPixelBand, getPixelManifest, PixelFeedChanged } from "@/lib/pixel-feed-cache";
import { loadServerPaintInventory } from "@/lib/server-paint-eligibility";

export const runtime = "nodejs";

function mockBands(mock: NonNullable<ReturnType<typeof mockDrawingBackend>>) {
  const grouped = new Map<number, PixelEntry[]>();
  let cursor: number | null = -1;
  while (cursor !== null) {
    const page = mock.listConfirmedPixels(cursor);
    for (const entry of page.pixels) {
      const band = Math.floor(entry[0] / PIXELS_PER_BAND);
      if (!grouped.has(band)) grouped.set(band, []);
      grouped.get(band)!.push(entry);
    }
    cursor = page.next;
  }
  return grouped;
}

export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams;
  const rawBand = search.get("band");
  const version = search.get("v");
  const mock = mockDrawingBackend();
  try {
    if (rawBand === null) {
      if (!mock) return drawingReply(await getPixelManifest());
      const { eligible, total } = await loadServerPaintInventory();
      const inventory = { purchased: 0, remaining: total };
      const bands = [...mockBands(mock)].map(([band, pixels]) => {
        inventory.purchased += pixels.length;
        for (const [index] of pixels) if (eligible[index]) inventory.remaining--;
        return { band, version: encodePixelBand(pixels).version };
      });
      return drawingReply({ bands, inventory });
    }
    const band = /^\d+$/.test(rawBand) ? Number(rawBand) : NaN;
    if (!Number.isInteger(band) || band >= PIXEL_BAND_COUNT || !version || !/^[0-9a-f]{64}$/.test(version)) {
      return drawingReply({ error: "Invalid pixel feed band or version." }, undefined, 400);
    }
    if (!mock && !(await getPixelManifest()).bands.some((entry) => entry.band === band && entry.version === version)) throw new PixelFeedChanged();
    const entry = mock ? encodePixelBand(mockBands(mock).get(band) ?? []) : await getPixelBand(band, version);
    if (entry.version !== version) throw new PixelFeedChanged();
    return new Response(Uint8Array.from(Buffer.from(entry.encoded, "base64")), { headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": mock ? "no-store" : "public, max-age=3600, immutable",
      "CDN-Cache-Control": mock ? "no-store" : "public, s-maxage=3600"
    } });
  } catch (error) {
    if (error instanceof PixelFeedChanged) return drawingReply({ error: "The pixel feed changed. Reload its manifest." }, undefined, 409);
    return drawingFailure(error);
  }
}
