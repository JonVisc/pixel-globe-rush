import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { artwork, artworkCount, artworkSvg, variantsPerDesign } from "@/lib/artwork/catalog";

async function exportCatalog(directory: string) {
  await mkdir(directory);
  const sections: string[] = [];
  for (let start = 0; start < artworkCount; start += variantsPerDesign) {
    const name = artwork(start).name;
    const slug = name.toLowerCase().replaceAll(" ", "-");
    const images: string[] = [];
    for (let offset = 0; offset < variantsPerDesign; offset++) {
      const file = `${slug}-${String(offset + 1).padStart(2, "0")}.svg`;
      await writeFile(join(directory, file), artworkSvg(start + offset));
      images.push(`<a href="${file}"><img loading="lazy" src="${file}" alt="${name} ${offset + 1}"></a>`);
    }
    sections.push(`<section><h2>${name}</h2><div>${images.join("")}</div></section>`);
  }
  await writeFile(join(directory, "index.html"), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pixel Globe Rush · Demo artists</title>
<style>
body{margin:4vw auto;padding:0 5vw;max-width:1200px;background:#081321;color:#f3f6fb;font:16px system-ui}
header{color:#88e0cd;letter-spacing:.14em;font-weight:700}h1{font-size:clamp(32px,5vw,70px);margin:.3em 0}
h2{margin-top:2em}div{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px}
a{border-radius:10px;padding:8%;background:#1e435b}a:hover,a:focus{background:#38718b}img{display:block;width:100%;aspect-ratio:1}
</style>
<header>PIXEL GLOBE RUSH</header><h1>Demo artists</h1>
<p>${sections.length} designs · ${variantsPerDesign} variations each · Choose an illustration to open its SVG.</p>
${sections.join("\n")}</html>`);
}

const directory = process.argv[2];
if (!directory) throw new Error("Choose a new folder for the exported illustrations.");
void exportCatalog(directory);
