import countries from "@/data/countries.json";

export type GlobeOrigin = { lat: number; lng: number };

const countryNames = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const atlasNames: Record<string, string> = {
  BS: "The Bahamas", CD: "Democratic Republic of the Congo", CG: "Republic of the Congo", CI: "Ivory Coast",
  CN: "People's Republic of China", CZ: "Czech Republic", GM: "The Gambia", MM: "Myanmar", PS: "Palestine",
  TF: "French Southern and Antarctic Lands", TL: "East Timor", TR: "Turkey", US: "United States of America"
};

function countryCenter(code: string | undefined): GlobeOrigin | undefined {
  if (!code || !/^[a-z]{2}$/i.test(code)) return undefined;
  const region = code.toUpperCase();
  const name = atlasNames[region] ?? countryNames.of(region);
  const country = countries.find((place) => place.name === name);
  if (!country) return undefined;

  // Center the main landmass so distant islands do not pull the view away.
  let largest = 0;
  let center: GlobeOrigin | undefined;
  for (const [ring] of country.polygons) {
    let area = 0;
    let x = 0;
    let y = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [lon, lat] = ring[j];
      const [nextLon, nextLat] = ring[i];
      const cross = lon * nextLat - nextLon * lat;
      area += cross;
      x += (lon + nextLon) * cross;
      y += (lat + nextLat) * cross;
    }
    if (Math.abs(area) > largest) {
      largest = Math.abs(area);
      center = { lat: y / (3 * area), lng: x / (3 * area) };
    }
  }
  return center;
}

export function globeOrigin(countryCode: string | null, languages: string | null): GlobeOrigin | undefined {
  const detected = countryCenter(countryCode?.trim());
  if (detected) return detected;
  const locales = (languages ?? "").split(",").map((entry) => {
    const [tag, quality] = entry.trim().split(/\s*;\s*q=/i);
    return { tag, weight: quality === undefined ? 1 : Number(quality) };
  }).filter(({ weight }) => weight > 0 && weight <= 1).sort((a, b) => b.weight - a.weight);
  for (const { tag } of locales) {
    try {
      const center = countryCenter(new Intl.Locale(tag).region);
      if (center) return center;
    } catch {
      // Skip invalid browser tags and wildcard language ranges.
    }
  }
  return undefined;
}
