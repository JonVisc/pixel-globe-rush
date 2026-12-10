"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, CloseButton } from "@/components/Button";
import CopyPurchaseLink from "@/components/CopyPurchaseLink";
import { purchaseShareCode } from "@/lib/purchase-share";
import { formatDollarAmount, formatPixelPrice } from "@/lib/pixel-paint";
import type { DraftState, Drawing } from "@/lib/drawing";
import type { BrushSize, PaintedPixels } from "@/lib/pixel-paint";
import type { Simulation } from "@/lib/simulated-payments";
import { BuyerSignInButton } from "@/components/BuyerAccount";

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
  onClear: () => void;
  onExit: () => void;
  canReview: boolean;
  editBlocked: boolean;
  hasOverlap: boolean;
  note?: string;
};

function DraftOverlapNotice() {
  return <p className="paint-note draft-overlap" role="status">Someone else is drafting in this area.</p>;
}

export default function PaintTools({
  tool, setTool, size, setSize, color, setColor, count, canUndo, undo, canRedo, redo, storageError, onReview,
  canReview, editBlocked, hasOverlap, note, onClear, onExit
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
      {hasOverlap && <DraftOverlapNotice />}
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
      </div>
      <div className="paint-actions">
        <button type="button" className="paint-primary" onClick={onReview} disabled={!canReview}>Checkout</button>
        <button type="button" className="paint-clear" onClick={onClear} disabled={!count || editBlocked}>Clear Selection</button>
        <Button tone="red" onClick={onExit}>Exit Paint</Button>
      </div>
    </section>
  );
}

type ReviewProps = {
  prepareSignIn?: () => Promise<boolean>;
  combineDrafts?: () => Promise<void>;
  mock: boolean;
  confirmMock: () => void;
  simulation?: (action: "POST" | "PATCH" | "DELETE", id?: string, scenario?: Simulation) => void;
  stripeMode?: DraftState["stripeCheckout"];
  stripe?: (action: "POST" | "PATCH" | "DELETE", id?: string) => void;
  painted: PaintedPixels;
  drawing: Drawing | null;
  ready: boolean;
  busy: boolean;
  hasOverlap: boolean;
  problem: string;
  startMockCheckout: () => void;
  release: () => void;
  close: () => void;
};

export function DrawingReview({ mock, confirmMock, simulation, stripe, stripeMode, painted, drawing, ready, busy, hasOverlap, problem, startMockCheckout, release, close, prepareSignIn, combineDrafts }: ReviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(Date.now);
  const [scenario, setScenario] = useState<Simulation>("success");
  const held = drawing?.state === "held";
  const confirmed = drawing?.state === "confirmed" && painted.size === 0;
  const checkout = drawing?.state === "checkout";
  const securing = drawing?.state === "securing";
  const activeCheckout = checkout || securing;
  const frozen = held || confirmed || activeCheckout;
  const count = frozen ? drawing.count : painted.size;
  const total = frozen ? formatDollarAmount(drawing.amountCents) : formatPixelPrice(count);
  const seconds = held && drawing.expiresAt ? Math.max(0, Math.ceil((Date.parse(drawing.expiresAt) - now) / 1000)) : 0;
  const colors = new Map<string, number>();
  for (const color of painted.values()) colors.set(color, (colors.get(color) ?? 0) + 1);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (!held || !mock) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [held, mock]);

  return (
    <dialog className={confirmed ? "drawing-review is-confirmed" : "drawing-review"} ref={dialog}
      aria-labelledby="drawing-title" onCancel={close}>
      <div className="drawing-review-header">
        <h2 id="drawing-title">{confirmed ? "Pixel Purchase Confirmed!" : held ? (mock ? "Mock checkout ready" : "Previous reservation") :
          activeCheckout ? stripe ? (securing ? "Confirming your purchase…" : "Stripe checkout") : "Simulated checkout" :
            "Review drawing"}</h2>
        <CloseButton label="Close drawing review" tone={confirmed ? "neutral" : "red"} onClick={close} />
      </div>
      {colors.size > 0 && !activeCheckout && (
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
        <span>{count.toLocaleString("en-US")} {count === 1 ? "pixel" : "pixels"}{frozen ? "" : " at $1.00 each"}</span>
        <strong>{total} USD</strong>
      </div>
      {mock && <p className="paint-note">Mock mode. No payment will be charged.</p>}
      {simulation && <p className="paint-note">Simulated payment. No money will be charged.</p>}
      {stripeMode === "sandbox" && !confirmed && <p className="paint-note">Stripe sandbox. Use a Stripe test card to try checkout.</p>}
      {problem && <p className="paint-note" role="alert">{problem}</p>}
      {combineDrafts && <p className="paint-note">{held || activeCheckout
        ? "Your browser draft is saved. Finish or cancel the existing checkout before combining drafts."
        : "Your browser draft is ready to combine with your account draft."}</p>}
      {hasOverlap && <DraftOverlapNotice />}
      {confirmed && <p className="paint-note">
        {mock ? "The colors are locked for this mock session." : "Congratulations on your Pixel Globe Rush purchase! The pixels are yours to personalize with a description and a link. Use the shareable link below to show them off."}
      </p>}
      {confirmed && <CopyPurchaseLink key={drawing.id} code={purchaseShareCode(drawing.id)} showUrl />}
      {!mock && !simulation && !stripe && !confirmed && <p className="paint-note">Online checkout is currently unavailable.</p>}
      {stripeMode === "paused" && !confirmed && <p className="paint-note">New pixel purchases are temporarily paused.</p>}
      {securing && <p className="paint-note">The selected pixels are being secured. Check the payment status to continue.</p>}
      {simulation && checkout && <label className="simulation-outcome">
        Simulated outcome
        <select value={scenario} onChange={(event) => setScenario(event.target.value as Simulation)} disabled={busy}>
          <option value="success">Successful payment</option>
          <option value="declined">Declined payment</option>
          <option value="interrupted_before_capture">Interruption before capture</option>
          <option value="interrupted_after_capture">Interruption after capture</option>
        </select>
      </label>}
      {!confirmed && <nav className="policy-links paint-note" aria-label={stripe ? "Purchase policies" : "Draft policies"}>
        <Link href="/purchase-terms" target="_blank" rel="noopener noreferrer">{stripe ? "Terms & Conditions" : "Draft purchase terms"}</Link>
        <Link href="/content-policy" target="_blank" rel="noopener noreferrer">{stripe ? "Content Policy" : "Draft content policy"}</Link>
      </nav>}
      {held && <p className="paint-note">{mock
        ? (seconds > 0 ? "Confirm a mock payment to simulate the purchase." : "Mock checkout expired. Checking availability.")
        : "Release this reservation to edit your draft."}</p>}
      {drawing?.state === "expired" && <p className="paint-note">
        {mock ? "The mock checkout expired. Start again to test the purchase." : "Your previous reservation expired. You can edit your draft again."}
      </p>}
      <div className="drawing-actions">
        {mock && held && seconds > 0 && <button type="button" className="paint-primary" onClick={confirmMock} disabled={busy}>Confirm mock payment</button>}
        {held && <button type="button" className="paint-primary" onClick={release} disabled={busy}>
          {mock ? "Cancel mock checkout" : "Release reservation"}
        </button>}
        {ready && !held && !confirmed && mock && (
          <button type="button" className="paint-primary" onClick={startMockCheckout} disabled={busy || !count}>Start mock checkout</button>
        )}
        {ready && simulation && !prepareSignIn && !combineDrafts && !frozen && count > 0 && (
          <button type="button" className="paint-primary" disabled={busy} onClick={() => simulation("POST")}>Start simulated checkout</button>
        )}
        {simulation && activeCheckout && <button type="button" className="paint-primary" disabled={busy} onClick={() => simulation("PATCH", drawing.id, securing ? "success" : scenario)}>
          {securing ? "Check simulated payment" : "Simulate payment"}
        </button>}
        {simulation && checkout && <button type="button" className="panel-dismiss" disabled={busy} onClick={() => simulation("DELETE", drawing.id)}>Cancel simulated checkout</button>}
        {ready && stripe && stripeMode !== "paused" && !prepareSignIn && ((!combineDrafts && !frozen && count > 0) || checkout) && (
          <Button className="paint-primary" disabled={busy} onClick={() => stripe("POST")}>Continue to Stripe</Button>
        )}
        {stripe && activeCheckout && <Button className="panel-dismiss" disabled={busy} onClick={() => stripe("PATCH", drawing.id)}>Check payment status</Button>}
        {stripe && checkout && <Button className="panel-dismiss" disabled={busy} onClick={() => stripe("DELETE", drawing.id)}>Cancel checkout</Button>}
        {combineDrafts && !held && !activeCheckout && <Button className="paint-primary" disabled={busy} onClick={combineDrafts}>Combine drafts</Button>}
        {ready && !frozen && prepareSignIn && count > 0 && <BuyerSignInButton prepare={prepareSignIn} />}
        <Button className="panel-dismiss" onClick={close}>
          {frozen ? "Close" : "Keep painting"}
        </Button>
      </div>
    </dialog>
  );
}
