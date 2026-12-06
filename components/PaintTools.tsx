"use client";

import { useEffect, useRef, useState } from "react";
import { formatDollarAmount, formatPixelPrice } from "@/lib/pixel-paint";
import type { Drawing } from "@/lib/drawing";
import type { BrushSize, PaintedPixels } from "@/lib/pixel-paint";

export type PaintTool = "brush" | "eraser" | "move";

const PALETTE = [
  { name: "Orange", color: "#ff8b38" },
  { name: "Yellow", color: "#f9da65" },
  { name: "Green", color: "#63d99f" },
  { name: "Cyan", color: "#63c9f4" },
  { name: "Violet", color: "#ab8cff" },
  { name: "Pink", color: "#f67fa8" }
];
const BRUSH_SIZES: BrushSize[] = [1, 3, 5];

type Props = {
  tool: PaintTool;
  setTool: (tool: PaintTool) => void;
  size: BrushSize;
  setSize: (size: BrushSize) => void;
  color: string;
  setColor: (color: string) => void;
  count: number;
  canUndo: boolean;
  undo: () => void;
  canRedo: boolean;
  redo: () => void;
  storageError: boolean;
  onReview: () => void;
  onExit: () => void;
  canReview: boolean;
  editBlocked: boolean;
  note?: string;
};

export default function PaintTools({
  tool, setTool, size, setSize, color, setColor, count, canUndo, undo, canRedo, redo, storageError, onReview,
  canReview, editBlocked, note, onExit
}: Props) {
  const [usesCommandKey, setUsesCommandKey] = useState(false);

  useEffect(() => {
    setUsesCommandKey(/Mac|iPhone|iPad|iPod/i.test(navigator.userAgent));
  }, []);

  function chooseColor(next: string) {
    setColor(next);
    setTool("brush");
  }

  return (
    <section className="paint-tools" aria-label="Paint tools">
      {storageError && <p className="paint-note" role="status">Browser storage is unavailable. Keep this tab open to preserve your draft.</p>}
      {note && <p className="paint-note" role="status">{note}</p>}
      <div className="paint-tool-row">
        <div className="paint-segment" role="group" aria-label="Tool">
          <button type="button" disabled={editBlocked} aria-pressed={tool === "brush"} title="Brush (B)" aria-keyshortcuts="B" onClick={() => setTool("brush")}>
            Brush<kbd aria-hidden="true">B</kbd>
          </button>
          <button type="button" disabled={editBlocked} aria-pressed={tool === "eraser"} title="Eraser (E)" aria-keyshortcuts="E" onClick={() => setTool("eraser")}>
            Eraser<kbd aria-hidden="true">E</kbd>
          </button>
          <button type="button" className="paint-move" aria-pressed={tool === "move"} title="Move (H or hold Space)"
            aria-keyshortcuts="H Space" onClick={() => setTool("move")}>
            Move<kbd aria-hidden="true">Space (Hold)</kbd>
          </button>
        </div>
        <div className="paint-segment" role="group" aria-label="Brush size">
          {BRUSH_SIZES.map((value) => (
            <button type="button" key={value} disabled={editBlocked} aria-pressed={size === value} onClick={() => setSize(value)}>{value} × {value}</button>
          ))}
        </div>
        <div className="paint-segment" role="group" aria-label="History">
          <button type="button" onClick={undo} disabled={editBlocked || !canUndo}
            title="Undo (Cmd/Ctrl+Z)" aria-keyshortcuts="Meta+Z Control+Z">
            Undo<kbd aria-hidden="true">{usesCommandKey ? "⌘Z" : "Ctrl+Z"}</kbd>
          </button>
          <button type="button" onClick={redo} disabled={editBlocked || !canRedo}
            title="Redo (Cmd/Ctrl+Shift+Z or Ctrl+Y)" aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Control+Y">
            Redo<kbd aria-hidden="true">{usesCommandKey ? "⇧⌘Z" : "Ctrl+Y"}</kbd>
          </button>
        </div>
      </div>

      <div className="paint-tool-row paint-color-row">
        <div className="paint-swatches" role="group" aria-label="Paint color">
          {PALETTE.map((swatch) => (
            <button type="button" className="paint-swatch" key={swatch.color} style={{ backgroundColor: swatch.color }}
              disabled={editBlocked} aria-label={swatch.name} title={swatch.name} aria-pressed={color === swatch.color && tool === "brush"}
              onClick={() => chooseColor(swatch.color)} />
          ))}
          <input type="color" value={color} disabled={editBlocked} aria-label="Custom paint color" title="Custom paint color" onChange={(event) => chooseColor(event.target.value)} />
        </div>
        <span className="paint-count">{count ? `${count.toLocaleString("en-US")} ${count === 1 ? "pixel" : "pixels"}` : tool === "move" ? "Drag to move" : tool === "eraser" ? "Drag to erase" : "Drag to paint"}</span>
        <div className="paint-actions">
          <button type="button" onClick={onExit}>Exit Paint</button>
          <button type="button" className="paint-primary" onClick={onReview} disabled={!canReview}>Review drawing</button>
        </div>
      </div>
    </section>
  );
}

type ReviewProps = {
  mock: boolean;
  confirmMock: () => void;
  painted: PaintedPixels;
  drawing: Drawing | null;
  ready: boolean;
  busy: boolean;
  problem: string;
  hold: () => void;
  release: () => void;
  close: () => void;
};

export function DrawingReview({ mock, confirmMock, painted, drawing, ready, busy, problem, hold, release, close }: ReviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(Date.now);
  const held = drawing?.state === "held";
  const confirmed = drawing?.state === "confirmed" && painted.size === 0;
  const count = held || confirmed ? drawing.count : painted.size;
  const total = held || confirmed ? formatDollarAmount(drawing.amountCents) : formatPixelPrice(count);
  const seconds = held ? Math.max(0, Math.ceil((Date.parse(drawing.expiresAt) - now) / 1000)) : 0;
  const remaining = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const colors = new Map<string, number>();
  for (const color of painted.values()) colors.set(color, (colors.get(color) ?? 0) + 1);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (!held) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [held]);

  return (
    <dialog className="drawing-review" ref={dialog} aria-labelledby="drawing-title" onCancel={close}>
      <div className="drawing-review-header">
        <h2 id="drawing-title">{confirmed ? "Drawing confirmed" : held ? "Drawing on hold" : "Review drawing"}</h2>
        <button type="button" className="panel-close" onClick={close} aria-label="Close drawing review">×</button>
      </div>
      {colors.size > 0 && (
        <ul className="drawing-colors" aria-label="Pixels by color">
          {[...colors].map(([color, count]) => (
            <li key={color}>
              <span className="drawing-swatch" style={{ backgroundColor: color }} />
              <span>{color.toUpperCase()}</span>
              <strong>{count.toLocaleString("en-US")}</strong>
            </li>
          ))}
        </ul>
      )}
      <div className="drawing-total">
        <span>{count.toLocaleString("en-US")} {count === 1 ? "pixel" : "pixels"}{held || confirmed ? "" : " at $1.00 each"}</span>
        <strong>{total} USD</strong>
      </div>
      {mock && <p className="paint-note">Mock mode. No payment will be charged.</p>}
      {problem && <p className="paint-note" role="alert">{problem}</p>}
      {confirmed && <p className="paint-note">{mock ? "The colors are locked for this mock session." : "Payment was confirmed and the colors are permanently locked."}</p>}
      {held && <p className="paint-note">{seconds > 0 ? `Reserved for ${remaining}. ${mock ? "Confirm a mock payment to test locking." : "Colors lock after verified payment."}` : "Hold time elapsed. Checking the reservation status."}</p>}
      {drawing?.state === "expired" && <p className="paint-note">The hold expired. You can check availability and start a new hold.</p>}
      {!ready && !confirmed && !problem && <p className="paint-note">Connect PostgreSQL to reserve this drawing.</p>}
      <div className="drawing-actions">
        {mock && held && seconds > 0 && <button type="button" className="paint-primary" onClick={confirmMock} disabled={busy}>Confirm mock payment</button>}
        {held && <button type="button" className="paint-primary" onClick={release} disabled={busy}>Release hold</button>}
        {ready && !held && !confirmed && <button type="button" className="paint-primary" onClick={hold} disabled={busy || !count}>Hold drawing for 15 minutes</button>}
        <button type="button" className="panel-dismiss" onClick={close}>{confirmed || held ? "Close" : "Keep painting"}</button>
      </div>
    </dialog>
  );
}
