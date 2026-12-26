import assert from "node:assert/strict";
import { test } from "node:test";
import { artworkCount, artworkSvg, variantsPerDesign } from "@/lib/artwork/catalog";
import { miniatureNames } from "@/lib/artwork/miniatures";
import { artistState, miniatureState } from "@/lib/simulation/schedule";

test("the SVG catalog contains 1,000 distinct scalable illustrations", () => {
  const svg = Array.from({ length: artworkCount }, (_, id) => artworkSvg(id));
  assert.equal(variantsPerDesign, 40);
  assert.equal(new Set(svg).size, 1000);
  assert.ok(svg.every((source) => source.includes('viewBox="0 0 72 72"') && !source.includes("undefined")));
});

test("the original clock keeps four artists drawing, eight paused and 48 finished", () => {
  const slots = 60;
  const frame = (seconds: number) => Array.from({ length: slots }, (_, i) => artistState(i, slots, seconds));
  for (const time of [0, 17, 20, 1_800_000_012]) {
    const tiles = frame(time);
    assert.deepEqual(tiles, frame(time));
    assert.equal(tiles.filter((tile) => tile.drawing).length, 4);
    assert.equal(tiles.filter((tile) => tile.progress === 1).length, 48);
    assert.ok(tiles.every((tile) => tile.id >= 0 && tile.id < artworkCount && tile.progress >= 0 && tile.progress <= 1));
    assert.equal(frame(time + 20).filter((tile, i) => i && tile.id !== tiles[i].id).length, 1);
  }
  const seen = new Set<number>();
  for (let step = 0; step < 59 * 200; step++) {
    for (const tile of frame(step * 20)) if (tile.progress === 0) seen.add(tile.id);
  }
  assert.equal(seen.size, artworkCount);
});

test("the 36 distinct miniatures add two moving brushes and four resting drafts", () => {
  assert.equal(new Set(miniatureNames).size, 36);
  for (let time = 0; time < miniatureNames.length * 16; time++) {
    const states = miniatureNames.map((_, i) => miniatureState(i, miniatureNames.length, time));
    assert.equal(states.filter((state) => state.drawing).length, 2);
    assert.equal(states.filter((state) => state.progress === 1).length, 30);
    assert.ok(states.every(({ progress }) => progress >= 0 && progress <= 1));
  }
});
