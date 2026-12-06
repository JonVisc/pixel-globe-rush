type Keys = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "isComposing">;

export function paintShortcut(event: Keys) {
  if (event.altKey || event.isComposing) return;
  const key = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey) {
    if (key === "z") return event.shiftKey ? "redo" : "undo";
    if (key === "y" && event.ctrlKey && !event.metaKey && !event.shiftKey) return "redo";
    return;
  }
  if (event.shiftKey) return;
  if (key === " ") return "temporary-move";
  if (key === "b") return "brush";
  if (key === "e") return "eraser";
  if (key === "h") return "move";
}
