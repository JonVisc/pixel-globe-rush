import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { localPlace } from "@/lib/local-places";
import { coordinateToCell, COLUMNS } from "@/lib/pixel-grid";
import type { PixelCell } from "@/lib/pixel-grid";
import type { PlaceAddress, PlaceInfo } from "@/lib/place-info";
import { cachedPlaceAddress } from "@/lib/place-cache";
import { databasePool } from "@/lib/postgres";

export const runtime = "nodejs";

let lastGeocodingStart = 0;
const geocoderResults = new Map<string, PlaceAddress>();

function readAddress(body: { address?: Record<string, unknown>; licence?: unknown }, publicService: boolean): PlaceAddress | undefined {
  const raw = body?.address;
  if (!raw || typeof raw !== "object") return;

  function value(key: string) {
    const name = raw?.[key];
    return typeof name === "string" ? name.trim().slice(0, 240) || undefined : undefined;
  }

  const country = value("country");
  const region = value("state") || value("region") || value("province") || value("county");
  const locality = value("city") || value("town") || value("village") || value("hamlet") || value("municipality");
  const neighborhood = ["neighbourhood", "quarter", "suburb", "city_district", "borough"].map(value)
    .find((name) => name && name !== locality && name !== region && name !== country);
  if (!country && !region && !locality && !neighborhood) return;
  const addressSource = publicService || (typeof body.licence === "string" && /openstreetmap/i.test(body.licence)) ? "openstreetmap" : undefined;
  return { country, region, locality, neighborhood, addressSource };
}

async function reverseGeocode(cell: PixelCell) {
  const contact = process.env.GEOCODING_CONTACT?.trim();
  if (!contact) return;
  const url = new URL(process.env.NOMINATIM_REVERSE_URL || "https://nominatim.openstreetmap.org/reverse");
  const publicService = url.hostname === "nominatim.openstreetmap.org";
  const provider = publicService ? "osm-public-reverse-en-14" : createHash("sha256").update(url.href).update("\0en-14").digest("hex");
  url.search = new URLSearchParams({
    format: "jsonv2", lat: String(cell.lat), lon: String(cell.lon), zoom: "14", layer: "address", addressdetails: "1", "accept-language": "en"
  }).toString();

  async function lookup() {
    const response = await fetch(url, {
      headers: { "User-Agent": `PixelGlobeRush/1.0 (${contact})` },
      signal: AbortSignal.timeout(2400),
      cache: "no-store"
    });
    if (response.ok) return readAddress(await response.json(), publicService);
  }

  const pool = databasePool();
  if (pool) return cachedPlaceAddress(pool, { index: cell.row * COLUMNS + cell.col, provider }, publicService, lookup);
  // The public endpoint needs a limiter shared by all app instances.
  if (publicService) return;
  const key = `${provider}:${cell.id}`;
  const cached = geocoderResults.get(key);
  if (cached) return cached;
  if (Date.now() - lastGeocodingStart < 1100) return;
  lastGeocodingStart = Date.now();
  const address = await lookup();
  if (!address) return;
  if (geocoderResults.size >= 2000) {
    const oldest = geocoderResults.keys().next().value;
    if (oldest) geocoderResults.delete(oldest);
  }
  geocoderResults.set(key, address);
  return address;
}

export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams;
  const latInput = search.get("lat");
  const lonInput = search.get("lon");
  const lat = Number(latInput);
  const lon = Number(lonInput);

  if (!latInput?.trim() || !lonInput?.trim() ||
      !Number.isFinite(lat) || !Number.isFinite(lon) ||
      Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  const cell = coordinateToCell(lat, lon);
  const place: PlaceInfo = localPlace(cell);
  if (place.surface === "land") {
    const address = await reverseGeocode(cell).catch(() => undefined);
    if (address) {
      Object.assign(place, address, { country: address.country ?? place.country });
      if (place.neighborhood === place.country) delete place.neighborhood;
      if (place.locality) place.displayName = [place.locality, place.region].filter(Boolean).join(", ");
    }
  }

  return NextResponse.json(place);
}
