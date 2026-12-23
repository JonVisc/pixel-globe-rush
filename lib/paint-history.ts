export type PaintChanges = Map<number, string | undefined>;

type Stack = PaintChanges[];
const MAX_UNDO_ACTIONS = 30;

export function createPaintHistory() {
  const undo: Stack = [];
  const redo: Stack = [];

  function apply(from: Stack, to: Stack, pixels: Map<number, string>, locked: ReadonlyMap<number, string>) {
    const changes = from.pop();
    if (!changes) return false;

    const inverse: PaintChanges = new Map();
    for (const [index, color] of changes) {
      const previous = pixels.get(index);
      if (previous === color || (color !== undefined && locked.has(index))) continue;
      inverse.set(index, previous);
      if (color === undefined) pixels.delete(index);
      else pixels.set(index, color);
    }
    if (inverse.size) to.push(inverse);
    return inverse.size > 0;
  }

  return {
    record(changes: PaintChanges) {
      if (!changes.size) return;
      if (undo.length === MAX_UNDO_ACTIONS) undo.shift();
      undo.push(changes);
      redo.length = 0;
    },
    clear() {
      undo.length = redo.length = 0;
    },
    available() {
      return { canUndo: undo.length > 0, canRedo: redo.length > 0 };
    },
    undo(pixels: Map<number, string>, locked: ReadonlyMap<number, string>) {
      return apply(undo, redo, pixels, locked);
    },
    redo(pixels: Map<number, string>, locked: ReadonlyMap<number, string>) {
      return apply(redo, undo, pixels, locked);
    }
  };
}
