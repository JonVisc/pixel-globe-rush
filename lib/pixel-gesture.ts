export const CLICK_DRAG_THRESHOLD_PX = 10;

export function pointerTravel(previous: number, dx: number, dy: number) {
  return Math.max(previous, Math.hypot(dx, dy));
}

export function isPixelDrag(movementPx: number) {
  return movementPx > CLICK_DRAG_THRESHOLD_PX;
}
