import type { NextRequest } from "next/server";
import { searchPlaces } from "@/lib/place-search-store";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 100 || !/\p{L}/u.test(query)) {
    return Response.json({ error: "Enter a city or town name." }, { status: 400 });
  }
  try {
    return Response.json({ results: await searchPlaces(query) });
  } catch (error) {
    console.error("Place search failed", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "Place search is temporarily unavailable." }, { status: 503 });
  }
}
