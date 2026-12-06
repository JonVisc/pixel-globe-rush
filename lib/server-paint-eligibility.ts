import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Land } from "@/lib/land";
import { createPaintEligibility } from "@/lib/paint-eligibility";

let eligibility: Promise<Uint8Array> | undefined;

export function loadServerPaintEligibility() {
  eligibility ??= readFile(path.join(process.cwd(), "public", "land.json"), "utf8")
    .then((data) => createPaintEligibility(JSON.parse(data) as Land))
    .catch((error) => {
      eligibility = undefined;
      throw error;
    });
  return eligibility;
}
