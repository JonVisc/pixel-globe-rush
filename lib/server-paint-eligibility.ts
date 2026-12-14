import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Land } from "@/lib/land";
import { createPaintEligibility } from "@/lib/paint-eligibility";

let eligibility: Promise<Uint8Array> | undefined;
let inventory: Promise<{ eligible: Uint8Array; bits: Buffer; total: number }> | undefined;

export function loadServerPaintEligibility() {
  eligibility ??= readFile(path.join(process.cwd(), "public", "land.json"), "utf8")
    .then((data) => createPaintEligibility(JSON.parse(data) as Land))
    .catch((error) => {
      eligibility = undefined;
      throw error;
    });
  return eligibility;
}

export function loadServerPaintInventory() {
  inventory ??= loadServerPaintEligibility().then((eligible) => {
    let total = 0;
    const bits = Buffer.alloc(Math.ceil(eligible.length / 8));
    for (let index = 0; index < eligible.length; index++) {
      if (!eligible[index]) continue;
      bits[index >> 3] |= 1 << (index & 7);
      total++;
    }
    return { eligible, bits, total };
  }).catch((error) => {
    inventory = undefined;
    throw error;
  });
  return inventory;
}
