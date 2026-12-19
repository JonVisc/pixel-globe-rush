"use client";

import { useEffect, useRef } from "react";
import { Button, CloseButton } from "@/components/Button";
import { formatPixelPrice } from "@/lib/pixel-paint";

export default function WelcomeDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog className="drawing-review welcome-dialog" ref={dialog}
      aria-labelledby="welcome-title" aria-describedby="welcome-description" onClose={onClose}>
      <div className="drawing-review-header">
        <h2 id="welcome-title">Welcome to Pixel Globe Rush</h2>
        <CloseButton label="Close welcome" onClick={() => dialog.current?.close()} />
      </div>
      <p id="welcome-description">Make pixel art or advertise your project in a place that matters to you.</p>
      <ol>
        <li><strong>Find a spot.</strong> Spin the globe or search for a city. Dotted frames mark fictional logos on pixels anyone can buy.</li>
        <li><strong>Paint a draft.</strong> Enter Paint Mode, pick a color, and draw on the map for free.</li>
        <li><strong>Buy and share.</strong> Review your draft and check out for {formatPixelPrice(1)} USD per pixel. Add a message and link, then share your spot.</li>
      </ol>
      <Button onClick={() => dialog.current?.close()}>Explore the globe</Button>
    </dialog>
  );
}
