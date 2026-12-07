import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/places/search/route";
import { COLUMNS } from "@/lib/pixel-grid";
import { nearbyPlacePixels } from "@/lib/place-search";
import { searchPlaces } from "@/lib/place-search-store";

test("city search distinguishes exact names, supports state names and codes, and ignores accents", async () => {
  const sanDiego = await searchPlaces("san diego");
  assert.equal(sanDiego[0]?.label, "San Diego, California, United States");
  assert(sanDiego.some(({ label }) => label === "San Diego, Cesar Department, Colombia"));
  assert.equal((await searchPlaces("Schenectady, New York"))[0]?.label, "Schenectady, New York, United States");
  assert.equal((await searchPlaces("Schenectady NY"))[0]?.label, "Schenectady, New York, United States");
  assert.match((await searchPlaces("Sao Paulo"))[0]?.label ?? "", /^São Paulo/);
  assert.equal((await searchPlaces("Paris, Texas"))[0]?.label, "Paris, Texas, United States");
  assert.deepEqual(await searchPlaces("Paris, Mars"), []);
});

test("the search API declines ZIP-only queries and represents no matches as an empty list", async () => {
  const url = "http://localhost/api/places/search?q=";
  assert.equal((await GET(new NextRequest(url + "12345"))).status, 400);
  const response = await GET(new NextRequest(url + "GrszqkPlaceXyz"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { results: [] });
});

test("an approximate search area wraps across the antimeridian", () => {
  const cells = nearbyPlacePixels({ id: 1, label: "Near the antimeridian", lat: 0, lon: 179.95, population: 200_000 });
  assert(cells.some((index) => index % COLUMNS === 0));
  assert(cells.some((index) => index % COLUMNS === COLUMNS - 1));
  assert.equal(new Set(cells).size, cells.length);
});
