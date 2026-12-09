"use client";

import { useState } from "react";
import { Button } from "@/components/Button";

export default function CopyPurchaseLink({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState("");

  async function copy() {
    const url = new URL(`/s/${code}`, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setManualUrl("");
    } catch {
      setCopied(false);
      setManualUrl(url);
    }
  }

  return (
    <div className="purchase-link">
      <Button onClick={copy}>Shareable Link</Button>
      {copied && <span role="status">Link copied</span>}
      {manualUrl && <input aria-label="Purchase link" value={manualUrl} readOnly autoFocus
        onFocus={(event) => event.currentTarget.select()} />}
    </div>
  );
}
