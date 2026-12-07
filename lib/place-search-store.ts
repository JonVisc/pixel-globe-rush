import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { normalizePlaceName } from "@/lib/place-search";
import type { PlaceSearchResult } from "@/lib/place-search";

type RecordRow = [number, string, string, number, number, string, string, number];
type IndexedPlace = { row: RecordRow; name: string; alias: string };
const countries = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const resultLimit = 8;
let indexRequest: Promise<{ regions: Record<string, string>; places: IndexedPlace[] }> | undefined;

function loadIndex() {
  indexRequest ??= readFile(path.join(process.cwd(), "data", "geonames-places.json.gz"))
    .then(promisify(gunzip)).then((bytes) => {
      const [regions, rows] = JSON.parse(bytes.toString()) as [Record<string, string>, RecordRow[]];
      return { regions, places: rows.map((row) => ({ row, name: normalizePlaceName(row[1]), alias: normalizePlaceName(row[2]) })) };
    }).catch((error) => {
      indexRequest = undefined;
      throw error;
    });
  return indexRequest;
}

function matchName(name: string, query: string, qualifier: string) {
  if (!name) return;
  if (name === query) return { exact: true, qualifier };
  if (name.startsWith(query) && (query.length >= 2 || qualifier)) return { exact: false, qualifier };
  if (!qualifier && query.startsWith(`${name} `)) return { exact: true, qualifier: query.slice(name.length + 1) };
}

export async function searchPlaces(input: string): Promise<PlaceSearchResult[]> {
  const [city, ...qualifiers] = input.split(",");
  const query = normalizePlaceName(city);
  if (!/\p{L}/u.test(query)) return [];
  const qualifier = normalizePlaceName(qualifiers.join(" "));
  const { regions, places } = await loadIndex();
  const exact: PlaceSearchResult[] = [];
  const prefixes: PlaceSearchResult[] = [];

  for (const { row, name, alias } of places) {
    const matches = [matchName(name, query, qualifier), matchName(alias, query, qualifier)].filter(Boolean);
    if (!matches.length) continue;
    const [id, label, , lat, lon, countryCode, regionCode, population] = row;
    const region = regions[`${countryCode}.${regionCode}`];
    const country = countries.of(countryCode) ?? countryCode;
    const locationWords = normalizePlaceName(`${region ?? ""} ${regionCode} ${country} ${countryCode}`).split(" ");
    const match = matches.find((candidate) => candidate?.exact && candidate.qualifier.split(" ").every((word) => !word || locationWords.includes(word))) ??
      matches.find((candidate) => candidate?.qualifier.split(" ").every((word) => !word || locationWords.includes(word)));
    if (!match) continue;
    const bucket = match.exact ? exact : prefixes;
    if (bucket.length < resultLimit) bucket.push({ id, label: [...new Set([label, region, country].filter(Boolean))].join(", "), lat, lon, population });
    if (exact.length === resultLimit) break;
  }
  return [...exact, ...prefixes].slice(0, resultLimit);
}
