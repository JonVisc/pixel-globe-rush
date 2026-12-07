import { localPlace } from "@/lib/local-places";
import { CELL_AREA_KM2, cellFromIndex, COLUMNS } from "@/lib/pixel-grid";
import type { SharedPurchase } from "@/lib/purchase-share";

function shorten(text: string, limit: number) {
  const characters = Array.from(text);
  return characters.length > limit ? `${characters.slice(0, limit - 1).join("").trimEnd()}…` : text;
}

export function purchasePreview({ pixels, content }: SharedPurchase) {
  const count = pixels.length;
  const samples = Math.min(count, 7);
  const places = Array.from({ length: samples }, (_, sample) => {
    const position = count === 1 ? 0 : Math.round(sample * (count - 1) / (samples - 1));
    const [index] = pixels[position];
    return localPlace(cellFromIndex(index % COLUMNS, Math.floor(index / COLUMNS)));
  });
  const countries = [...new Set(places.flatMap(({ country }) => country ? [country] : []))];
  const location = count === 1 && places[0].nearby ? `Near ${[places[0].nearby, places[0].country].filter(Boolean).join(", ")}` :
    count === 1 ? countries[0] : countries.length ? `Includes ${new Intl.ListFormat("en").format(countries.slice(0, 2))}` : undefined;
  const pixelCount = `${count.toLocaleString("en-US")} ${count === 1 ? "pixel" : "pixels"}`;
  const area = `${Math.round(count * CELL_AREA_KM2).toLocaleString("en-US")} km²`;
  const statement = content?.statement.replace(/\s+/g, " ").trim();
  const website = content?.websiteUrl && URL.canParse(content.websiteUrl) ? new URL(content.websiteUrl).hostname : undefined;
  const summary = [pixelCount, area, location].filter(Boolean).join(" · ");
  const title = `${shorten(statement || website || [pixelCount, location].filter(Boolean).join(" · "), 55)} | Pixel Globe Rush`;
  const description = shorten(`${summary}. ${statement || (website ? `Website: ${website}` : "Explore this purchase on the globe.")}`, 170);
  return { title, description, summary };
}
