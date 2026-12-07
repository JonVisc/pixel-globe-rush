import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/place/route";
import { cellFromIndex, coordinateToCell } from "@/lib/pixel-grid";
import type { PlaceInfo } from "@/lib/place-info";

function request(query: string) {
  return new NextRequest(`http://localhost/api/place?${query}`);
}

async function getPlace(lat: number, lon: number): Promise<PlaceInfo> {
  const response = await GET(request(new URLSearchParams({ lat: String(lat), lon: String(lon) }).toString()));
  assert.equal(response.status, 200);
  return response.json();
}

test("invalid coordinates return HTTP 400 without a geocoder call", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("The geocoder should not be called for invalid coordinates");
  });

  for (const query of ["lon=0", "lat=0", "lat=&lon=0", "lat=0&lon=%20", "lat=Infinity&lon=0",
    "lat=nope&lon=0", "lat=90.1&lon=0", "lat=0&lon=-180.1"]) {
    const response = await GET(request(query));
    assert.equal(response.status, 400, query);
    assert.deepEqual(await response.json(), { error: "Invalid coordinates" });
  }

  assert.equal(fetchMock.mock.callCount(), 0);
});

test("the place route enriches land cells, reuses cached addresses, and falls back offline", async (t) => {
  const previousContact = process.env.GEOCODING_CONTACT;
  const previousEndpoint = process.env.NOMINATIM_REVERSE_URL;
  const previousDatabase = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  t.after(() => {
    if (previousContact === undefined) delete process.env.GEOCODING_CONTACT;
    else process.env.GEOCODING_CONTACT = previousContact;
    if (previousEndpoint === undefined) delete process.env.NOMINATIM_REVERSE_URL;
    else process.env.NOMINATIM_REVERSE_URL = previousEndpoint;
    if (previousDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabase;
  });

  let now = 10_000;
  t.mock.method(Date, "now", () => now);
  const responses = [
    Response.json({ licence: "Data © OpenStreetMap contributors", address: { city: "San Diego", state: "California", country: "United States", suburb: "Clairemont" } }),
    Response.json({ address: { city: "San Diego", state: "California", neighbourhood: "San Diego" } })
  ];
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    const response = responses.shift();
    if (response) return response;
    throw new Error("Geocoder unavailable");
  });

  delete process.env.GEOCODING_CONTACT;
  const offline = await getPlace(34.052, -118.24);
  assert.equal(offline.nearby, "Los Angeles");
  assert.equal(fetchMock.mock.callCount(), 0);

  process.env.GEOCODING_CONTACT = "tests@example.invalid";
  process.env.NOMINATIM_REVERSE_URL = "https://geocoder.example.invalid/reverse";
  const water = await getPlace(0, -120);
  assert.equal(water.surface, "water");
  const nearbyWater = cellFromIndex(1478, 388);
  assert.equal((await getPlace(nearbyWater.lat, nearbyWater.lon)).surface, "water");
  assert.equal(fetchMock.mock.callCount(), 0);

  const point = { lat: 32.836, lon: -117.2 };
  const selected = coordinateToCell(point.lat, point.lon);
  const detail = await getPlace(point.lat, point.lon);
  assert.equal(detail.neighborhood, "Clairemont");
  assert.equal(detail.locality, "San Diego");
  assert.equal(detail.region, "California");
  assert.equal(detail.displayName, "San Diego, California");
  assert.equal(detail.addressSource, "openstreetmap");
  assert.equal(fetchMock.mock.callCount(), 1);
  const [input, options] = fetchMock.mock.calls[0].arguments;
  const url = new URL(String(input));
  assert.equal(url.origin, "https://geocoder.example.invalid");
  assert.equal(url.searchParams.get("lat"), String(selected.lat));
  assert.equal(url.searchParams.get("lon"), String(selected.lon));
  assert.equal(url.searchParams.get("zoom"), "14");
  assert.equal(url.searchParams.get("layer"), "address");
  assert.equal(new Headers(options?.headers).get("User-Agent"), "PixelGlobeRush/1.0 (tests@example.invalid)");

  assert.deepEqual(await getPlace(selected.lat, selected.lon), detail);
  assert.equal((await getPlace(32.745, -117.095)).locality, undefined);
  assert.equal(fetchMock.mock.callCount(), 1);

  now += 1100;
  const city = await getPlace(32.745, -117.095);
  assert.equal(city.locality, "San Diego");
  assert.equal(city.neighborhood, undefined);

  now += 1100;
  assert.deepEqual(await getPlace(34.052, -118.24), offline);
  assert.equal(fetchMock.mock.callCount(), 3);

  now += 90 * 86_400_000;
  assert.deepEqual(await getPlace(selected.lat, selected.lon), detail);
  assert.equal(fetchMock.mock.callCount(), 3);

  const coastal = cellFromIndex(1481, 388);
  responses.push(Response.json({ address: { city: "San Diego" } }));
  const coastalPlace = await getPlace(coastal.lat, coastal.lon);
  assert.equal(coastalPlace.surface, "land");
  assert.equal(coastalPlace.locality, "San Diego");
  assert.equal(fetchMock.mock.callCount(), 4);
});
