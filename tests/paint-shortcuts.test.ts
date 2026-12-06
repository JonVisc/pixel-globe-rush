import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaintHistory } from "@/lib/paint-history";
import { paintShortcut } from "@/lib/paint-shortcut";

test("undo and redo apply a whole stroke, including recoloring and erasing pixels", () => {
  const history = createPaintHistory();
  const locked = new Map<number, string>();
  const pixels = new Map<number, string>([[1, "#ff8b38"], [2, "#63c9f4"]]);
  const original = new Map(pixels);

  pixels.set(1, "#63c9f4");
  pixels.delete(2);
  pixels.set(3, "#ff8b38");
  history.record(new Map([[1, "#ff8b38"], [2, "#63c9f4"], [3, undefined]]));
  const afterStroke = new Map(pixels);

  assert.deepEqual(history.available(), { canUndo: true, canRedo: false });
  assert(history.undo(pixels, locked));
  assert.deepEqual(pixels, original);
  assert.deepEqual(history.available(), { canUndo: false, canRedo: true });
  assert(history.redo(pixels, locked));
  assert.deepEqual(pixels, afterStroke);
});

test("a new stroke discards redo history and history never paints over an owned pixel", () => {
  const history = createPaintHistory();
  const pixels = new Map<number, string>([[1, "#ff8b38"]]);
  const locked = new Map<number, string>();

  history.record(new Map([[1, undefined]]));
  assert(history.undo(pixels, locked));
  pixels.set(2, "#63c9f4");
  history.record(new Map([[2, undefined]]));
  assert.equal(history.redo(pixels, locked), false);
  assert(history.undo(pixels, locked));
  locked.set(2, "#ab8cff");
  assert.equal(history.redo(pixels, locked), false);
  assert.equal(pixels.has(2), false);
  assert.equal(locked.get(2), "#ab8cff");
});

function keys(key: string, modifiers: Partial<Parameters<typeof paintShortcut>[0]> = {}) {
  return paintShortcut({
    key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false,
    ...modifiers
  });
}

test("editor undo and redo recognize macOS and Windows key combinations", () => {
  assert.equal(keys("z", { metaKey: true }), "undo");
  assert.equal(keys("z", { ctrlKey: true }), "undo");
  assert.equal(keys("Z", { metaKey: true, shiftKey: true }), "redo");
  assert.equal(keys("Z", { ctrlKey: true, shiftKey: true }), "redo");
  assert.equal(keys("y", { ctrlKey: true }), "redo");
  assert.equal(keys("y", { metaKey: true }), undefined);
  assert.equal(keys("z"), undefined);
  assert.equal(keys("z", { ctrlKey: true, altKey: true }), undefined);
  assert.equal(keys("z", { metaKey: true, isComposing: true }), undefined);
});

test("tool shortcuts leave modified keys such as browser bookmarks alone", () => {
  assert.equal(keys("b"), "brush");
  assert.equal(keys("e"), "eraser");
  assert.equal(keys("h"), "move");
  assert.equal(keys("b", { metaKey: true }), undefined);
  assert.equal(keys("e", { shiftKey: true }), undefined);
  assert.equal(keys("h", { ctrlKey: true }), undefined);
});

test("unmodified Space temporarily activates the Move tool", () => {
  assert.equal(keys(" "), "temporary-move");
  assert.equal(keys(" ", { ctrlKey: true }), undefined);
  assert.equal(keys(" ", { shiftKey: true }), undefined);
  assert.equal(keys(" ", { isComposing: true }), undefined);
});
