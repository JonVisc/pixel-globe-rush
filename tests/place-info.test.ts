import assert from "node:assert/strict";
import { test } from "node:test";
import { localPlace } from "@/lib/local-places";
import { coordinateToCell } from "@/lib/pixel-grid";
import { wikipediaLocalityLink } from "@/lib/place-info";
import type { PlaceInfo } from "@/lib/place-info";

const sanDiego: PlaceInfo = {
  lat: 32.8952, lon: -117.1838, surface: "land", displayName: "San Diego, California",
  locality: "San Diego", region: "California", country: "United States"
};

test("the offline lookup identifies land and includes a nearby city when available", () => {
  const place = localPlace(coordinateToCell(34.052, -118.24));

  assert.equal(place.surface, "land");
  assert.equal(place.country, "United States of America");
  assert.equal(place.nearby, "Los Angeles");
  assert.equal(place.displayName, "Near Los Angeles");
  assert.equal(place.locality, undefined);
});

test("the offline lookup identifies open water without suggesting a nearby city", () => {
  const place = localPlace(coordinateToCell(0, -120));

  assert.equal(place.surface, "water");
  assert.equal(place.displayName, "Water");
  assert.equal(place.nearby, undefined);
});

test("Wikipedia queries qualify a neighborhood with its city and region", () => {
  const link = wikipediaLocalityLink({ ...sanDiego, neighborhood: "La Jolla" });

  assert(link);
  const url = new URL(link.href);
  assert.equal(link.name, "La Jolla");
  assert.equal(url.origin, "https://en.wikipedia.org");
  assert.equal(url.pathname, "/wiki/Special:Search");
  assert.equal(url.searchParams.get("search"), "La Jolla, San Diego, California");
});

test("Wikipedia queries fall back to the city or nearby place and encode diacritics", () => {
  const city = wikipediaLocalityLink(sanDiego);
  assert(city);
  assert.equal(new URL(city.href).searchParams.get("search"), "San Diego, California");

  const nearby = wikipediaLocalityLink({
    ...sanDiego,
    locality: undefined,
    nearby: "São Paulo",
    region: "São Paulo"
  });
  assert(nearby);
  assert.equal(nearby.name, "São Paulo");
  assert.equal(new URL(nearby.href).searchParams.get("search"), "São Paulo");
});

test("a location without a neighborhood or city has no Wikipedia search", () => {
  assert.equal(wikipediaLocalityLink(undefined), undefined);
  assert.equal(wikipediaLocalityLink({ ...sanDiego, locality: undefined }), undefined);
  assert.equal(wikipediaLocalityLink({ lat: 0, lon: -120, surface: "water", displayName: "Water" }), undefined);
});
