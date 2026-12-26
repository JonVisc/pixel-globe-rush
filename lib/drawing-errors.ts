// Next.js can load separate copies of this class in different route bundles.
const DRAWING_ERROR = Symbol.for("pixel-globe-rush.drawing-error");

export class DrawingError extends Error {
  readonly [DRAWING_ERROR] = true;
  override name = "DrawingError";

  constructor(readonly status: number, readonly code: string, message: string, readonly conflicts?: number[]) {
    super(message);
  }
}

export function isDrawingError(error: unknown): error is DrawingError {
  return error instanceof Error && DRAWING_ERROR in error;
}

export function expectRevision(draft: { revision: number }, revision: number) {
  if (draft.revision !== revision) {
    throw new DrawingError(409, "stale_draft", "This draft changed in another tab. Reload to see the saved version.");
  }
}

export function activeHoldError() {
  return new DrawingError(409, "active_hold", "Release the current hold before changing this drawing.");
}
