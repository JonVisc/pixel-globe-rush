export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function clampUnit(value: number) {
  return clamp(value, 0, 1);
}
