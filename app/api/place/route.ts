import { NextRequest, NextResponse } from "next/server";
import { localPlace } from "@/lib/local-places";
import { coordinateToCell } from "@/lib/pixel-grid";
import type { PlaceInfo } from "@/lib/place-info";

export const runtime = "nodejs";

type ReverseResult = {
  address?: Partial<Record<
    "country" | "state" | "region" | "province" | "county" |
    "city" | "town" | "village" | "municipality" | "hamlet" |
    "neighbourhood" | "quarter" | "suburb" | "city_district" | "borough", string
  >>;
};

let lastGeocodingStart = 0;
const geocoderResults = new Map<string, ReverseResult>();

async function reverseGeocode(id: string, lat: number, lon: number) {
  const contact = process.env.GEOCODING_CONTACT?.trim();
  if (!contact) return;
  const cached = geocoderResults.get(id);
  if (cached) return cached;
  if (Date.now() - lastGeocodingStart < 1100) return;
  lastGeocodingStart = Date.now();

  const url = new URL(process.env.NOMINATIM_REVERSE_URL || "https://nominatim.openstreetmap.org/reverse");
  url.search = new URLSearchParams({
    format: "jsonv2", lat: String(lat), lon: String(lon), zoom: "14", layer: "address", addressdetails: "1", "accept-language": "en"
  }).toString();

  const response = await fetch(url, {
    headers: { "User-Agent": `PixelGlobeRush/1.0 (${contact})` },
    signal: AbortSignal.timeout(2400),
    next: { revalidate: 604800 }
  });
  if (!response.ok) return;
  const result: ReverseResult = await response.json();
  if (geocoderResults.size >= 2000) {
    const oldest = geocoderResults.keys().next().value;
    if (oldest) geocoderResults.delete(oldest);
  }
  geocoderResults.set(id, result);
  return result;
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
    const reverse = await reverseGeocode(cell.id, cell.lat, cell.lon).catch(() => undefined);
    if (reverse?.address) {
      const { address } = reverse;
      place.country = address.country || place.country;
      place.region = address.state || address.region || address.province || address.county;
      place.locality = address.city || address.town || address.village || address.hamlet || address.municipality;
      place.neighborhood = [address.neighbourhood, address.quarter, address.suburb, address.city_district, address.borough]
        .find((name) => name && name !== place.locality && name !== place.region && name !== place.country);
      if (place.locality) place.displayName = [place.locality, place.region].filter(Boolean).join(", ");
    }
  }

  return NextResponse.json(place);
}
