import { artworkCount, variantsPerDesign } from "@/lib/artwork/catalog";

const stepSeconds = 20;

// Absolute time keeps tabs in sync without storing simulated events. Stages
// 0, 1, 6 and 11 are moving. The other unfinished stages are resting.
export function artistState(slot: number, siteCount: number, seconds: number) {
  const step = Math.floor(seconds / stepSeconds);
  const fraction = seconds / stepSeconds - step;
  const count = siteCount - 1;
  // Scatter consecutive starts across regions instead of one continent at a time.
  const position = (slot - 1) * 17 % count;
  const age = ((step - position) % count + count) % count;
  const round = Math.floor((step - position) / count);
  const designCount = artworkCount / variantsPerDesign;
  const design = (slot + 7 * round + designCount) % designCount;
  const variant = (slot * 13 + round * 3 + variantsPerDesign) % variantsPerDesign;
  const id = design * variantsPerDesign + variant;
  // The toucan is a permanent demo landmark. Its plumage changes each cycle.
  if (slot === 0) return { id: Math.floor(step / count) % variantsPerDesign, progress: 1, drawing: false };
  let progress = 1;
  if (age < 2) progress = (age + fraction) * 0.15;
  else if (age < 6) progress = 0.3;
  else if (age === 6) {
    // Occasionally retrace a small section before finishing the fill.
    const correction = id % 3 === 0 ? Math.max(0, 1 - Math.abs(fraction - 0.5) * 6) * 0.09 : 0;
    progress = 0.3 + fraction * 0.32 - correction;
  } else if (age < 11) progress = 0.62;
  else if (age === 11) progress = 0.62 + fraction * 0.38;
  return { id, progress, drawing: age < 2 || age === 6 || age === 11 };
}

// A second clock lets the small pieces animate independently of the existing plots.
export function miniatureState(position: number, count: number, seconds: number) {
  const step = Math.floor(seconds / 16);
  const fraction = seconds / 16 - step;
  const elapsed = step - (position * 13 % count);
  const age = (elapsed % count + count) % count;
  const id = Math.floor(elapsed / count) + 1;
  let progress = 1;
  if (age === 0) progress = fraction * 0.45;
  else if (age < 5) progress = 0.45;
  else if (age === 5) progress = 0.45 + fraction * 0.55;
  return { id, progress, drawing: age === 0 || age === 5 };
}
