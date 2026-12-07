export type PlaceInfo = {
  lat: number;
  lon: number;
  displayName: string;
  surface: "land" | "water";
  country?: string;
  region?: string;
  locality?: string;
  neighborhood?: string;
  nearby?: string;
  addressSource?: "openstreetmap";
};

export type PlaceAddress = Pick<PlaceInfo, "country" | "region" | "locality" | "neighborhood" | "addressSource">;

export function wikipediaLocalityLink(place: PlaceInfo | undefined) {
  if (!place) return;
  const name = place.neighborhood || place.locality || place.nearby;
  if (!name) return;

  const parts = [place.neighborhood, place.locality || place.nearby, place.region].filter(Boolean);
  const query = [...new Set(parts)].join(", ");
  return { name, href: `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(query)}` };
}
