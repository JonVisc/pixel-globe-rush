"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/Button";

export default function CopyPurchaseLink({ code, showUrl = false }: { code: string; showUrl?: boolean }) {
  const inputId = useId();
  const displayedLink = useRef<HTMLTextAreaElement>(null);
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"copied" | "manual">();
  const path = `/s/${code}`;

  useEffect(() => {
    setUrl(new URL(path, window.location.origin).href);
  }, [path]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setStatus("copied");
    } catch {
      setStatus("manual");
      displayedLink.current?.focus();
      displayedLink.current?.select();
    }
  }

  return (
    <div className={showUrl ? "purchase-link purchase-link-with-url" : "purchase-link"}>
      {showUrl && <label htmlFor={inputId}>Shareable Link
        <textarea id={inputId} ref={displayedLink} rows={2} value={url} readOnly
          onFocus={(event) => event.currentTarget.select()} />
      </label>}
      <div className="purchase-link-actions">
        <Button onClick={copy}>{showUrl ? "Copy Shareable Link" : "Shareable Link"}</Button>
        {status === "copied" && <span role="status">Link copied</span>}
        {status === "manual" && showUrl && <span role="status">Select and copy the link manually.</span>}
      </div>
      {!showUrl && status === "manual" && <input aria-label="Purchase link" value={url} readOnly autoFocus
        onFocus={(event) => event.currentTarget.select()} />}
    </div>
  );
}
